import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AgentFailure,
  type AgentService,
  type AgentSession,
  type BuildInput,
  type Draft,
  type Proposal,
} from '../../src/agent/agent-service';
import type { PublicHoliday } from '../../src/domain/holidays';
import type { HourlyWeather, PlanRequest } from '../../src/domain/types';
import { ModelError } from '../../src/model/model-client';
import { fileWeatherSource } from '../../src/weather/file-weather-source';
import { WeatherError, type WeatherSource } from '../../src/weather/weather-source';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../helpers/fixture';
import { StubAgentService } from '../helpers/stub-agent';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/plan-runs.md. Section numbers below refer to that file.

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  'invalid-json': { status: 400, title: 'Malformed JSON' },
  validation: { status: 400, title: 'Invalid request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  'not-found': { status: 404, title: 'Not found' },
  'run-already-confirmed': { status: 409, title: 'Run already confirmed' },
  'plan-already-saved': { status: 409, title: 'Plan already saved' },
  'version-mismatch': { status: 412, title: 'Plan changed since read' },
  'precondition-required': { status: 428, title: 'Version required' },
  'plan-validation-failed': { status: 422, title: 'Plan violates rules' },
  'model-unavailable': { status: 503, title: 'Planning service unavailable' },
  'weather-unavailable': { status: 503, title: 'Weather service unavailable' },
  internal: { status: 500, title: 'Internal error' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

// UUID order: BOB < ALICE < CAROL
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const CAROL = 'a3c5e7f9-1b2d-4f6a-8c0e-2d4f6a8b0c1e';

const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const MISSING_UUID = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';

const ANY_STRING: unknown = expect.any(String);

function bearer(token: string): string {
  return `Bearer ${token}`;
}

function bodyOf(res: request.Response): Record<string, unknown> {
  expect(typeof res.body).toBe('object');
  expect(res.body).not.toBeNull();
  return res.body as Record<string, unknown>;
}

function expectProblem(res: request.Response, slug: ProblemSlug): Record<string, unknown> {
  const { status, title } = PROBLEMS[slug];
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json(;|$)/);

  const body = bodyOf(res);
  expect(body['type']).toBe(`${PROBLEM_BASE}${slug}`);
  expect(body['title']).toBe(title);
  expect(body['status']).toBe(status);
  expect(typeof body['detail']).toBe('string');
  expect(body['detail']).not.toBe('');

  if (status === 401) {
    expect(res.headers['www-authenticate']).toMatch(/^Bearer\b/);
  }
  return body;
}

class ControllableAgent implements AgentService {
  private readonly fallback: StubAgentService;
  nextPropose?: (session: AgentSession, request: PlanRequest) => Promise<Proposal>;
  nextBuild?: (session: AgentSession, input: BuildInput) => Promise<Draft>;

  constructor() {
    this.fallback = new StubAgentService(fixtureCatalog());
  }

  propose(session: AgentSession, req: PlanRequest): Promise<Proposal> {
    if (this.nextPropose) {
      const fn = this.nextPropose;
      this.nextPropose = undefined;
      return fn(session, req);
    }
    return this.fallback.propose(session, req);
  }

  build(session: AgentSession, input: BuildInput): Promise<Draft> {
    if (this.nextBuild) {
      const fn = this.nextBuild;
      this.nextBuild = undefined;
      return fn(session, input);
    }
    return this.fallback.build(session, input);
  }
}

class ControllableWeather implements WeatherSource {
  private readonly fileSource = fileWeatherSource(join(FIXTURE_DATA_DIR, 'weather.json'));
  nextError?: WeatherError;
  lastDates: readonly string[] = [];

  hourly(dates: readonly string[], signal: AbortSignal): Promise<HourlyWeather[]> {
    this.lastDates = dates;
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = undefined;
      return Promise.reject(err);
    }
    return this.fileSource.hourly(dates, signal);
  }

  holidays(dates: readonly string[]): PublicHoliday[] {
    return this.fileSource.holidays(dates);
  }
}

