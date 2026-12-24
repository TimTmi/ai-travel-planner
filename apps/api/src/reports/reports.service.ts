import { Inject, Injectable } from '@nestjs/common';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import { isUuid } from '../groups/spending-cap.service';
import { logger } from '../observability/logger';
import { inRunStage, traceIdOfRun } from '../observability/run-trace';
import { memberLabel } from '../plans/member-label';
import type { MutablePlan } from '../plans/plan-runs.service';
import { PrismaService } from '../prisma.service';
import { ProblemException } from '../problems/problem.exception';
import type { StopReportBody, StopReportReason } from './report-body';

// docs/contract/reports.md: reports on a stop of a saved plan, the report list, and the run log
// with the reports on its run. Reports are read by people only: nothing here is ever given to the
// agent, a prompt or a schedule (§1). The note is stored and returned, never logged.

export interface StopReportResponse {
  id: string;
  planId: string;
  groupId: string;
  runId: string | null;
  planVersion: number;
  stopIndex: number;
  placeId: string;
  placeName: string | null;
  date: string;
  reason: StopReportReason;
  note: string;
  reporterLabel: string;
  isMine: boolean;
  createdAt: string;
}

export interface RunLogResponse {
  runId: string;
  groupId: string;
  traceId: string;
  stage: 'PROPOSING' | 'PROPOSED' | 'BUILDING' | 'BUILT';
  startedAt: string;
  planId: string | null;
  planStatus: 'DRAFT' | 'SAVED' | null;
  toolCalls: number;
  repairRounds: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  warning: unknown;
  violationsBlocked: unknown;
  toolLog: {
    seq: number;
    tool: string;
    args: string;
    ok: boolean;
    error: string | null;
    durationMs: number;
    createdAt: string;
  }[];
  reports: StopReportResponse[];
}

/** The stop a report names: as it is in the version reported on (§1). */
export interface ReportedStop {
  index: number;
  placeId: string;
  date: string;
}

const REPORT_SELECT = {
  id: true,
  planId: true,
  runId: true,
  reporterId: true,
  planVersion: true,
  stopIndex: true,
  placeId: true,
  date: true,
  reason: true,
  note: true,
  createdAt: true,
  plan: { select: { groupId: true } },
  reporter: { select: { displayName: true } },
} as const;

interface ReportRow {
  id: string;
  planId: string;
  runId: string | null;
  reporterId: string | null;
  planVersion: number;
  stopIndex: number;
  placeId: string;
  date: string;
  reason: StopReportReason;
  note: string;
  createdAt: Date;
  plan: { groupId: string };
  reporter: { displayName: string | null } | null;
}

function notFound(): ProblemException {
  return new ProblemException('not-found', 'The requested resource was not found.');
}

/**
 * §3 step 5: the stop at `index` of a plan's stored schedule, else `404`. A saved plan's schedule
 * passed the validator, so a stop that is not as expected is treated as missing.
 */
