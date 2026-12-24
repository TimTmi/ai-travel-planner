import { Inject, Injectable } from '@nestjs/common';
import {
  AGENT_SERVICE,
  AgentFailure,
  type AgentService,
  type AgentWarning,
  type Candidate,
  type FrameSlot,
} from '../agent/agent-service';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import { isClock, parseClock } from '../domain/clock';
import { computeCost } from '../domain/cost';
import {
  fromScheduleJson,
  parseSchedule,
  scheduleSchema,
  toScheduleJson,
  type ScheduleJson,
} from '../domain/schedule.schema';
import {
  INTERESTS,
  type CostSummary,
  type HourlyWeather,
  type Interest,
  type MemberLabel,
  type PlanRequest,
  type Schedule,
  type StartPoint,
  type Violation,
} from '../domain/types';
import { validate, weatherDates } from '../domain/validate';
import type { Prisma } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { ModelError } from '../model/model-client';
import { errorFields, logger } from '../observability/logger';
import { metrics } from '../observability/metrics';
import { inRunStage, problemRule, usageFields, validatePlanSpan } from '../observability/run-trace';
import { reconcileMemberMap, scheduleLabels } from './member-map';
import { PlanSessionsService } from './plan-sessions.service';
import { PrismaService } from '../prisma.service';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import type { StageWarnings } from '../run-log/run-log-rows';
import { RunLogService, type MemberMapEntry } from '../run-log/run-log.service';
import { WEATHER_SOURCE, WeatherError, type WeatherSource } from '../weather/weather-source';

const WEATHER_TIMEOUT_MS = 10_000;
const DAY_MINUTES = 1440;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_START_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALLOWED_INTERESTS = new Set<string>(INTERESTS);

export interface StartPlanRunInput {
  dates: string[];
  dayStart: string;
  dayEnd: string;
  start: StartPoint;
}

/** The trip a plan is checked against: its run's request, or a manual plan's own (§9). */
type PlanTrip = Pick<PlanRequest, 'dates' | 'dayStart' | 'dayEnd' | 'start'>;

function tripOf(row: { request: unknown; run: { request: unknown } | null }): PlanTrip | null {
  return ((row.run?.request ?? row.request) as PlanTrip | null) ?? null;
}

export interface PlanRunProposalResponse {
  runId: string;
  groupId: string;
  stage: 'PROPOSED';
  memberMap: MemberMapEntry[];
  candidates: Candidate[];
  frame: FrameSlot[];
  warning: AgentWarning | null;
}

export interface PlanDetailResponse {
  id: string;
  groupId: string;
  runId: string | null;
  createdBy: string | null;
  status: 'DRAFT' | 'SAVED';
  needsReview: boolean;
  highestMemberSpendVnd: number;
  memberMap: MemberMapEntry[];
  schedule: ScheduleJson;
  cost: CostSummary;
  violations: Violation[];
  warning: AgentWarning | null;
  createdAt: string;
}

export interface ConfirmRunResponse {
  plan: PlanDetailResponse;
  warning: AgentWarning | null;
}

interface StoredProposal {
  candidates: Candidate[];
  frame: FrameSlot[];
}

function json(value: object): Prisma.InputJsonValue {
  return value;
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function nextIsoDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function containsNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some(containsNul);
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).some(([k, v]) => k.includes('\u0000') || containsNul(v));
  }
  return false;
}

function highestMemberSpend(cost: CostSummary): number {
  let max = 0;
  for (const amount of Object.values(cost.perMemberVnd)) {
    if (typeof amount === 'number' && amount > max) {
      max = amount;
    }
  }
  return max;
}

function parseMemberMap(raw: unknown): MemberMapEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is { label: MemberLabel; userId: string } =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>)['label'] === 'string' &&
        typeof (item as Record<string, unknown>)['userId'] === 'string',
    )
    .map((item) => ({ label: item.label, userId: item.userId.toLowerCase() }));
}

function readBuildWarning(raw: unknown): AgentWarning | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const build = (raw as StageWarnings).build;
  return build ?? null;
}

function collectWeatherDates(runRequest: PlanTrip | null, schedule: Schedule): string[] {
  const dates = new Set<string>(runRequest ? weatherDates(runRequest) : []);
  for (const stop of schedule.stops) {
    dates.add(stop.date);
    if (stop.end > DAY_MINUTES) {
      dates.add(nextIsoDate(stop.date));
    }
  }
  return [...dates].sort();
}