describe('Plan Runs & Plans API (docs/contract/plan-runs.md)', () => {
  const catalog = fixtureCatalog();
  const agent = new ControllableAgent();
  const weather = new ControllableWeather();

  let harness: TestAppHarness;
  let aliceToken: string;
  let bobToken: string;
  let carolToken: string;

  beforeAll(async () => {
    harness = await createTestApp({
      catalog,
      agentService: agent,
      weatherSource: weather,
    });
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
    carolToken = await harness.auth.signToken({ sub: CAROL });
  });

  beforeEach(async () => {
    agent.nextPropose = undefined;
    agent.nextBuild = undefined;
    weather.nextError = undefined;
    await harness.resetDatabase();
    await seedGroup();
  });

  afterAll(async () => {
    await harness?.close();
  });

  async function seedGroup(): Promise<void> {
    await harness.prisma.user.createMany({
      data: [
        { id: ALICE, interests: ['history', 'culture'] },
        { id: BOB, interests: ['food', 'cafe'] },
        { id: CAROL, interests: ['nature'] },
      ],
    });
    await harness.prisma.group.create({
      data: { id: GROUP, totalVnd: 500_000n, createdBy: ALICE },
    });
    await harness.prisma.groupMember.createMany({
      data: [
        { groupId: GROUP, userId: ALICE, capVnd: 300_000n },
        { groupId: GROUP, userId: BOB, capVnd: 200_000n },
      ],
    });
  }

  function startRun(
    token = aliceToken,
    body: unknown = {
      dates: ['2027-01-01'],
      dayStart: '08:00',
      dayEnd: '21:00',
      start: { placeId: 'p001' },
    },
    groupId = GROUP,
  ): request.Test {
    return request(harness.app.getHttpServer())
      .post(`/v1/groups/${groupId}/plan-runs`)
      .set('Authorization', bearer(token))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(body));
  }

  function confirmRun(
    runId: string,
    token = aliceToken,
    body: unknown = { pins: ['p001'], removals: ['p002'] },
  ): request.Test {
    return request(harness.app.getHttpServer())
      .post(`/v1/plan-runs/${runId}/confirm`)
      .set('Authorization', bearer(token))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(body));
  }

  function putPlan(planId: string, schedule: unknown, token = aliceToken): request.Test {
    return request(harness.app.getHttpServer())
      .put(`/v1/plans/${planId}`)
      .set('Authorization', bearer(token))
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(schedule));
  }

  function savePlan(planId: string, token = aliceToken): request.Test {
    return request(harness.app.getHttpServer())
      .post(`/v1/plans/${planId}/save`)
      .set('Authorization', bearer(token));
  }

  async function createDraftPlan(): Promise<{ runId: string; planId: string }> {
    const runRes = await startRun();
    expect(runRes.status).toBe(201);
    const runId = bodyOf(runRes)['runId'] as string;

    const confirmRes = await confirmRun(runId);
    expect(confirmRes.status).toBe(201);
    const plan = bodyOf(confirmRes)['plan'] as Record<string, unknown>;
    return { runId, planId: plan['id'] as string };
  }

  /**
   * Each validator rule Save refuses, on one plan: an agent's draft (§7) or a manual one (§9), so
   * both modes are checked against the same fixtures. The group starts with BOB (m1) and ALICE (m2).
   */
  async function expectEverySaveRuleRefused(planId: string): Promise<void> {
    // 1) unknown-place
    await expect(
      putPlan(planId, {
        stops: [{ placeId: 'p999', date: '2027-01-01', start: '09:00', end: '11:00', items: {} }],
      }),
    ).resolves.toMatchObject({ status: 200 });
    const unknownPlaceSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    expect((unknownPlaceSave['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
      'unknown-place',
    );

    // 2) unknown-item + missing-ticket
    await putPlan(planId, {
      stops: [
        {
          placeId: 'p001',
          date: '2027-01-01',
          start: '09:00',
          end: '11:00',
          items: { m1: ['p001-fake'], m2: ['p001-m1'] },
        },
      ],
    });
    const itemSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    const itemRules = (itemSave['errors'] as { rule: string }[]).map((e) => e.rule);
    expect(itemRules).toContain('unknown-item');
    expect(itemRules).toContain('missing-ticket');

    // 3) closed (p002 closed on Monday 2027-01-04)
    await putPlan(planId, {
      stops: [
        {
          placeId: 'p002',
          date: '2027-01-04',
          start: '09:00',
          end: '11:00',
          items: { m1: ['p002-m1'], m2: ['p002-m1'] },
        },
      ],
    });
    const closedSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    expect((closedSave['errors'] as { rule: string }[]).map((e) => e.rule)).toContain('closed');

    // 4) travel-time (p001 -> p023 needs ~70 min, gap is only 5 min)
    await putPlan(planId, {
      stops: [
        {
          placeId: 'p001',
          date: '2027-01-01',
          start: '09:00',
          end: '10:00',
          items: { m1: ['p001-m1'], m2: ['p001-m1'] },
        },
        {
          placeId: 'p023',
          date: '2027-01-01',
          start: '10:05',
          end: '12:00',
          items: { m1: ['p023-m1'], m2: ['p023-m1'] },
        },
      ],
    });
    const travelSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    expect((travelSave['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
      'travel-time',
    );

    // 5) rain (p016 outdoor at 2027-01-01 14:00-15:00 where weather.json has 80% rain)
    await putPlan(planId, {
      stops: [
        {
          placeId: 'p016',
          date: '2027-01-01',
          start: '14:00',
          end: '15:00',
          items: { m1: ['p016-m1'], m2: ['p016-m1'] },
        },
      ],
    });
    const rainSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    expect((rainSave['errors'] as { rule: string }[]).map((e) => e.rule)).toContain('rain');

    // 6) over-member-cap & over-group-total (Bob cap is 200k; Carol joins later with 50k cap -> lowest cap 50k!)
    await harness.prisma.groupMember.create({
      data: { groupId: GROUP, userId: CAROL, capVnd: 50_000n },
    });
    await putPlan(planId, {
      stops: [
        {
          placeId: 'p001',
          date: '2027-01-01',
          start: '09:00',
          end: '11:00',
          items: { m1: ['p001-m1'], m2: ['p001-m1'] },
        },
      ],
    });
    const capSave = expectProblem(await savePlan(planId), 'plan-validation-failed');
    expect((capSave['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
      'over-member-cap',
    );
    for (const entry of capSave['errors'] as Record<string, unknown>[]) {
      expect(entry).toMatchObject({ rule: ANY_STRING, pointer: ANY_STRING, detail: ANY_STRING });
    }

    // Plan is STILL DRAFT after all failed Saves.
    const stored = await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });
    expect(stored.status).toBe('DRAFT');
  }

  describe('section 1: authentication across all 6 endpoints', () => {
    it('returns 401 unauthenticated without Authorization header', async () => {
      const server = harness.app.getHttpServer();
      expectProblem(await request(server).post(`/v1/groups/${GROUP}/plan-runs`), 'unauthenticated');
      expectProblem(
        await request(server).post(`/v1/plan-runs/${MISSING_UUID}/confirm`),
        'unauthenticated',
      );
      expectProblem(await request(server).put(`/v1/plans/${MISSING_UUID}`), 'unauthenticated');
      expectProblem(
        await request(server).post(`/v1/plans/${MISSING_UUID}/save`),
        'unauthenticated',
      );
      expectProblem(await request(server).get(`/v1/groups/${GROUP}/plans`), 'unauthenticated');
      expectProblem(await request(server).get(`/v1/plans/${MISSING_UUID}`), 'unauthenticated');
    });
  });

  describe('section 4: POST /v1/groups/{groupId}/plan-runs (Stage 1)', () => {
    it('creates a run with fixed memberMap sorted by userId, logs stage 1, and returns 201 proposal without building a plan', async () => {
      const res = await startRun();
      expect(res.status).toBe(201);
      expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);

      const body = bodyOf(res);
      const runId = body['runId'] as string;
      expect(typeof runId).toBe('string');
      expect(body['groupId']).toBe(GROUP);
      expect(body['stage']).toBe('PROPOSED');
      // BOB UUID sorts before ALICE UUID.
      expect(body['memberMap']).toEqual([
        { label: 'm1', userId: BOB },
        { label: 'm2', userId: ALICE },
      ]);
      expect(Array.isArray(body['candidates'])).toBe(true);
      expect((body['candidates'] as unknown[]).length).toBeGreaterThanOrEqual(8);
      expect(Array.isArray(body['frame'])).toBe(true);
      expect(body['warning']).toBeNull();

      // No Plan exists until Confirm.
      expect(await harness.prisma.plan.count()).toBe(0);

      // AgentRun persisted with stage PROPOSED and fixed memberMap.
      const storedRun = await harness.prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
      expect(storedRun.stage).toBe('PROPOSED');
      expect(storedRun.memberMap).toEqual([
        { label: 'm1', userId: BOB },
        { label: 'm2', userId: ALICE },
      ]);
    });

    it('rejects non-members with 404 and validates dates, dayStart/dayEnd, start, and NUL bytes', async () => {
      expectProblem(await startRun(carolToken), 'not-found');
      expectProblem(await startRun(aliceToken, undefined, 'not-a-uuid'), 'not-found');

      // Invalid date / duplicate dates / > 7 dates
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-02-30'],
          dayStart: '08:00',
          dayEnd: '20:00',
          start: { placeId: 'p001' },
        }),
        'validation',
      );
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-01-01', '2027-01-01'],
          dayStart: '08:00',
          dayEnd: '20:00',
          start: { placeId: 'p001' },
        }),
        'validation',
      );
      // dayStart >= 24:00 or dayEnd <= dayStart
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-01-01'],
          dayStart: '24:00',
          dayEnd: '26:00',
          start: { placeId: 'p001' },
        }),
        'validation',
      );
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-01-01'],
          dayStart: '18:00',
          dayEnd: '18:00',
          start: { placeId: 'p001' },
        }),
        'validation',
      );
      // Unknown start placeId or NUL byte
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-01-01'],
          dayStart: '08:00',
          dayEnd: '20:00',
          start: { placeId: 'p999' },
        }),
        'validation',
      );
      expectProblem(
        await startRun(aliceToken, {
          dates: ['2027-01-01'],
          dayStart: '08:00',
          dayEnd: '20:00',
          start: { placeId: 'p001\u0000' },
        }),
        'validation',
      );
      // Valid lat/lon start point is accepted.
      const latLonRes = await startRun(aliceToken, {
        dates: ['2027-01-01'],
        dayStart: '08:00',
        dayEnd: '26:00',
        start: { lat: 10.7795, lon: 106.692 },
      });
      expect(latLonRes.status).toBe(201);
    });

    it('logs failed stage 1, keeps stage PROPOSING (unconfirmable), and returns 503 model-unavailable or 500 internal', async () => {
      agent.nextPropose = () =>
        Promise.reject(
          new AgentFailure(
            'propose',
            { toolCalls: 1, repairRounds: 0, elapsedMs: 500, inputTokens: 100, outputTokens: 20 },
            {
              toolCalls: [{ seq: 1, tool: 'get_profile', args: '{}', ok: true, durationMs: 10 }],
              prompts: ['stage 1 prompt'],
              repairRounds: 0,
              modelCalls: [],
              blocked: [],
            },
            true,
            new ModelError('http', 'HTTP 429', { status: 429, providerDetail: 'secret provider' }),
          ),
        );

      const res = await startRun();
      const problem = expectProblem(res, 'model-unavailable');
      expect(problem['detail']).not.toContain('secret provider');

      const [stored] = await harness.prisma.agentRun.findMany();
      expect(stored?.stage).toBe('PROPOSING');
      expect(stored?.toolCalls).toBe(1);
      expect(stored?.inputTokens).toBe(100);

      // Cannot confirm a PROPOSING run -> 409 run-already-confirmed.
      const confirmRes = await confirmRun(stored!.id);
      expectProblem(confirmRes, 'run-already-confirmed');

      // Non-retryable model error (e.g. 401 refused key) -> 500 internal.
      agent.nextPropose = () =>
        Promise.reject(
          new AgentFailure(
            'propose',
            { toolCalls: 0, repairRounds: 0, elapsedMs: 100, inputTokens: 0, outputTokens: 0 },
            { toolCalls: [], prompts: [], repairRounds: 0, blocked: [], modelCalls: [] },
            false,
            new ModelError('http', 'HTTP 401', { status: 401 }),
          ),
        );
      expectProblem(await startRun(), 'internal');
    });
  });

  describe('section 5: POST /v1/plan-runs/{runId}/confirm (Confirmation 1 -> Stage 2)', () => {
    it('builds a DRAFT plan honoring pins and removals, rejects double/concurrent confirms with 409, and isolates draft from other members', async () => {
      const runRes = await startRun();
      const runId = bodyOf(runRes)['runId'] as string;

      // Another group member cannot confirm Alice's run -> 404.
      expectProblem(await confirmRun(runId, bobToken), 'not-found');

      // Disjoint check: same place in pins and removals -> 400 validation pointer "".
      const overlapRes = await confirmRun(runId, aliceToken, {
        pins: ['p001'],
        removals: ['p001'],
      });
      const overlapBody = expectProblem(overlapRes, 'validation');
      expect((overlapBody['errors'] as { pointer: string }[]).map((e) => e.pointer)).toContain('');

      // Non-candidate place -> 400 validation.
      expectProblem(
        await confirmRun(runId, aliceToken, { pins: ['p999'], removals: [] }),
        'validation',
      );

      // Valid Confirm -> 201 DRAFT with pinned place present and removed place absent.
      const confirmRes = await confirmRun(runId, aliceToken, {
        pins: ['p001'],
        removals: ['p002'],
      });
      expect(confirmRes.status).toBe(201);
      const body = bodyOf(confirmRes);
      const plan = body['plan'] as Record<string, unknown>;
      expect(plan['status']).toBe('DRAFT');
      expect(plan['runId']).toBe(runId);
      expect(plan['createdBy']).toBe(ALICE);
      const stops = (plan['schedule'] as { stops: { placeId: string }[] }).stops;
      expect(stops.map((s) => s.placeId)).toContain('p001');
      expect(stops.map((s) => s.placeId)).not.toContain('p002');

      // Second Confirm -> 409 run-already-confirmed.
      expectProblem(await confirmRun(runId, aliceToken), 'run-already-confirmed');
      expect(await harness.prisma.plan.count()).toBe(1);
    });

    it('enforces atomic PROPOSED -> BUILDING so two concurrent Confirms build only once', async () => {
      const runRes = await startRun();
      const runId = bodyOf(runRes)['runId'] as string;

      let buildCalls = 0;
      const stub = new StubAgentService(catalog);
      agent.nextBuild = async (session, input) => {
        buildCalls += 1;
        await new Promise((r) => setTimeout(r, 40));
        return stub.build(session, input);
      };

      const [first, second] = await Promise.all([
        confirmRun(runId, aliceToken, { pins: ['p001'], removals: [] }),
        confirmRun(runId, aliceToken, { pins: ['p001'], removals: [] }),
      ]);

      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([201, 409]);
      expect(buildCalls).toBe(1);
      expect(await harness.prisma.plan.count()).toBe(1);
    });

    it('rolls stage back to PROPOSED with updated counts on stage-2 ModelError or WeatherError and allows retrying confirm', async () => {
      const runRes = await startRun();
      const runId = bodyOf(runRes)['runId'] as string;

      // First attempt fails with retryable WeatherError.
      agent.nextBuild = () =>
        Promise.reject(
          new AgentFailure(
            'build',
            { toolCalls: 2, repairRounds: 1, elapsedMs: 900, inputTokens: 250, outputTokens: 80 },
            {
              toolCalls: [
                {
                  seq: 1,
                  tool: 'get_menu',
                  args: '{"placeIds":["p001"]}',
                  ok: true,
                  durationMs: 5,
                },
                {
                  seq: 2,
                  tool: 'get_weather',
                  args: '{}',
                  ok: false,
                  error: 'down',
                  durationMs: 5,
                },
              ],
              prompts: ['stage 2 attempt 1'],
              repairRounds: 1,
              modelCalls: [],
              blocked: [],
            },
            true,
            new WeatherError('Open-Meteo HTTP 503', true),
          ),
        );

      expectProblem(await confirmRun(runId), 'weather-unavailable');
      expect(await harness.prisma.plan.count()).toBe(0);

      const afterFail = await harness.prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
      expect(afterFail.stage).toBe('PROPOSED');
      expect(afterFail.toolCalls).toBe(2);
      expect(afterFail.repairRounds).toBe(1);
      expect(afterFail.inputTokens).toBe(250);
      expect(afterFail.outputTokens).toBe(80);

      // Retry confirm succeeds and continues counts from stored values.
      const stub = new StubAgentService(catalog);
      let seenUsageToolCalls = -1;
      agent.nextBuild = async (session, input) => {
        seenUsageToolCalls = input.proposal.usage.toolCalls;
        const draft = await stub.build(session, input);
        return {
          ...draft,
          usage: {
            ...input.proposal.usage,
            toolCalls: input.proposal.usage.toolCalls + 1,
            elapsedMs: input.proposal.usage.elapsedMs + 200,
            inputTokens: input.proposal.usage.inputTokens + 50,
            outputTokens: input.proposal.usage.outputTokens + 20,
          },
          trace: {
            toolCalls: [{ seq: 3, tool: 'validate_plan', args: '{}', ok: true, durationMs: 4 }],
            prompts: ['stage 2 attempt 2'],
            repairRounds: 0,
            modelCalls: [],
            blocked: [],
          },
        };
      };

      const retryRes = await confirmRun(runId);
      expect(retryRes.status).toBe(201);
      expect(seenUsageToolCalls).toBe(2);

      const finalRun = await harness.prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
      expect(finalRun.stage).toBe('BUILT');
      expect(finalRun.toolCalls).toBe(3);
      expect(finalRun.inputTokens).toBe(300);
    });

    it('keeps a draft private even when agent hit a limit and returned a red warning', async () => {
      const runRes = await startRun();
      const runId = bodyOf(runRes)['runId'] as string;

      const stub = new StubAgentService(catalog);
      agent.nextBuild = async (session, input) => {
        const draft = await stub.build(session, input);
        return {
          ...draft,
          warning: { limit: 'tool-calls', message: 'Reached the 12 tool-call limit.' },
        };
      };

      const confirmRes = await confirmRun(runId);
      expect(confirmRes.status).toBe(201);
      const body = bodyOf(confirmRes);
      expect(body['warning']).toEqual({
        limit: 'tool-calls',
        message: 'Reached the 12 tool-call limit.',
      });
      const planId = (body['plan'] as Record<string, unknown>)['id'] as string;

      // Second member STILL gets 404 before Save, and group plan list excludes the private draft.
      expectProblem(
        await request(harness.app.getHttpServer())
          .get(`/v1/plans/${planId}`)
          .set('Authorization', bearer(bobToken)),
        'not-found',
      );
      const bobList = await request(harness.app.getHttpServer())
        .get(`/v1/groups/${GROUP}/plans`)
        .set('Authorization', bearer(bobToken));
      expect(bobList.status).toBe(200);
      expect(bodyOf(bobList)['plans']).toEqual([]);
    });
  });

  describe('section 6 & 7: PUT /v1/plans/{planId} and POST /v1/plans/{planId}/save', () => {
    it('rejects money fields and unknown member labels (m9) on PUT with exact JSON pointers', async () => {
      const { planId } = await createDraftPlan();

      // Money field rejected by strict schedule schema.
      expectProblem(
        await putPlan(planId, {
          stops: [
            {
              placeId: 'p001',
              date: '2027-01-01',
              start: '09:00',
              end: '11:00',
              costVnd: 120000,
              items: { m1: ['p001-m1'], m2: ['p001-m1'] },
            },
          ],
        }),
        'validation',
      );

      // Unknown member label m9 rejected with pointer /stops/0/items/m9.
      const m9Res = await putPlan(planId, {
        stops: [
          {
            placeId: 'p001',
            date: '2027-01-01',
            start: '09:00',
            end: '11:00',
            items: { m1: ['p001-m1'], m9: ['p001-m1'] },
          },
        ],
      });
      const m9Body = expectProblem(m9Res, 'validation');
      expect((m9Body['errors'] as { pointer: string }[]).map((e) => e.pointer)).toContain(
        '/stops/0/items/m9',
      );
    });

    it('rejects every one of the 6 validator rules on Save with 422 plan-validation-failed naming every rule', async () => {
      const { planId } = await createDraftPlan();
      await expectEverySaveRuleRefused(planId);
    });

    it('saves a valid hand-edited plan, makes it visible to other members, is idempotent on repeat Save, and rejects PUT after Save', async () => {
      const { planId } = await createDraftPlan();

      const validSchedule = {
        stops: [
          {
            placeId: 'p001',
            date: '2027-01-01',
            start: '09:00',
            end: '11:00',
            items: { m1: ['p001-m1'], m2: ['p001-m1'] },
          },
        ],
      };

      const editRes = await putPlan(planId, validSchedule);
      expect(editRes.status).toBe(200);
      const edited = bodyOf(editRes);
      expect(edited['cost']).toEqual({
        perMemberVnd: { m1: 60_000, m2: 60_000 },
        totalVnd: 120_000,
      });
      expect(edited['violations']).toEqual([]);

      // Before Save: Bob gets 404 on GET /v1/plans/{planId}, 404 on PUT, 404 on Save, and empty list.
      expectProblem(
        await request(harness.app.getHttpServer())
          .get(`/v1/plans/${planId}`)
          .set('Authorization', bearer(bobToken)),
        'not-found',
      );
      expectProblem(await putPlan(planId, validSchedule, bobToken), 'not-found');
      expectProblem(await savePlan(planId, bobToken), 'not-found');
      const bobListBefore = await request(harness.app.getHttpServer())
        .get(`/v1/groups/${GROUP}/plans`)
        .set('Authorization', bearer(bobToken));
      expect(bobListBefore.status).toBe(200);
      expect(bodyOf(bobListBefore)['plans']).toEqual([]);

      // Creator sees own DRAFT in GET /v1/groups/{groupId}/plans and GET /v1/plans/{planId}.
      const aliceListBefore = await request(harness.app.getHttpServer())
        .get(`/v1/groups/${GROUP}/plans`)
        .set('Authorization', bearer(aliceToken));
      expect(aliceListBefore.status).toBe(200);
      expect((bodyOf(aliceListBefore)['plans'] as { id: string }[]).map((p) => p.id)).toEqual([
        planId,
      ]);

      // Save -> 200 SAVED.
      const save1 = await savePlan(planId);
      expect(save1.status).toBe(200);
      expect(bodyOf(save1)['status']).toBe('SAVED');
      expect(bodyOf(save1)['highestMemberSpendVnd']).toBe(60_000);

      // Idempotent second Save -> 200 same plan, still only 1 plan in DB.
      const save2 = await savePlan(planId);
      expect(save2.status).toBe(200);
      expect(bodyOf(save2)['id']).toBe(planId);
      expect(await harness.prisma.plan.count()).toBe(1);

      // PUT on a SAVED plan without If-Match -> 428 (§6, D17 replaced 409 plan-already-saved).
      expectProblem(await putPlan(planId, validSchedule), 'precondition-required');

      // After Save: Bob now sees the SAVED plan in both GET endpoints.
      const bobGetAfter = await request(harness.app.getHttpServer())
        .get(`/v1/plans/${planId}`)
        .set('Authorization', bearer(bobToken));
      expect(bobGetAfter.status).toBe(200);
      expect(bodyOf(bobGetAfter)['status']).toBe('SAVED');

      const bobListAfter = await request(harness.app.getHttpServer())
        .get(`/v1/groups/${GROUP}/plans`)
        .set('Authorization', bearer(bobToken));
      expect(bobListAfter.status).toBe(200);
      expect((bodyOf(bobListAfter)['plans'] as { id: string }[]).map((p) => p.id)).toEqual([
        planId,
      ]);
    });

    it('enforces the human gate against outsiders (404) and missing/invalid sessions (401) on real runs and plans', async () => {
      const server = harness.app.getHttpServer();
      const runRes = await startRun();
      expect(runRes.status).toBe(201);
      const runId = bodyOf(runRes)['runId'] as string;

      // Outsider (Carol, not a member of GROUP) cannot confirm Alice's run -> 404.
      expectProblem(await confirmRun(runId, carolToken), 'not-found');
      expect(await harness.prisma.plan.count()).toBe(0);

      // Alice confirms -> DRAFT plan exists.
      const confirmRes = await confirmRun(runId, aliceToken);
      expect(confirmRes.status).toBe(201);
      const planId = (bodyOf(confirmRes)['plan'] as Record<string, unknown>)['id'] as string;

      const validSchedule = {
        stops: [
          {
            placeId: 'p001',
            date: '2027-01-01',
            start: '09:00',
            end: '11:00',
            items: { m1: ['p001-m1'], m2: ['p001-m1'] },
          },
        ],
      };

      // Missing, expired, and wrong-key tokens on Save of a real DRAFT -> 401 (never saves).
      const expiredToken = await harness.auth.signToken({
        sub: ALICE,
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      const wrongKeyToken = await harness.auth.signWithWrongKey(ALICE);
      expectProblem(await request(server).post(`/v1/plans/${planId}/save`), 'unauthenticated');
      expectProblem(
        await request(server)
          .post(`/v1/plans/${planId}/save`)
          .set('Authorization', bearer(expiredToken)),
        'unauthenticated',
      );
      expectProblem(
        await request(server)
          .post(`/v1/plans/${planId}/save`)
          .set('Authorization', bearer(wrongKeyToken)),
        'unauthenticated',
      );

      // Outsider (Carol) gets 404 on GET/PUT/Save of DRAFT and on group plan list.
      expectProblem(
        await request(server).get(`/v1/plans/${planId}`).set('Authorization', bearer(carolToken)),
        'not-found',
      );
      expectProblem(await putPlan(planId, validSchedule, carolToken), 'not-found');
      expectProblem(await savePlan(planId, carolToken), 'not-found');
      expectProblem(
        await request(server)
          .get(`/v1/groups/${GROUP}/plans`)
          .set('Authorization', bearer(carolToken)),
        'not-found',
      );

      // Plan is still DRAFT after all rejected calls.
      expect((await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } })).status).toBe(
        'DRAFT',
      );

      // Even after Alice hand-edits and Saves, outsider Carol STILL gets 404 on GET/Save/list.
      expect((await putPlan(planId, validSchedule, aliceToken)).status).toBe(200);
      expect((await savePlan(planId, aliceToken)).status).toBe(200);
      expectProblem(
        await request(server).get(`/v1/plans/${planId}`).set('Authorization', bearer(carolToken)),
        'not-found',
      );
      expectProblem(await savePlan(planId, carolToken), 'not-found');
      expectProblem(
        await request(server)
          .get(`/v1/groups/${GROUP}/plans`)
          .set('Authorization', bearer(carolToken)),
        'not-found',
      );
    });

    // Red-team A08: an empty schedule passes every per-stop rule, so Save refuses it on its own.
    it('refuses Save of a schedule with no stop (A08), while a draft may be empty', async () => {
      const { planId } = await createDraftPlan();

      const emptied = await putPlan(planId, { stops: [] });
      expect(emptied.status).toBe(200);
      expect(bodyOf(emptied)['violations']).toEqual([]);

      const refused = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect(refused['errors']).toEqual([
        { rule: 'no-stops', pointer: '/stops', detail: ANY_STRING },
      ]);
      const stored = await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });
      expect(stored.status).toBe('DRAFT');
      expect(stored.schedule).toEqual({ stops: [] });
    });

    it('returns 503 weather-unavailable and stores nothing when weather fails during PUT or Save', async () => {
      const { planId } = await createDraftPlan();
      const before = await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });

      weather.nextError = new WeatherError('Open-Meteo timeout', true);
      expectProblem(
        await putPlan(planId, {
          stops: [
            {
              placeId: 'p001',
              date: '2027-01-01',
              start: '09:00',
              end: '11:00',
              items: { m1: ['p001-m1'], m2: ['p001-m1'] },
            },
          ],
        }),
        'weather-unavailable',
      );
      const afterPutFail = await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });
      expect(afterPutFail.schedule).toEqual(before.schedule);

      weather.nextError = new WeatherError('Open-Meteo HTTP 400', false);
      expectProblem(await savePlan(planId), 'internal');
      const afterSaveFail = await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });
      expect(afterSaveFail.status).toBe('DRAFT');
    });
  });

  // D17: group members edit a SAVED plan together. If-Match carries the version they read; a stale
  // one answers 412 and is not written, and every edit of a SAVED plan passes Save's checks first.
  describe('section 6: editing a saved plan together (D17)', () => {
    // The group: BOB m1 (cap 200 000), ALICE m2 (cap 300 000), total 500 000. CAROL is not a member.
    function stopAt(
      start: string,
      end: string,
      items: Record<string, string[]> = { m1: ['p001-m1'], m2: ['p001-m1'] },
    ): { stops: unknown[] } {
      return { stops: [{ placeId: 'p001', date: '2027-01-01', start, end, items }] };
    }

    function getPlan(planId: string, token = aliceToken): request.Test {
      return request(harness.app.getHttpServer())
        .get(`/v1/plans/${planId}`)
        .set('Authorization', bearer(token));
    }

    function putVersioned(
      planId: string,
      body: unknown,
      token: string | null,
      ifMatch?: string,
    ): request.Test {
      const req = request(harness.app.getHttpServer())
        .put(`/v1/plans/${planId}`)
        .set('Content-Type', 'application/json');
      if (token) req.set('Authorization', bearer(token));
      if (ifMatch !== undefined) req.set('If-Match', ifMatch);
      return req.send(typeof body === 'string' ? body : JSON.stringify(body));
    }

    async function openAgentSession(): Promise<string> {
      const res = await request(harness.app.getHttpServer())
        .post(`/v1/groups/${GROUP}/plan-sessions`)
        .set('Authorization', bearer(aliceToken))
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ mode: 'agent' }));
      expect(res.status).toBe(201);
      return bodyOf(res)['id'] as string;
    }

    /** ALICE's plan, saved: version 1 at confirm, 2 after her edit, 3 after Save. */
    async function createSavedPlan(sessionId?: string): Promise<string> {
      const runRes = await startRun(aliceToken, {
        dates: ['2027-01-01'],
        dayStart: '08:00',
        dayEnd: '21:00',
        start: { placeId: 'p001' },
        ...(sessionId ? { sessionId } : {}),
      });
      expect(runRes.status).toBe(201);
      const confirmRes = await confirmRun(bodyOf(runRes)['runId'] as string);
      expect(confirmRes.status).toBe(201);
      const planId = (bodyOf(confirmRes)['plan'] as { id: string }).id;
      expect((await putPlan(planId, stopAt('09:00', '11:00'))).status).toBe(200);
      const saved = await savePlan(planId);
      expect(saved.status).toBe(200);
      expect(bodyOf(saved)['version']).toBe(3);
      expect(saved.headers['etag']).toBe('"3"');
      return planId;
    }

    async function stored(planId: string) {
      return harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } });
    }

    it('lets two members edit version 3: the first PUT is written as version 4, the second answers 412 and is not written', async () => {
      const planId = await createSavedPlan();
      await harness.prisma.user.update({ where: { id: BOB }, data: { displayName: 'Bình' } });

      for (const token of [aliceToken, bobToken]) {
        const read = await getPlan(planId, token);
        expect(read.status).toBe(200);
        expect(bodyOf(read)['version']).toBe(3);
        expect(read.headers['etag']).toBe('"3"');
      }

      const bobSchedule = stopAt('09:30', '11:30');
      const aliceSchedule = stopAt('10:00', '12:00');

      const first = await putVersioned(planId, bobSchedule, bobToken, '"3"');
      expect(first.status).toBe(200);
      expect(first.headers['etag']).toBe('"4"');
      expect(bodyOf(first)).toMatchObject({
        status: 'SAVED',
        version: 4,
        updatedBy: BOB,
        updatedByLabel: 'Bình',
        updatedAt: ANY_STRING,
        schedule: bobSchedule,
        violations: [],
      });

      const second = expectProblem(
        await putVersioned(planId, aliceSchedule, aliceToken, '"3"'),
        'version-mismatch',
      );
      expect(second).toMatchObject({
        currentVersion: 4,
        updatedByLabel: 'Bình',
        updatedAt: ANY_STRING,
      });
      expect(second['detail']).not.toContain('Bình');

      // ALICE's change is not written: the stored plan is BOB's version 4.
      const afterConflict = await stored(planId);
      expect(afterConflict).toMatchObject({ status: 'SAVED', version: 4, updatedBy: BOB });
      expect(afterConflict.schedule).toEqual(bobSchedule);

      // Reload and re-apply: ALICE reads version 4, then her change is written as version 5.
      const reread = await getPlan(planId);
      expect(bodyOf(reread)).toMatchObject({
        version: 4,
        updatedByLabel: 'Bình',
        schedule: bobSchedule,
      });
      const reapplied = await putVersioned(planId, aliceSchedule, aliceToken, '"4"');
      expect(reapplied.status).toBe(200);
      expect(bodyOf(reapplied)).toMatchObject({
        version: 5,
        updatedBy: ALICE,
        updatedByLabel: 'Bạn',
        schedule: aliceSchedule,
      });
      // ALICE has no display name: another member sees "Thành viên", never an email.
      expect(bodyOf(await getPlan(planId, bobToken))['updatedByLabel']).toBe('Thành viên');
    });

    it('writes only one of two concurrent PUTs on the same version', async () => {
      const planId = await createSavedPlan();
      const [a, b] = await Promise.all([
        putVersioned(planId, stopAt('09:30', '11:30'), bobToken, '"3"'),
        putVersioned(planId, stopAt('10:00', '12:00'), aliceToken, '"3"'),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 412]);
      const winner = a.status === 200 ? a : b;
      expect(await stored(planId)).toMatchObject({
        version: 4,
        schedule: bodyOf(winner)['schedule'],
      });
    });

    it('answers 401 → 404 → 428/412 → invalid-json → validation on a saved plan and writes nothing', async () => {
      const planId = await createSavedPlan();
      const before = await stored(planId);

      expectProblem(await putVersioned(planId, '{not json', null, '"3"'), 'unauthenticated');
      // CAROL is not a member; a missing plan looks the same.
      expectProblem(await putVersioned(planId, '{not json', carolToken), 'not-found');
      expectProblem(await putVersioned(MISSING_UUID, '{not json', bobToken), 'not-found');
      // A member with no version, or with "*": 428 before the body is read.
      expectProblem(await putVersioned(planId, '{not json', bobToken), 'precondition-required');
      expectProblem(
        await putVersioned(planId, '{not json', bobToken, '*'),
        'precondition-required',
      );
      // Anything but the current version as a strong tag: 412 before the body is read.
      for (const stale of ['"2"', 'W/"3"', '3', '"3", "4"']) {
        const problem = expectProblem(
          await putVersioned(planId, '{not json', bobToken, stale),
          'version-mismatch',
        );
        expect(problem['currentVersion']).toBe(3);
      }
      // The current version: now the body is read.
      expectProblem(await putVersioned(planId, '{not json', bobToken, '"3"'), 'invalid-json');
      const money = stopAt('09:30', '11:30');
      expectProblem(
        await putVersioned(planId, { ...money, totalVnd: 0 }, bobToken, '"3"'),
        'validation',
      );

      expect(await stored(planId)).toMatchObject({
        version: 3,
        updatedBy: ALICE,
        schedule: before.schedule,
      });
    });

    it("runs Save's checks on every edit of a saved plan: a violation answers 422, nothing is written, and the closed session never changes", async () => {
      const sessionId = await openAgentSession();
      const planId = await createSavedPlan(sessionId);
      const session = await harness.prisma.planSession.findUniqueOrThrow({
        where: { id: sessionId },
      });
      expect(session.savedAt).not.toBeNull();

      const unknownPlace = expectProblem(
        await putVersioned(
          planId,
          {
            stops: [
              { placeId: 'p999', date: '2027-01-01', start: '09:00', end: '11:00', items: {} },
            ],
          },
          bobToken,
          '"3"',
        ),
        'plan-validation-failed',
      );
      expect((unknownPlace['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
        'unknown-place',
      );

      // ALICE (m2) has no item at p001.
      const noItem = expectProblem(
        await putVersioned(planId, stopAt('09:00', '11:00', { m1: ['p001-m1'] }), bobToken, '"3"'),
        'plan-validation-failed',
      );
      expect(noItem['errors'] as { rule: string; member?: string }[]).toContainEqual(
        expect.objectContaining({ rule: 'no-item', member: 'm2' }),
      );

      // A08 on an edit too: a saved plan can never be emptied.
      const empty = expectProblem(
        await putVersioned(planId, { stops: [] }, bobToken, '"3"'),
        'plan-validation-failed',
      );
      expect(empty['errors']).toEqual([
        { rule: 'no-stops', pointer: '/stops', detail: ANY_STRING },
      ]);

      const afterRefused = await stored(planId);
      expect(afterRefused).toMatchObject({ status: 'SAVED', version: 3, updatedBy: ALICE });
      expect(afterRefused.schedule).toEqual(stopAt('09:00', '11:00'));

      // A valid edit is written, and the session still holds what it held at Save.
      expect((await putVersioned(planId, stopAt('09:30', '11:30'), bobToken, '"3"')).status).toBe(
        200,
      );
      expect(
        await harness.prisma.planSession.findUniqueOrThrow({ where: { id: sessionId } }),
      ).toEqual(session);
    });

    it("checks an edit against the group's current caps, and clears needsReview once it passes", async () => {
      const planId = await createSavedPlan();
      const setBobCap = (capVnd: number) =>
        request(harness.app.getHttpServer())
          .put(`/v1/groups/${GROUP}/members/${BOB}/spending-cap`)
          .set('Authorization', bearer(bobToken))
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ capVnd }));

      // BOB's cap falls below the 60 000 VND each member spends: the plan is flagged, not rewritten.
      expect((await setBobCap(50_000)).status).toBe(200);
      const flagged = bodyOf(await getPlan(planId, bobToken));
      expect(flagged).toMatchObject({ needsReview: true, version: 3 });

      // An edit that still spends 60 000 VND each is above the lowest cap: refused, still flagged.
      const overCap = expectProblem(
        await putVersioned(planId, stopAt('09:30', '11:30'), bobToken, '"3"'),
        'plan-validation-failed',
      );
      expect((overCap['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
        'over-member-cap',
      );
      expect(await stored(planId)).toMatchObject({ needsReview: true, version: 3 });

      // Raising the cap never clears the flag by itself (spending-cap.md §5); a passing edit does.
      expect((await setBobCap(200_000)).status).toBe(200);
      expect(await stored(planId)).toMatchObject({ needsReview: true, version: 3 });
      const passed = await putVersioned(planId, stopAt('09:30', '11:30'), bobToken, '"3"');
      expect(passed.status).toBe(200);
      expect(bodyOf(passed)).toMatchObject({ needsReview: false, version: 4, status: 'SAVED' });
    });

    it('keeps the DRAFT rules: creator only, If-Match optional but checked, every write a new version', async () => {
      const { planId } = await createDraftPlan();
      const created = await getPlan(planId);
      expect(bodyOf(created)).toMatchObject({
        version: 1,
        updatedBy: ALICE,
        updatedByLabel: 'Bạn',
      });
      expect(created.headers['etag']).toBe('"1"');

      // Another member's draft is 404 even with the right version (§2).
      expectProblem(
        await putVersioned(planId, stopAt('09:00', '11:00'), bobToken, '"1"'),
        'not-found',
      );

      // No If-Match on a draft: still allowed, as before versions.
      const noHeader = await putVersioned(planId, stopAt('09:00', '11:00'), aliceToken);
      expect(noHeader.status).toBe(200);
      expect(bodyOf(noHeader)['version']).toBe(2);

      // A stale If-Match on a draft is checked all the same.
      const stale = expectProblem(
        await putVersioned(planId, stopAt('09:30', '11:30'), aliceToken, '"1"'),
        'version-mismatch',
      );
      expect(stale['currentVersion']).toBe(2);

      // A draft may still be previewed with violations.
      const preview = await putVersioned(
        planId,
        {
          stops: [{ placeId: 'p999', date: '2027-01-01', start: '09:00', end: '11:00', items: {} }],
        },
        aliceToken,
        '"2"',
      );
      expect(preview.status).toBe(200);
      expect(bodyOf(preview)['version']).toBe(3);
      expect((bodyOf(preview)['violations'] as unknown[]).length).toBeGreaterThan(0);

      expect((await putPlan(planId, stopAt('09:00', '11:00'))).status).toBe(200);
      const saved = await savePlan(planId);
      expect(bodyOf(saved)['version']).toBe(5);
      // A Save that changes nothing keeps the version.
      const again = await savePlan(planId);
      expect(bodyOf(again)['version']).toBe(5);
      expect(again.headers['etag']).toBe('"5"');
    });
  });

  // Red-team A07: the labels, items and caps of a plan follow the group's current members.
  describe("section 2: a plan's memberMap follows the group's current members (A07)", () => {
    function getPlan(planId: string, token = aliceToken): request.Test {
      return request(harness.app.getHttpServer())
        .get(`/v1/plans/${planId}`)
        .set('Authorization', bearer(token));
    }

    function stopAtP001(items: Record<string, string[]>): { stops: unknown[] } {
      return {
        stops: [{ placeId: 'p001', date: '2027-01-01', start: '09:00', end: '11:00', items }],
      };
    }

    function rulesFor(body: Record<string, unknown>, member: string): string[] {
      return (body['errors'] as { rule: string; member?: string }[])
        .filter((e) => e.member === member)
        .map((e) => e.rule);
    }

    it('adds a member who joined after the run as m3, prices them, and refuses Save until they are covered', async () => {
      const { planId } = await createDraftPlan();
      // Run's memberMap: BOB (1f…) m1, ALICE (7d…) m2.
      expect((await putPlan(planId, stopAtP001({ m1: ['p001-m1'], m2: ['p001-m1'] }))).status).toBe(
        200,
      );

      // The red-team input: CAROL joins after the run; the group's total fits two tickets, not three.
      await harness.prisma.groupMember.create({
        data: { groupId: GROUP, userId: CAROL, capVnd: null },
      });
      await harness.prisma.group.update({ where: { id: GROUP }, data: { totalVnd: 150_000n } });

      const read = await getPlan(planId);
      expect(read.status).toBe(200);
      expect(bodyOf(read)['memberMap']).toEqual([
        { label: 'm1', userId: BOB },
        { label: 'm2', userId: ALICE },
        { label: 'm3', userId: CAROL },
      ]);

      // CAROL has no ticket at p001: Save is refused and the draft stays a draft.
      const refused = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect(rulesFor(refused, 'm3')).toEqual(
        expect.arrayContaining(['missing-ticket', 'no-item']),
      );
      expect((await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } })).status).toBe(
        'DRAFT',
      );

      // With CAROL's ticket the plan costs 180 000 VND, over the group's 150 000.
      const priced = await putPlan(
        planId,
        stopAtP001({ m1: ['p001-m1'], m2: ['p001-m1'], m3: ['p001-m1'] }),
      );
      expect(priced.status).toBe(200);
      expect(bodyOf(priced)['cost']).toEqual({
        perMemberVnd: { m1: 60_000, m2: 60_000, m3: 60_000 },
        totalVnd: 180_000,
      });
      expect((bodyOf(priced)['violations'] as { rule: string }[]).map((v) => v.rule)).toContain(
        'over-group-total',
      );
      const overTotal = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect((overTotal['errors'] as { rule: string }[]).map((e) => e.rule)).toContain(
        'over-group-total',
      );

      // Once the total fits three, Save passes and stores the three-member map.
      await harness.prisma.group.update({ where: { id: GROUP }, data: { totalVnd: 500_000n } });
      const saved = await savePlan(planId);
      expect(saved.status).toBe(200);
      expect(bodyOf(saved)['cost']).toEqual({
        perMemberVnd: { m1: 60_000, m2: 60_000, m3: 60_000 },
        totalVnd: 180_000,
      });
      expect(bodyOf(saved)['memberMap']).toHaveLength(3);

      // CAROL now sees the saved plan with her items.
      const carolRead = await getPlan(planId, carolToken);
      expect(carolRead.status).toBe(200);
      expect(bodyOf(carolRead)['memberMap']).toContainEqual({ label: 'm3', userId: CAROL });
    });

    it('drops a member who left, refuses their items, and never gives a label that holds items to a newcomer', async () => {
      const { planId } = await createDraftPlan();
      expect((await putPlan(planId, stopAtP001({ m1: ['p001-m1'], m2: ['p001-m1'] }))).status).toBe(
        200,
      );

      // BOB (m1) leaves, then CAROL joins: m1 still holds items, so CAROL is m3, not m1.
      await harness.prisma.groupMember.delete({
        where: { groupId_userId: { groupId: GROUP, userId: BOB } },
      });
      await harness.prisma.groupMember.create({
        data: { groupId: GROUP, userId: CAROL, capVnd: null },
      });

      const read = await getPlan(planId);
      expect(read.status).toBe(200);
      expect(bodyOf(read)['memberMap']).toEqual([
        { label: 'm2', userId: ALICE },
        { label: 'm3', userId: CAROL },
      ]);

      // Items under m1 are refused: Save with schema, PUT with 400 validation at m1's pointer.
      const refused = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect((refused['errors'] as { rule: string }[]).map((e) => e.rule)).toContain('schema');
      const putRefused = expectProblem(
        await putPlan(planId, stopAtP001({ m1: ['p001-m1'], m2: ['p001-m1'], m3: ['p001-m1'] })),
        'validation',
      );
      expect((putRefused['errors'] as { pointer: string }[]).map((e) => e.pointer)).toContain(
        '/stops/0/items/m1',
      );

      // Without m1's items the plan saves for the two members in the group now.
      const edited = await putPlan(planId, stopAtP001({ m2: ['p001-m1'], m3: ['p001-m1'] }));
      expect(edited.status).toBe(200);
      const saved = await savePlan(planId);
      expect(saved.status).toBe(200);
      expect(bodyOf(saved)['memberMap']).toEqual([
        { label: 'm2', userId: ALICE },
        { label: 'm3', userId: CAROL },
      ]);
      expect(bodyOf(saved)['cost']).toEqual({
        perMemberVnd: { m2: 60_000, m3: 60_000 },
        totalVnd: 120_000,
      });
    });
  });

  describe('section 9: POST /v1/groups/{groupId}/plans (manual mode)', () => {
    const TRIP = {
      dates: ['2027-01-01'],
      dayStart: '08:00',
      dayEnd: '21:00',
      start: { placeId: 'p001' },
    };

    async function openSession(mode: string, token = aliceToken): Promise<string> {
      const res = await request(harness.app.getHttpServer())
        .post(`/v1/groups/${GROUP}/plan-sessions`)
        .set('Authorization', bearer(token))
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ mode }));
      expect(res.status).toBe(201);
      return bodyOf(res)['id'] as string;
    }

    function createManual(body: unknown, token: string | null = aliceToken, groupId = GROUP) {
      const req = request(harness.app.getHttpServer())
        .post(`/v1/groups/${groupId}/plans`)
        .set('Content-Type', 'application/json');
      if (token) req.set('Authorization', bearer(token));
      return req.send(typeof body === 'string' ? body : JSON.stringify(body));
    }

    async function createManualPlan(): Promise<{ planId: string; sessionId: string }> {
      const sessionId = await openSession('manual');
      const res = await createManual({ ...TRIP, sessionId });
      expect(res.status).toBe(201);
      return { planId: bodyOf(res)['id'] as string, sessionId };
    }

    it('answers 401 → 404 → invalid-json → validation, and needs an open manual session of the caller', async () => {
      const sessionId = await openSession('manual');
      expectProblem(await createManual({ ...TRIP, sessionId }, null), 'unauthenticated');
      // CAROL is not a member: 404 before the body is read.
      expectProblem(await createManual('{not json', carolToken), 'not-found');
      expectProblem(
        await createManual({ ...TRIP, sessionId }, aliceToken, MISSING_UUID),
        'not-found',
      );
      expectProblem(await createManual('{not json'), 'invalid-json');
      expectProblem(await createManual({ ...TRIP, dates: [], sessionId }), 'validation');

      const agentSession = await openSession('agent');
      const bobsSession = await openSession('manual', bobToken);
      for (const bad of [undefined, MISSING_UUID, agentSession, bobsSession]) {
        const body = expectProblem(await createManual({ ...TRIP, sessionId: bad }), 'validation');
        expect((body['errors'] as { pointer: string }[]).map((e) => e.pointer)).toEqual([
          '/sessionId',
        ]);
      }
      expect(await harness.prisma.plan.count()).toBe(0);
    });

    it('creates an empty DRAFT with no run, the group members as labels, and the trip; private until Save', async () => {
      const sessionId = await openSession('manual');
      const res = await createManual({ ...TRIP, sessionId });
      expect(res.status).toBe(201);
      const plan = bodyOf(res);
      expect(plan).toMatchObject({
        groupId: GROUP,
        runId: null,
        createdBy: ALICE,
        status: 'DRAFT',
        needsReview: false,
        highestMemberSpendVnd: 0,
        memberMap: [
          { label: 'm1', userId: BOB },
          { label: 'm2', userId: ALICE },
        ],
        schedule: { stops: [] },
        cost: { perMemberVnd: {}, totalVnd: 0 },
        violations: [],
        warning: null,
      });

      const stored = await harness.prisma.plan.findUniqueOrThrow({
        where: { id: plan['id'] as string },
      });
      expect(stored).toMatchObject({ runId: null, sessionId, request: TRIP });
      expect(await harness.prisma.agentRun.count()).toBe(0);

      // §2: nothing reaches BOB before Save.
      expectProblem(
        await request(harness.app.getHttpServer())
          .get(`/v1/plans/${plan['id'] as string}`)
          .set('Authorization', bearer(bobToken)),
        'not-found',
      );
    });

    it('refuses Save on every validator rule the agent path is refused on, with the same fixtures', async () => {
      const { planId } = await createManualPlan();
      await expectEverySaveRuleRefused(planId);
    });

    it('refuses Save of a manual plan left empty (A08)', async () => {
      const { planId } = await createManualPlan();
      const refused = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect(refused['errors']).toEqual([
        { rule: 'no-stops', pointer: '/stops', detail: ANY_STRING },
      ]);
      expect((await harness.prisma.plan.findUniqueOrThrow({ where: { id: planId } })).status).toBe(
        'DRAFT',
      );
    });

    it("checks travel time from the manual trip's start, then saves and closes the manual session", async () => {
      const { planId, sessionId } = await createManualPlan();
      // From p001 at 08:00 to p023 needs about 70 minutes: 08:05 is too soon.
      const checked = await putPlan(planId, {
        stops: [
          {
            placeId: 'p023',
            date: '2027-01-01',
            start: '08:05',
            end: '10:00',
            items: { m1: ['p023-m1'], m2: ['p023-m1'] },
          },
        ],
      });
      const refused = expectProblem(await savePlan(planId), 'plan-validation-failed');
      expect((refused['errors'] as { rule: string }[]).map((e) => e.rule)).toContain('travel-time');
      // The "Check" (PUT) and the refused Save are both checks that refused (plan-sessions.md §3).
      const checkedCount = (bodyOf(checked)['violations'] as unknown[]).length;
      expect(checkedCount).toBeGreaterThan(0);

      const valid = {
        stops: [
          {
            placeId: 'p001',
            date: '2027-01-01',
            start: '09:00',
            end: '11:00',
            items: { m1: ['p001-m1'], m2: ['p001-m1'] },
          },
        ],
      };
      const edited = await putPlan(planId, valid);
      expect(edited.status).toBe(200);
      expect(bodyOf(edited)['violations']).toEqual([]);
      const saved = await savePlan(planId);
      expect(saved.status).toBe(200);
      expect(bodyOf(saved)['status']).toBe('SAVED');

      const session = await harness.prisma.planSession.findUniqueOrThrow({
        where: { id: sessionId },
      });
      expect(session.savedAt).not.toBeNull();
      expect(session.editsBeforeSave).toBe(0);
      expect(session.violationsBlocked).toBe(
        checkedCount + (refused['errors'] as unknown[]).length,
      );
    });
  });
});