export function reportedStop(schedule: unknown, index: number): ReportedStop {
  const stops = (schedule as { stops?: unknown } | null)?.stops;
  const stop: unknown = Array.isArray(stops) ? stops[index] : undefined;
  const { placeId, date } = (stop ?? {}) as { placeId?: unknown; date?: unknown };
  if (typeof placeId !== 'string' || typeof date !== 'string') throw notFound();
  return { index, placeId, date };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
  ) {}

  /**
   * §3 step 7, after every check: stores the report and writes `stop.reported` in the run's trace
   * and log (§1). `plan` is SAVED and was read at `plan.current.version`.
   */
  create(
    plan: MutablePlan,
    stop: ReportedStop,
    body: StopReportBody,
    callerId: string,
  ): Promise<StopReportResponse> {
    return inRunStage({ runId: plan.runId, groupId: plan.groupId }, 'report', async (span) => {
      const row = await this.prisma.stopReport.create({
        data: {
          planId: plan.id,
          runId: plan.runId,
          reporterId: callerId,
          planVersion: plan.current.version,
          stopIndex: stop.index,
          placeId: stop.placeId,
          date: stop.date,
          reason: body.reason,
          note: body.note,
        },
        select: REPORT_SELECT,
      });
      // Ids, the index, the catalog place and the reason only: never the note or the reporter.
      span.addEvent('stop.reported', {
        'report.id': row.id,
        'plan.id': plan.id,
        'stop.index': stop.index,
        'place.id': stop.placeId,
        reason: body.reason,
      });
      logger.info('stop.reported', {
        reportId: row.id,
        planId: plan.id,
        stopIndex: stop.index,
        placeId: stop.placeId,
        reason: body.reason,
      });
      return this.toResponse(row, callerId);
    });
  }

  /** §4: every report for an admin; else the reports on plans of the caller's current groups. */
  async list(callerId: string): Promise<{ reports: StopReportResponse[] }> {
    const admin = await this.isAdmin(callerId);
    const rows = await this.prisma.stopReport.findMany({
      where: admin ? {} : { plan: { group: { members: { some: { userId: callerId } } } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: REPORT_SELECT,
    });
    return { reports: rows.map((row) => this.toResponse(row, callerId)) };
  }

  /** §5: the run log, for an admin, or a current member when the plan is saved or the run theirs. */
  async runLog(runId: string, callerId: string): Promise<RunLogResponse> {
    if (!isUuid(runId)) throw notFound();
    const run = await this.prisma.agentRun.findUnique({
      where: { id: runId },
      select: {
        id: true,
        groupId: true,
        createdBy: true,
        stage: true,
        startedAt: true,
        toolCalls: true,
        repairRounds: true,
        durationMs: true,
        inputTokens: true,
        outputTokens: true,
        warning: true,
        violationsBlocked: true,
        plan: { select: { id: true, status: true } },
        group: { select: { members: { where: { userId: callerId }, select: { userId: true } } } },
        toolLog: { orderBy: { seq: 'asc' } },
        reports: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: REPORT_SELECT },
      },
    });
    if (!run) throw notFound();
    const isMember = run.group.members.length > 0;
    const mayRead =
      (isMember && (run.plan?.status === 'SAVED' || run.createdBy.toLowerCase() === callerId)) ||
      (await this.isAdmin(callerId));
    if (!mayRead) throw notFound();

    return {
      runId: run.id,
      groupId: run.groupId,
      traceId: traceIdOfRun(run.id),
      stage: run.stage,
      startedAt: run.startedAt.toISOString(),
      planId: run.plan?.id ?? null,
      planStatus: run.plan?.status ?? null,
      toolCalls: run.toolCalls,
      repairRounds: run.repairRounds,
      durationMs: run.durationMs,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      warning: run.warning ?? null,
      violationsBlocked: run.violationsBlocked,
      toolLog: run.toolLog.map((call) => ({
        seq: call.seq,
        tool: call.tool,
        args: call.args,
        ok: call.ok,
        error: call.error,
        durationMs: call.durationMs,
        createdAt: call.createdAt.toISOString(),
      })),
      reports: run.reports.map((row) => this.toResponse(row, callerId)),
    };
  }

  private async isAdmin(callerId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: callerId },
      select: { role: true },
    });
    return user?.role === 'ADMIN';
  }

  private toResponse(row: ReportRow, callerId: string): StopReportResponse {
    return {
      id: row.id,
      planId: row.planId,
      groupId: row.plan.groupId,
      runId: row.runId,
      planVersion: row.planVersion,
      stopIndex: row.stopIndex,
      placeId: row.placeId,
      placeName: this.catalog.get(row.placeId)?.name ?? null,
      date: row.date,
      reason: row.reason,
      note: row.note,
      reporterLabel: memberLabel(row.reporter?.displayName ?? null, row.reporterId, callerId),
      isMine: row.reporterId === callerId,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