function violationToError(v: Violation): ProblemErrorItem {
  return {
    rule: v.rule,
    pointer: v.stopIndex !== undefined ? `/stops/${v.stopIndex}` : '/stops',
    ...(v.stopIndex !== undefined ? { stopIndex: v.stopIndex } : {}),
    ...(v.member !== undefined ? { member: v.member } : {}),
    detail: v.detail,
  };
}

function mapAgentFailure(error: AgentFailure): never {
  if (error.cause instanceof ModelError) {
    if (error.retryable) {
      throw new ProblemException(
        'model-unavailable',
        'The planning service is temporarily unavailable. Please try again later.',
      );
    }
    throw new ProblemException('internal', 'An unexpected error occurred.');
  }
  if (error.retryable) {
    metrics.weatherUnavailable(error.stage);
    throw new ProblemException(
      'weather-unavailable',
      'The weather service is temporarily unavailable. Please try again later.',
    );
  }
  throw new ProblemException('internal', 'An unexpected error occurred.');
}

/** The run's line and metric for a failed stage: what failed, never the provider's detail. */
function logAgentFailure(error: AgentFailure): void {
  metrics.planRunEnded('failed', error.usage.elapsedMs);
  logger.warn('plan_run.failed', {
    ...usageFields(error.usage),
    stage: error.stage,
    cause: error.cause instanceof ModelError ? `model.${error.cause.kind}` : 'weather',
    retryable: error.retryable,
    error: errorFields(error),
  });
}

function mapWeatherFailure(error: unknown, stage: 'edit' | 'save'): never {
  if (error instanceof WeatherError) {
    if (error.retryable) {
      metrics.weatherUnavailable(stage);
      throw new ProblemException(
        'weather-unavailable',
        'The weather service is temporarily unavailable. Please try again later.',
      );
    }
    throw new ProblemException('internal', 'An unexpected error occurred.');
  }
  throw error;
}

export function validateStartPlanRunBody(
  body: Record<string, unknown>,
  catalog: Pick<PlaceCatalog, 'get'>,
): StartPlanRunInput {
  const errors: ProblemErrorItem[] = [];

  if (containsNul(body)) {
    throw new ProblemException('validation', 'The request body contains an invalid character.', {
      errors: [{ pointer: '', detail: 'strings must not contain NUL bytes' }],
    });
  }

  // dates
  const rawDates = body['dates'];
  const validDates: string[] = [];
  if (!Array.isArray(rawDates) || rawDates.length === 0 || rawDates.length > 7) {
    errors.push({
      pointer: '/dates',
      detail: 'must be a non-empty array of 1 to 7 distinct YYYY-MM-DD dates',
    });
  } else {
    const seen = new Set<string>();
    for (let i = 0; i < rawDates.length; i += 1) {
      const item: unknown = rawDates[i];
      if (typeof item !== 'string' || !isValidIsoDate(item)) {
        errors.push({ pointer: `/dates/${i}`, detail: 'must be a valid YYYY-MM-DD date' });
      } else if (seen.has(item)) {
        errors.push({ pointer: `/dates/${i}`, detail: 'duplicate date' });
      } else {
        seen.add(item);
        validDates.push(item);
      }
    }
  }

  // dayStart (00:00..23:59)
  const rawDayStart = body['dayStart'];
  let dayStart: string | undefined;
  let dayStartMin: number | undefined;
  if (typeof rawDayStart === 'string' && DAY_START_PATTERN.test(rawDayStart)) {
    dayStart = rawDayStart;
    dayStartMin = parseClock(rawDayStart);
  } else {
    errors.push({ pointer: '/dayStart', detail: 'must be "HH:MM" from 00:00 to 23:59' });
  }

  // dayEnd (00:00..47:59, strictly after dayStart)
  const rawDayEnd = body['dayEnd'];
  let dayEnd: string | undefined;
  if (typeof rawDayEnd === 'string' && isClock(rawDayEnd)) {
    const dayEndMin = parseClock(rawDayEnd);
    if (dayStartMin !== undefined && dayEndMin <= dayStartMin) {
      errors.push({ pointer: '/dayEnd', detail: 'must be strictly after dayStart' });
    } else {
      dayEnd = rawDayEnd;
    }
  } else {
    errors.push({ pointer: '/dayEnd', detail: 'must be "HH:MM" from 00:00 to 47:59' });
  }

  // start: { placeId } OR { lat, lon }
  const rawStart = body['start'];
  let start: StartPoint | undefined;
  if (typeof rawStart !== 'object' || rawStart === null || Array.isArray(rawStart)) {
    errors.push({
      pointer: '/start',
      detail: 'must be an object with either placeId or lat and lon',
    });
  } else {
    const record = rawStart as Record<string, unknown>;
    const hasPlaceId = record['placeId'] !== undefined;
    const hasCoords = record['lat'] !== undefined || record['lon'] !== undefined;

    if (hasPlaceId && hasCoords) {
      errors.push({
        pointer: '/start',
        detail: 'specify either placeId or lat/lon, not both',
      });
    } else if (hasPlaceId) {
      const placeId = record['placeId'];
      if (typeof placeId !== 'string' || placeId.length === 0 || !catalog.get(placeId)) {
        errors.push({
          pointer: '/start/placeId',
          detail: 'must be an existing place id from the catalog',
        });
      } else {
        start = { placeId };
      }
    } else if (hasCoords) {
      const lat = record['lat'];
      const lon = record['lon'];
      const latOk = typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90;
      const lonOk = typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180;
      if (!latOk) {
        errors.push({ pointer: '/start/lat', detail: 'must be a number from -90 to 90' });
      }
      if (!lonOk) {
        errors.push({ pointer: '/start/lon', detail: 'must be a number from -180 to 180' });
      }
      if (latOk && lonOk) {
        start = { lat, lon };
      }
    } else {
      errors.push({
        pointer: '/start',
        detail: 'must specify either placeId or lat and lon',
      });
    }
  }

  if (errors.length > 0 || dayStart === undefined || dayEnd === undefined || !start) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { dates: validDates, dayStart, dayEnd, start };
}

export function validateConfirmBody(
  body: Record<string, unknown>,
  candidateIds: ReadonlySet<string>,
): { pins: string[]; removals: string[] } {
  if (containsNul(body)) {
    throw new ProblemException('validation', 'The request body contains an invalid character.', {
      errors: [{ pointer: '', detail: 'strings must not contain NUL bytes' }],
    });
  }

  const errors: ProblemErrorItem[] = [];

  const parseIdList = (field: 'pins' | 'removals'): string[] => {
    const raw = body[field];
    if (!Array.isArray(raw)) {
      errors.push({
        pointer: `/${field}`,
        detail: 'must be an array of distinct candidate place ids',
      });
      return [];
    }
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = 0; i < raw.length; i += 1) {
      const id: unknown = raw[i];
      if (typeof id !== 'string' || !candidateIds.has(id)) {
        errors.push({
          pointer: `/${field}/${i}`,
          detail: 'must be a place id present in this run candidates',
        });
      } else if (seen.has(id)) {
        errors.push({ pointer: `/${field}/${i}`, detail: 'duplicate place id' });
      } else {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  const pins = parseIdList('pins');
  const removals = parseIdList('removals');

  const pinSet = new Set(pins);
  const overlap = removals.filter((id) => pinSet.has(id));
  if (overlap.length > 0) {
    errors.push({
      pointer: '',
      detail: `place ids cannot appear in both pins and removals: ${overlap.join(', ')}`,
    });
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { pins, removals };
}

export function validateManualScheduleBody(
  body: Record<string, unknown>,
  allowedLabels: ReadonlySet<string>,
): Schedule {
  if (containsNul(body)) {
    throw new ProblemException('validation', 'The request body contains an invalid character.', {
      errors: [{ pointer: '', detail: 'strings must not contain NUL bytes' }],
    });
  }

  const parsed = scheduleSchema.safeParse(body);
  if (!parsed.success) {
    const errors: ProblemErrorItem[] = parsed.error.issues.map((issue) => ({
      pointer: issue.path.length > 0 ? `/${issue.path.join('/')}` : '',
      detail: issue.message,
    }));
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  const labelErrors: ProblemErrorItem[] = [];
  parsed.data.stops.forEach((stop, stopIndex) => {
    for (const label of Object.keys(stop.items)) {
      if (!allowedLabels.has(label)) {
        labelErrors.push({
          pointer: `/stops/${stopIndex}/items/${label}`,
          detail: `${label} is not a member of this plan`,
        });
      }
    }
  });

  if (labelErrors.length > 0) {
    throw new ProblemException(
      'validation',
      `${labelErrors.length} ${labelErrors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors: labelErrors },
    );
  }

  return fromScheduleJson(parsed.data);
}

@Injectable()
export class PlanRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runLog: RunLogService,
    @Inject(AGENT_SERVICE) private readonly agent: AgentService,
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
    @Inject(WEATHER_SOURCE) private readonly weather: WeatherSource,
    private readonly sessions: PlanSessionsService,
  ) {}

  async verifyGroupMembership(groupId: string, callerId: string): Promise<boolean> {
    if (!isUuid(groupId) || !isUuid(callerId)) return false;
    const member = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: callerId } },
      select: { groupId: true },
    });
    return member !== null;
  }

  async startRun(
    groupId: string,
    callerId: string,
    body: Record<string, unknown>,
  ): Promise<PlanRunProposalResponse> {
    const input = validateStartPlanRunBody(body, this.catalog);
    const sessionId =
      body['sessionId'] === undefined
        ? null
        : await this.sessions.requireOpen(body['sessionId'], callerId, groupId, 'agent');

    const group = await this.prisma.group.findUniqueOrThrow({
      where: { id: groupId },
      select: {
        totalVnd: true,
        members: {
          orderBy: { userId: 'asc' },
          select: {
            userId: true,
            capVnd: true,
            user: { select: { interests: true } },
          },
        },
      },
    });

    const memberMap: MemberMapEntry[] = group.members.map((m, idx) => ({
      label: `m${idx + 1}`,
      userId: m.userId.toLowerCase(),
    }));

    const request: PlanRequest = {
      groupTotalVnd: Number(group.totalVnd),
      members: group.members.map((m, idx) => ({
        label: `m${idx + 1}`,
        capVnd: m.capVnd === null ? null : Number(m.capVnd),
        interests: m.user.interests.filter((t): t is Interest => ALLOWED_INTERESTS.has(t)),
      })),
      dates: input.dates,
      dayStart: input.dayStart,
      dayEnd: input.dayEnd,
      start: input.start,
    };

    const runId = await this.runLog.start({
      groupId,
      createdBy: callerId,
      request,
      memberMap,
      sessionId,
    });

    return inRunStage({ runId, groupId }, 'propose', () =>
      this.propose(runId, groupId, callerId, request, memberMap),
    );
  }

  private async propose(
    runId: string,
    groupId: string,
    callerId: string,
    request: PlanRequest,
    memberMap: MemberMapEntry[],
  ): Promise<PlanRunProposalResponse> {
    metrics.planRunStarted();
    logger.info('plan_run.started', { dates: request.dates.length, members: memberMap.length });
    try {
      const proposal = await this.agent.propose({ userId: callerId, groupId, runId }, request);

      await this.prisma.$transaction(async (tx) => {
        await this.runLog.record(runId, 'propose', proposal, tx);
        await tx.agentRun.update({
          where: { id: runId },
          data: {
            stage: 'PROPOSED',
            proposal: json({ candidates: proposal.candidates, frame: proposal.frame }),
          },
        });
      });

      logger.info('plan_run.proposed', {
        ...usageFields(proposal.usage),
        candidates: proposal.candidates.length,
        warning: proposal.warning?.limit,
      });
      return {
        runId: runId.toLowerCase(),
        groupId: groupId.toLowerCase(),
        stage: 'PROPOSED',
        memberMap,
        candidates: proposal.candidates,
        frame: proposal.frame,
        warning: proposal.warning ?? null,
      };
    } catch (error) {
      if (error instanceof AgentFailure) {
        await this.prisma.$transaction(async (tx) => {
          await this.runLog.record(runId, 'propose', error, tx);
        });
        logAgentFailure(error);
        mapAgentFailure(error);
      }
      throw error;
    }
  }

  async loadRunForConfirm(
    runId: string,
    callerId: string,
  ): Promise<{
    id: string;
    groupId: string;
    stage: string;
    proposal: StoredProposal | null;
  }> {
    if (!isUuid(runId) || !isUuid(callerId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const run = await this.prisma.agentRun.findUnique({
      where: { id: runId },
      select: {
        id: true,
        groupId: true,
        createdBy: true,
        stage: true,
        proposal: true,
      },
    });
    if (!run || run.createdBy.toLowerCase() !== callerId) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const isMember = await this.verifyGroupMembership(run.groupId, callerId);
    if (!isMember) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    if (run.stage !== 'PROPOSED') {
      throw new ProblemException(
        'run-already-confirmed',
        'This planning run cannot be confirmed in its current stage.',
      );
    }

    return {
      id: run.id.toLowerCase(),
      groupId: run.groupId.toLowerCase(),
      stage: run.stage,
      proposal: run.proposal as StoredProposal | null,
    };
  }

  async confirmRun(
    run: { id: string; groupId: string },
    callerId: string,
    pins: string[],
    removals: string[],
  ): Promise<ConfirmRunResponse> {
    return inRunStage({ runId: run.id, groupId: run.groupId }, 'build', () =>
      this.build(run.id, callerId, pins, removals),
    );
  }

  private async build(
    runId: string,
    callerId: string,
    pins: string[],
    removals: string[],
  ): Promise<ConfirmRunResponse> {
    // Atomic PROPOSED -> BUILDING lock so concurrent Confirms never build twice.
    const claimed = await this.prisma.agentRun.updateMany({
      where: { id: runId, stage: 'PROPOSED' },
      data: { stage: 'BUILDING' },
    });
    if (claimed.count === 0) {
      throw new ProblemException(
        'run-already-confirmed',
        'This planning run has already been confirmed.',
      );
    }

    try {
      const run = await this.prisma.agentRun.findUniqueOrThrow({
        where: { id: runId },
        select: {
          id: true,
          groupId: true,
          request: true,
          memberMap: true,
          proposal: true,
          toolCalls: true,
          repairRounds: true,
          durationMs: true,
          inputTokens: true,
          outputTokens: true,
          sessionId: true,
        },
      });

      const request = run.request as unknown as PlanRequest;
      const proposal = run.proposal as unknown as StoredProposal;
      const memberMap = parseMemberMap(run.memberMap);
      const labels = memberMap.map((m) => m.label);

      const draft = await this.agent.build(
        { userId: callerId, groupId: run.groupId, runId: run.id },
        {
          request,
          proposal: {
            candidates: proposal.candidates,
            frame: proposal.frame,
            usage: {
              toolCalls: run.toolCalls,
              repairRounds: run.repairRounds,
              elapsedMs: run.durationMs,
              inputTokens: run.inputTokens,
              outputTokens: run.outputTokens,
            },
          },
          pins,
          removals,
        },
      );

      const cost = computeCost(draft.schedule, labels, this.catalog);
      const highest = highestMemberSpend(cost);
      const scheduleJson = toScheduleJson(draft.schedule);

      const createdPlan = await this.prisma.$transaction(async (tx) => {
        await this.runLog.record(runId, 'build', draft, tx);
        await tx.agentRun.update({
          where: { id: runId },
          data: { stage: 'BUILT', pins, removals },
        });
        return tx.plan.create({
          data: {
            groupId: run.groupId,
            status: 'DRAFT',
            highestMemberSpendVnd: BigInt(highest),
            needsReview: false,
            createdBy: callerId,
            schedule: json(scheduleJson),
            runId: run.id,
            memberMap: json(memberMap),
            sessionId: run.sessionId,
          },
        });
      });

      metrics.planRunEnded(
        draft.schedule.stops.length > 0 ? 'draft' : 'no_draft',
        draft.usage.elapsedMs,
      );
      logger.info('plan_run.built', {
        ...usageFields(draft.usage),
        planId: createdPlan.id.toLowerCase(),
        stops: draft.schedule.stops.length,
        violations: draft.violations.length,
        warning: draft.warning?.limit,
      });
      return {
        plan: {
          id: createdPlan.id.toLowerCase(),
          groupId: createdPlan.groupId.toLowerCase(),
          runId: createdPlan.runId?.toLowerCase() ?? null,
          createdBy: createdPlan.createdBy?.toLowerCase() ?? null,
          status: 'DRAFT',
          needsReview: createdPlan.needsReview,
          highestMemberSpendVnd: Number(createdPlan.highestMemberSpendVnd),
          memberMap,
          schedule: scheduleJson,
          cost,
          violations: draft.violations,
          warning: draft.warning ?? null,
          createdAt: createdPlan.createdAt.toISOString(),
        },
        warning: draft.warning ?? null,
      };
    } catch (error) {
      if (error instanceof AgentFailure) {
        try {
          await this.prisma.$transaction(async (tx) => {
            await this.runLog.record(runId, 'build', error, tx);
            await tx.agentRun.update({
              where: { id: runId },
              data: { stage: 'PROPOSED' },
            });
          });
        } catch (logError) {
          await this.releaseBuildingStage(runId);
          throw logError;
        }
        logAgentFailure(error);
        mapAgentFailure(error);
      }

      await this.releaseBuildingStage(runId);
      throw error;
    }
  }

  async loadPlanForMutation(
    planId: string,
    callerId: string,
    requireDraft: boolean,
  ): Promise<{
    id: string;
    groupId: string;
    runId: string | null;
    createdBy: string | null;
    status: 'DRAFT' | 'SAVED';
    needsReview: boolean;
    highestMemberSpendVnd: bigint;
    schedule: unknown;
    createdAt: Date;
    sessionId: string | null;
    memberMap: MemberMapEntry[];
    runRequest: PlanTrip | null;
    warning: AgentWarning | null;
    groupTotalVnd: number;
    currentCapsVnd: (number | null)[];
  }> {
    if (!isUuid(planId) || !isUuid(callerId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      include: {
        run: { select: { request: true, warning: true } },
        group: {
          select: {
            totalVnd: true,
            members: { select: { userId: true, capVnd: true } },
          },
        },
      },
    });

    if (!plan || plan.createdBy?.toLowerCase() !== callerId) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const isMember = plan.group.members.some((m) => m.userId.toLowerCase() === callerId);
    if (!isMember) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    if (requireDraft && plan.status !== 'DRAFT') {
      throw new ProblemException('plan-already-saved', 'A saved plan cannot be edited.');
    }

    return {
      id: plan.id.toLowerCase(),
      groupId: plan.groupId.toLowerCase(),
      runId: plan.runId?.toLowerCase() ?? null,
      createdBy: plan.createdBy?.toLowerCase() ?? null,
      status: plan.status,
      needsReview: plan.needsReview,
      highestMemberSpendVnd: plan.highestMemberSpendVnd,
      schedule: plan.schedule,
      createdAt: plan.createdAt,
      sessionId: plan.sessionId?.toLowerCase() ?? null,
      memberMap: reconcileMemberMap(
        parseMemberMap(plan.memberMap),
        plan.group.members.map((m) => m.userId),
        scheduleLabels(plan.schedule),
      ),
      runRequest: tripOf(plan),
      warning: readBuildWarning(plan.run?.warning),
      groupTotalVnd: Number(plan.group.totalVnd),
      currentCapsVnd: plan.group.members.map((m) => (m.capVnd === null ? null : Number(m.capVnd))),
    };
  }

  async editDraftPlan(
    plan: Awaited<ReturnType<PlanRunsService['loadPlanForMutation']>>,
    schedule: Schedule,
  ): Promise<PlanDetailResponse> {
    const labels = plan.memberMap.map((m) => m.label);
    const weatherRows = await this.fetchWeather(
      collectWeatherDates(plan.runRequest, schedule),
      'edit',
    );

    const cost = computeCost(schedule, labels, this.catalog);
    const violations = validate(schedule, {
      labels,
      capsVnd: plan.currentCapsVnd,
      groupTotalVnd: plan.groupTotalVnd,
      catalog: this.catalog,
      weather: weatherRows,
      start: plan.runRequest?.start ?? { lat: 0, lon: 0 },
      dayStart: plan.runRequest?.dayStart ?? '00:00',
    });

    const highest = highestMemberSpend(cost);
    const scheduleJson = toScheduleJson(schedule);

    const updated = await this.prisma.plan.update({
      where: { id: plan.id },
      data: {
        schedule: json(scheduleJson),
        highestMemberSpendVnd: BigInt(highest),
        memberMap: json(plan.memberMap),
      },
    });

    if (plan.sessionId) {
      // plan-sessions.md §3: an edit is a PUT that changes an agent-built draft's schedule.
      const before = parseSchedule(plan.schedule);
      const changed =
        !before.ok ||
        JSON.stringify(toScheduleJson(before.schedule)) !== JSON.stringify(scheduleJson);
      await this.sessions.countCheck(plan.sessionId, {
        edit: plan.runId !== null && changed,
        violations: violations.length,
      });
    }

    return {
      id: updated.id.toLowerCase(),
      groupId: updated.groupId.toLowerCase(),
      runId: plan.runId,
      createdBy: plan.createdBy,
      status: updated.status,
      needsReview: updated.needsReview,
      highestMemberSpendVnd: Number(updated.highestMemberSpendVnd),
      memberMap: plan.memberMap,
      schedule: scheduleJson,
      cost,
      violations,
      warning: plan.warning,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async savePlan(planId: string, callerId: string): Promise<PlanDetailResponse> {
    const plan = await this.loadPlanForMutation(planId, callerId, false);
    return inRunStage({ runId: plan.runId, groupId: plan.groupId }, 'save', () => this.save(plan));
  }

  private async save(
    plan: Awaited<ReturnType<PlanRunsService['loadPlanForMutation']>>,
  ): Promise<PlanDetailResponse> {
    const labels = plan.memberMap.map((m) => m.label);

    if (plan.status === 'SAVED' && !plan.needsReview) {
      const parsed = parseSchedule(plan.schedule);
      const scheduleJson: ScheduleJson = parsed.ok
        ? toScheduleJson(parsed.schedule)
        : { stops: [] };
      const cost = parsed.ok
        ? computeCost(parsed.schedule, labels, this.catalog)
        : { perMemberVnd: {}, totalVnd: 0 };
      return {
        id: plan.id,
        groupId: plan.groupId,
        runId: plan.runId,
        createdBy: plan.createdBy,
        status: 'SAVED',
        needsReview: false,
        highestMemberSpendVnd: Number(plan.highestMemberSpendVnd),
        memberMap: plan.memberMap,
        schedule: scheduleJson,
        cost,
        violations: [],
        warning: plan.warning,
        createdAt: plan.createdAt.toISOString(),
      };
    }

    const parsed = parseSchedule(plan.schedule);
    if (!parsed.ok) {
      const errors: ProblemErrorItem[] = parsed.issues.map((detail) => ({
        rule: 'schema',
        pointer: '/stops',
        detail,
      }));
      if (plan.sessionId) {
        await this.sessions.countCheck(plan.sessionId, { edit: false, violations: errors.length });
      }
      throw new ProblemException(
        'plan-validation-failed',
        `Plan failed ${errors.length} validation ${errors.length === 1 ? 'rule' : 'rules'}`,
        { errors },
      );
    }

    const weatherRows = await this.fetchWeather(
      collectWeatherDates(plan.runRequest, parsed.schedule),
      'save',
    );

    const { problems: violations } = validatePlanSpan('save', () => ({
      problems: validate(parsed.schedule, {
        labels,
        capsVnd: plan.currentCapsVnd,
        groupTotalVnd: plan.groupTotalVnd,
        catalog: this.catalog,
        weather: weatherRows,
        start: plan.runRequest?.start ?? { lat: 0, lon: 0 },
        dayStart: plan.runRequest?.dayStart ?? '00:00',
      }),
    }));

    if (violations.length > 0) {
      metrics.violationsBlocked('save', violations.map(problemRule));
      logger.info('plan.save_refused', { planId: plan.id, violations: violations.length });
      if (plan.sessionId) {
        await this.sessions.countCheck(plan.sessionId, {
          edit: false,
          violations: violations.length,
        });
      }
      throw new ProblemException(
        'plan-validation-failed',
        `Plan failed ${violations.length} validation ${violations.length === 1 ? 'rule' : 'rules'}`,
        { errors: violations.map(violationToError) },
      );
    }

    const cost = computeCost(parsed.schedule, labels, this.catalog);
    const highest = highestMemberSpend(cost);
    const scheduleJson = toScheduleJson(parsed.schedule);

    const { saved, closed } = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.plan.update({
        where: { id: plan.id },
        data: {
          status: 'SAVED',
          highestMemberSpendVnd: BigInt(highest),
          needsReview: false,
          memberMap: json(plan.memberMap),
        },
      });
      const closed = plan.sessionId ? await this.sessions.close(tx, plan.sessionId) : null;
      return { saved, closed };
    });

    metrics.planSaved();
    logger.info('plan.saved', { planId: plan.id, stops: parsed.schedule.stops.length });
    if (closed) this.sessions.logSaved(closed, plan.id, plan.runId);
    return {
      id: saved.id.toLowerCase(),
      groupId: saved.groupId.toLowerCase(),
      runId: plan.runId,
      createdBy: plan.createdBy,
      status: 'SAVED',
      needsReview: false,
      highestMemberSpendVnd: Number(saved.highestMemberSpendVnd),
      memberMap: plan.memberMap,
      schedule: scheduleJson,
      cost,
      violations: [],
      warning: plan.warning,
      createdAt: saved.createdAt.toISOString(),
    };
  }

  /** plan-runs.md §9: an empty manual DRAFT, no run, the group's members now, the caller's trip. */
  async createManualPlan(
    groupId: string,
    callerId: string,
    body: Record<string, unknown>,
  ): Promise<PlanDetailResponse> {
    const input = validateStartPlanRunBody(body, this.catalog);
    const sessionId = await this.sessions.requireOpen(
      body['sessionId'],
      callerId,
      groupId,
      'manual',
    );
    const trip: PlanTrip = {
      dates: input.dates,
      dayStart: input.dayStart,
      dayEnd: input.dayEnd,
      start: input.start,
    };

    const group = await this.prisma.group.findUniqueOrThrow({
      where: { id: groupId },
      select: { totalVnd: true, members: { select: { userId: true, capVnd: true } } },
    });
    const memberMap = reconcileMemberMap(
      [],
      group.members.map((m) => m.userId),
      [],
    );
    const created = await this.prisma.plan.create({
      data: {
        groupId,
        status: 'DRAFT',
        highestMemberSpendVnd: 0n,
        createdBy: callerId,
        schedule: json({ stops: [] }),
        memberMap: json(memberMap),
        request: json(trip),
        sessionId,
      },
    });

    logger.info('plan.manual_created', { planId: created.id.toLowerCase(), groupId, sessionId });
    return this.serializeReadPlan({ ...created, run: null }, group);
  }

  async listGroupPlans(groupId: string, callerId: string): Promise<PlanDetailResponse[]> {
    const isMember = await this.verifyGroupMembership(groupId, callerId);
    if (!isMember) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const group = await this.prisma.group.findUniqueOrThrow({
      where: { id: groupId },
      select: {
        totalVnd: true,
        members: { select: { userId: true, capVnd: true } },
      },
    });

    const rows = await this.prisma.plan.findMany({
      where: {
        groupId,
        OR: [{ status: 'SAVED' }, { status: 'DRAFT', createdBy: callerId }],
      },
      include: {
        run: { select: { request: true, warning: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });

    return rows.map((row) => this.serializeReadPlan(row, group));
  }

  async getPlan(planId: string, callerId: string): Promise<PlanDetailResponse> {
    if (!isUuid(planId) || !isUuid(callerId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      include: {
        run: { select: { request: true, warning: true } },
        group: {
          select: {
            totalVnd: true,
            members: { select: { userId: true, capVnd: true } },
          },
        },
      },
    });

    if (!plan) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const isMember = plan.group.members.some((m) => m.userId.toLowerCase() === callerId);
    if (!isMember) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    if (plan.status === 'DRAFT' && plan.createdBy?.toLowerCase() !== callerId) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    return this.serializeReadPlan(plan, plan.group);
  }

  private serializeReadPlan(
    row: {
      id: string;
      groupId: string;
      runId: string | null;
      createdBy: string | null;
      status: 'DRAFT' | 'SAVED';
      needsReview: boolean;
      highestMemberSpendVnd: bigint;
      schedule: unknown;
      createdAt: Date;
      memberMap: unknown;
      request: unknown;
      run: { request: unknown; warning: unknown } | null;
    },
    group: { totalVnd: bigint; members: { userId: string; capVnd: bigint | null }[] },
  ): PlanDetailResponse {
    const groupTotalVnd = Number(group.totalVnd);
    const currentCapsVnd = group.members.map((m) => (m.capVnd === null ? null : Number(m.capVnd)));
    const memberMap = reconcileMemberMap(
      parseMemberMap(row.memberMap),
      group.members.map((m) => m.userId),
      scheduleLabels(row.schedule),
    );
    const runRequest = tripOf(row);
    const labels = memberMap.map((m) => m.label);
    const parsed = parseSchedule(row.schedule);
    const scheduleJson: ScheduleJson = parsed.ok ? toScheduleJson(parsed.schedule) : { stops: [] };
    const cost = parsed.ok
      ? computeCost(parsed.schedule, labels, this.catalog)
      : { perMemberVnd: {}, totalVnd: 0 };

    // GET never calls live weather (a forecast outage must not break viewing plans);
    // for DRAFT reloads we still report deterministic non-weather violations.
    const violations =
      row.status === 'DRAFT' && parsed.ok
        ? validate(parsed.schedule, {
            labels,
            capsVnd: currentCapsVnd,
            groupTotalVnd,
            catalog: this.catalog,
            weather: [],
            start: runRequest?.start ?? { lat: 0, lon: 0 },
            dayStart: runRequest?.dayStart ?? '00:00',
          })
        : [];

    return {
      id: row.id.toLowerCase(),
      groupId: row.groupId.toLowerCase(),
      runId: row.runId?.toLowerCase() ?? null,
      createdBy: row.createdBy?.toLowerCase() ?? null,
      status: row.status,
      needsReview: row.needsReview,
      highestMemberSpendVnd: Number(row.highestMemberSpendVnd),
      memberMap,
      schedule: scheduleJson,
      cost,
      violations,
      warning: readBuildWarning(row.run?.warning),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async fetchWeather(
    dates: readonly string[],
    stage: 'edit' | 'save',
  ): Promise<HourlyWeather[]> {
    if (dates.length === 0) return [];
    try {
      return await this.weather.hourly(dates, AbortSignal.timeout(WEATHER_TIMEOUT_MS));
    } catch (error) {
      mapWeatherFailure(error, stage);
    }
  }

  private async releaseBuildingStage(runId: string): Promise<void> {
    await this.prisma.agentRun
      .updateMany({ where: { id: runId, stage: 'BUILDING' }, data: { stage: 'PROPOSED' } })
      .catch(() => undefined);
  }
}
