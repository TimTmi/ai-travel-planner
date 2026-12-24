import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { traceIdOfRun } from '../../src/observability/run-trace';
import { fixtureCatalog } from '../helpers/fixture';
import { installTestTelemetry, type TestTelemetry } from '../helpers/telemetry';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/reports.md. Section numbers below refer to that file.
// Runs and plans are seeded directly: what is tested here is reporting on them and reading them
// back, not how they were built (plan-runs.contract.test.ts covers that).

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  'invalid-json': { status: 400, title: 'Malformed JSON' },
  validation: { status: 400, title: 'Invalid request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  'not-found': { status: 404, title: 'Not found' },
  'plan-not-saved': { status: 409, title: 'Plan not saved yet' },
  'version-mismatch': { status: 412, title: 'Plan changed since read' },
  'precondition-required': { status: 428, title: 'Version required' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

// UUID order: BOB < ALICE < CAROL < ADMIN
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const CAROL = 'a3c5e7f9-1b2d-4f6a-8c0e-2d4f6a8b0c1e';
const ADMIN = 'c9e1a3b5-7d2f-4c6a-9e8b-0f1d3c5e7a9b';
const BOB_NAME = 'Bình Trần';

const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const OTHER_GROUP = '5e7a9c1b-3d5f-4b7d-8f0a-2c4e6a8b0d1f';

const RUN = 'a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const DRAFT_RUN = 'b2c3d4e5-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
const PROPOSED_RUN = 'c3d4e5f6-7a8b-4c9d-8e1f-2a3b4c5d6e7f';
const OTHER_RUN = 'd4e5f6a7-8b9c-4d0e-9f2a-3b4c5d6e7f80';

const PLAN = 'c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40';
const DRAFT_PLAN = 'e5f6a7b8-9c0d-4e1f-8a3b-4c5d6e7f8091';
const MANUAL_PLAN = 'f6a7b8c9-0d1e-4f2a-9b4c-5d6e7f8091a2';
const OTHER_PLAN = '0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d';
const MISSING_UUID = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';

const PROMPT_TEXT = 'PROMPT-SENT-TO-THE-MODEL-7f3a';
const NOTE_TEXT = 'Quán đóng cửa sửa chữa, ghi chú riêng 9c2e';

const ANY_STRING: unknown = expect.any(String);
const ANY_UUID: unknown = expect.stringMatching(
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
);

function stop(placeId: string, start: string, end: string, date = '2027-01-01') {
  return { placeId, date, start, end, items: { m1: [`${placeId}-m1`], m2: [`${placeId}-m1`] } };
}

const SAVED_SCHEDULE = { stops: [stop('p001', '09:00', '11:00'), stop('p002', '12:00', '13:00')] };
const MEMBER_MAP = [
  { label: 'm1', userId: BOB },
  { label: 'm2', userId: ALICE },
];
const VIOLATIONS_BLOCKED = [
  {
    stage: 'build',
    problems: [
      { rule: 'closed', pointer: '/stops/0', stopIndex: 0, detail: 'p002 is closed on Mon' },
    ],
  },
];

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

function pointersOf(body: Record<string, unknown>): string[] {
  return (body['errors'] as { pointer: string }[]).map((e) => e.pointer);
}

describe('Stop reports & run log API (docs/contract/reports.md)', () => {
  const catalog = fixtureCatalog();
  const placeName = (id: string) => catalog.get(id)?.name ?? null;

  let telemetry: TestTelemetry;
  let harness: TestAppHarness;
  let aliceToken: string;
  let bobToken: string;
  let carolToken: string;
  let adminToken: string;

  beforeAll(async () => {
    telemetry = installTestTelemetry();
    harness = await createTestApp({ catalog });
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
    carolToken = await harness.auth.signToken({ sub: CAROL });
    adminToken = await harness.auth.signToken({ sub: ADMIN });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await seed();
    telemetry.reset();
  });

  afterAll(async () => {
    await harness?.close();
    await telemetry?.uninstall();
  });

  /**
   * GROUP: ALICE and BOB. OTHER_GROUP: CAROL. ADMIN is in no group.
   * PLAN: SAVED at version 3, built by RUN (3 tool calls, 1 repair round, 1 answer blocked).
   * DRAFT_PLAN: ALICE's DRAFT, built by DRAFT_RUN. PROPOSED_RUN: ALICE's, no plan yet.
   * MANUAL_PLAN: SAVED at version 2, no run. OTHER_PLAN: CAROL's SAVED plan, built by OTHER_RUN.
   */
  async function seed(): Promise<void> {
    const p = harness.prisma;
    await p.user.createMany({
      data: [
        { id: ALICE, interests: ['history'] },
        { id: BOB, interests: ['food'], displayName: `  ${BOB_NAME}  ` },
        { id: CAROL, interests: ['nature'] },
        { id: ADMIN, interests: [], role: 'ADMIN', displayName: 'Admin' },
      ],
    });
    await p.group.createMany({
      data: [
        { id: GROUP, totalVnd: 500_000n, createdBy: ALICE },
        { id: OTHER_GROUP, totalVnd: 500_000n, createdBy: CAROL },
      ],
    });
    await p.groupMember.createMany({
      data: [
        { groupId: GROUP, userId: ALICE, capVnd: 300_000n },
        { groupId: GROUP, userId: BOB, capVnd: 200_000n },
        { groupId: OTHER_GROUP, userId: CAROL, capVnd: null },
      ],
    });
    const runRequest = { dates: ['2027-01-01'], dayStart: '08:00', dayEnd: '21:00' };
    await p.agentRun.createMany({
      data: [
        {
          id: RUN,
          groupId: GROUP,
          createdBy: ALICE,
          stage: 'BUILT',
          request: runRequest,
          memberMap: MEMBER_MAP,
          toolCalls: 3,
          repairRounds: 1,
          durationMs: 41_250,
          inputTokens: 18_342,
          outputTokens: 2_210,
          violationsBlocked: VIOLATIONS_BLOCKED,
        },
        {
          id: DRAFT_RUN,
          groupId: GROUP,
          createdBy: ALICE,
          stage: 'BUILT',
          request: runRequest,
          memberMap: MEMBER_MAP,
        },
        {
          id: PROPOSED_RUN,
          groupId: GROUP,
          createdBy: ALICE,
          stage: 'PROPOSED',
          request: runRequest,
          memberMap: MEMBER_MAP,
        },
        {
          id: OTHER_RUN,
          groupId: OTHER_GROUP,
          createdBy: CAROL,
          stage: 'BUILT',
          request: runRequest,
          memberMap: [{ label: 'm1', userId: CAROL }],
        },
      ],
    });
    await p.toolCall.createMany({
      data: [
        { runId: RUN, seq: 1, tool: 'get_profile', args: '{}', ok: true, durationMs: 12 },
        {
          runId: RUN,
          seq: 2,
          tool: 'search_places',
          args: '{"query": ',
          ok: false,
          error: 'arguments are not JSON',
          durationMs: 3,
        },
        {
          runId: RUN,
          seq: 3,
          tool: 'validate_plan',
          args: '{"schedule":{"stops":[]}}',
          ok: true,
          durationMs: 40,
        },
      ],
    });
    await p.modelPrompt.create({ data: { runId: RUN, seq: 1, content: PROMPT_TEXT } });
    const plan = (
      id: string,
      groupId: string,
      createdBy: string,
      status: 'DRAFT' | 'SAVED',
      version: number,
      runId: string | null,
    ) => ({
      id,
      groupId,
      createdBy,
      updatedBy: createdBy,
      status,
      version,
      runId,
      highestMemberSpendVnd: 0n,
      memberMap: groupId === GROUP ? MEMBER_MAP : [{ label: 'm1', userId: CAROL }],
      schedule: SAVED_SCHEDULE,
      ...(runId === null ? { request: { ...runRequest, start: { placeId: 'p001' } } } : {}),
    });
    await p.plan.createMany({
      data: [
        plan(PLAN, GROUP, ALICE, 'SAVED', 3, RUN),
        plan(DRAFT_PLAN, GROUP, ALICE, 'DRAFT', 1, DRAFT_RUN),
        plan(MANUAL_PLAN, GROUP, ALICE, 'SAVED', 2, null),
        plan(OTHER_PLAN, OTHER_GROUP, CAROL, 'SAVED', 1, OTHER_RUN),
      ],
    });
  }

  function report(
    planId: string,
    stopIndex: string | number,
    body: unknown,
    token: string | null,
    ifMatch?: string,
  ): request.Test {
    const req = request(harness.app.getHttpServer())
      .post(`/v1/plans/${planId}/stops/${stopIndex}/reports`)
      .set('Content-Type', 'application/json');
    if (token) req.set('Authorization', bearer(token));
    if (ifMatch !== undefined) req.set('If-Match', ifMatch);
    return req.send(typeof body === 'string' ? body : JSON.stringify(body));
  }

  function listReports(token: string | null): request.Test {
    const req = request(harness.app.getHttpServer()).get('/v1/reports');
    return token ? req.set('Authorization', bearer(token)) : req;
  }

  function runLog(runId: string, token: string | null): request.Test {
    const req = request(harness.app.getHttpServer()).get(`/v1/plan-runs/${runId}/log`);
    return token ? req.set('Authorization', bearer(token)) : req;
  }

  async function reportsSeenBy(token: string): Promise<Record<string, unknown>[]> {
    const res = await listReports(token);
    expect(res.status).toBe(200);
    return bodyOf(res)['reports'] as Record<string, unknown>[];
  }

  /** The body of a report that was stored (201). */
  function made(res: request.Response): Record<string, unknown> {
    expect(res.status).toBe(201);
    return bodyOf(res);
  }

  /** Lets the clock move on, so reports made one after another never share a createdAt. */
  function tick(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 5));
  }

  describe('section 3: POST /v1/plans/{planId}/stops/{stopIndex}/reports', () => {
    it('stores a report on a saved agent plan with its run, version, place and date (201)', async () => {
      const res = await report(
        PLAN,
        1,
        { reason: 'too_far', note: `  ${NOTE_TEXT}\n` },
        bobToken,
        '"3"',
      );
      expect(res.status).toBe(201);
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      const body = bodyOf(res);
      expect(body).toEqual({
        id: ANY_UUID,
        planId: PLAN,
        groupId: GROUP,
        runId: RUN,
        planVersion: 3,
        stopIndex: 1,
        placeId: 'p002',
        placeName: placeName('p002'),
        date: '2027-01-01',
        reason: 'too_far',
        note: NOTE_TEXT,
        reporterLabel: BOB_NAME,
        isMine: true,
        createdAt: ANY_STRING,
      });
      expect(new Date(body['createdAt'] as string).toISOString()).toBe(body['createdAt']);

      // The plan is not changed by a report.
      const stored = await harness.prisma.plan.findUniqueOrThrow({ where: { id: PLAN } });
      expect(stored).toMatchObject({ status: 'SAVED', version: 3, schedule: SAVED_SCHEDULE });

      // ALICE, in the same group, sees it in the list.
      expect(await reportsSeenBy(aliceToken)).toEqual([
        { ...body, isMine: false, reporterLabel: BOB_NAME },
      ]);
    });

    it('stores "" for an omitted or null note, and runId null for a manual plan', async () => {
      const omitted = made(await report(PLAN, 0, { reason: 'closed' }, aliceToken, '"3"'));
      expect(omitted).toMatchObject({ note: '', runId: RUN, placeId: 'p001', stopIndex: 0 });

      const manual = made(
        await report(MANUAL_PLAN, 0, { reason: 'wrong_price', note: null }, aliceToken, '"2"'),
      );
      expect(manual).toMatchObject({
        planId: MANUAL_PLAN,
        runId: null,
        planVersion: 2,
        note: '',
        reason: 'wrong_price',
        reporterLabel: 'Bạn',
        isMine: true,
      });
    });

    it('accepts every reason, a note of 500 code points and a line break', async () => {
      for (const reason of ['closed', 'wrong_price', 'too_far', 'bad_fit']) {
        made(await report(PLAN, 0, { reason }, bobToken, '"3"'));
      }
      const long = made(
        await report(PLAN, 0, { reason: 'bad_fit', note: '😀'.repeat(500) }, bobToken, '"3"'),
      );
      expect(long['note']).toBe('😀'.repeat(500));
      const lines = made(
        await report(PLAN, 0, { reason: 'bad_fit', note: 'dòng 1\ndòng 2' }, bobToken, '"3"'),
      );
      expect(lines['note']).toBe('dòng 1\ndòng 2');
    });

    it('names the stop of the version reported on: a report after an edit names the new place, an older one keeps its own', async () => {
      const before = made(await report(PLAN, 0, { reason: 'closed' }, bobToken, '"3"'));
      await tick();
      expect(before).toMatchObject({ planVersion: 3, placeId: 'p001' });

      // Another member's edit (plan-runs.md §6) puts p002 first, as version 4.
      await harness.prisma.plan.update({
        where: { id: PLAN },
        data: {
          version: 4,
          schedule: { stops: [stop('p002', '09:00', '10:00', '2027-01-02')] },
        },
      });

      expectProblem(
        await report(PLAN, 0, { reason: 'closed' }, bobToken, '"3"'),
        'version-mismatch',
      );
      const after = made(await report(PLAN, 0, { reason: 'closed' }, bobToken, '"4"'));
      expect(after).toMatchObject({
        planVersion: 4,
        placeId: 'p002',
        placeName: placeName('p002'),
        date: '2027-01-02',
      });

      const reports = await reportsSeenBy(bobToken);
      expect(reports.find((r) => r['id'] === before['id'])).toMatchObject({
        planVersion: 3,
        placeId: 'p001',
        date: '2027-01-01',
      });
    });

    it('answers 401 without a token', async () => {
      expectProblem(await report(PLAN, 0, { reason: 'closed' }, null, '"3"'), 'unauthenticated');
    });

    it('answers 404 for a bad or missing plan, a non-member, another member’s draft, and a stopIndex not written as a plain number', async () => {
      const body = { reason: 'closed' };
      expectProblem(await report('not-a-uuid', 0, body, bobToken, '"3"'), 'not-found');
      expectProblem(await report(MISSING_UUID, 0, body, bobToken, '"3"'), 'not-found');
      expectProblem(await report(PLAN, 0, body, carolToken, '"3"'), 'not-found');
      expectProblem(await report(PLAN, 0, body, adminToken, '"3"'), 'not-found');
      expectProblem(await report(DRAFT_PLAN, 0, body, bobToken, '"1"'), 'not-found');
      for (const index of ['-1', '01', '1.0', 'x', '1e0', '%201']) {
        expectProblem(await report(PLAN, index, body, bobToken, '"3"'), 'not-found');
      }
      expect(await reportsSeenBy(adminToken)).toEqual([]);
    });

    it('answers 409 plan-not-saved on the caller’s own draft', async () => {
      expectProblem(
        await report(DRAFT_PLAN, 0, { reason: 'closed' }, aliceToken, '"1"'),
        'plan-not-saved',
      );
      expect(await reportsSeenBy(adminToken)).toEqual([]);
    });

    it('answers 428 without If-Match or with *, and 412 with the current version for any other value', async () => {
      const body = { reason: 'closed' };
      expectProblem(await report(PLAN, 0, body, bobToken), 'precondition-required');
      expectProblem(await report(PLAN, 0, body, bobToken, '*'), 'precondition-required');
      for (const tag of ['"2"', 'W/"3"', '3', '"3", "4"']) {
        const problem = expectProblem(
          await report(PLAN, 0, body, bobToken, tag),
          'version-mismatch',
        );
        expect(problem).toMatchObject({
          currentVersion: 3,
          updatedByLabel: 'Thành viên',
          updatedAt: ANY_STRING,
        });
      }
      expect(await reportsSeenBy(adminToken)).toEqual([]);
    });

    it('answers 404 for a stopIndex past the last stop of that version', async () => {
      expectProblem(await report(PLAN, 2, { reason: 'closed' }, bobToken, '"3"'), 'not-found');
      expectProblem(await report(PLAN, 99, { reason: 'closed' }, bobToken, '"3"'), 'not-found');
    });

    it('checks in order: 404, then 409, then 428/412, then the stop, before the body is read', async () => {
      const bad = '{not json';
      expectProblem(await report(PLAN, 0, bad, carolToken, '"3"'), 'not-found');
      expectProblem(await report(PLAN, 'x', bad, bobToken), 'not-found');
      expectProblem(await report(DRAFT_PLAN, 0, bad, aliceToken), 'plan-not-saved');
      expectProblem(await report(PLAN, 99, bad, bobToken), 'precondition-required');
      expectProblem(await report(PLAN, 99, bad, bobToken, '"2"'), 'version-mismatch');
      expectProblem(await report(PLAN, 99, bad, bobToken, '"3"'), 'not-found');
      expectProblem(await report(PLAN, 0, bad, bobToken, '"3"'), 'invalid-json');
    });

    it('answers 400 validation for each bad field, and stores nothing', async () => {
      const cases: [unknown, string][] = [
        [{}, '/reason'],
        [{ reason: 'CLOSED' }, '/reason'],
        [{ reason: 'other' }, '/reason'],
        [{ reason: 1 }, '/reason'],
        [{ reason: 'closed', note: 'x'.repeat(501) }, '/note'],
        [{ reason: 'closed', note: '😀'.repeat(501) }, '/note'],
        [{ reason: 'closed', note: 'chuông\u0007' }, '/note'],
        [{ reason: 'closed', note: 'tab\there' }, '/note'],
        [{ reason: 'closed', note: 5 }, '/note'],
        [{ reason: 'closed', priceVnd: 1000 }, '/priceVnd'],
        [[{ reason: 'closed' }], ''],
      ];
      for (const [body, pointer] of cases) {
        const problem = expectProblem(await report(PLAN, 0, body, bobToken, '"3"'), 'validation');
        expect(pointersOf(problem)).toContain(pointer);
      }
      expectProblem(
        await report(PLAN, 0, { reason: 'closed', note: 'x'.repeat(17 * 1024) }, bobToken, '"3"'),
        'validation',
      );
      expect(await reportsSeenBy(adminToken)).toEqual([]);
    });
  });

  describe('section 4: GET /v1/reports', () => {
    async function seedReports(): Promise<{ alice: string; bob: string; carol: string }> {
      const alice = made(await report(PLAN, 0, { reason: 'closed' }, aliceToken, '"3"'));
      await tick();
      const bob = made(await report(MANUAL_PLAN, 1, { reason: 'bad_fit' }, bobToken, '"2"'));
      await tick();
      const carol = made(await report(OTHER_PLAN, 0, { reason: 'wrong_price' }, carolToken, '"1"'));
      return {
        alice: alice['id'] as string,
        bob: bob['id'] as string,
        carol: carol['id'] as string,
      };
    }

    it('answers 401 without a token', async () => {
      expectProblem(await listReports(null), 'unauthenticated');
    });

    it('shows a member the reports of their groups, newest first, and an admin every report', async () => {
      const ids = await seedReports();

      const alice = await reportsSeenBy(aliceToken);
      expect(alice.map((r) => r['id'])).toEqual([ids.bob, ids.alice]);
      expect(alice).toMatchObject([
        { reporterLabel: BOB_NAME, isMine: false },
        { reporterLabel: 'Bạn', isMine: true },
      ]);

      const bob = await reportsSeenBy(bobToken);
      expect(bob.map((r) => r['id'])).toEqual([ids.bob, ids.alice]);
      expect(bob[1]).toMatchObject({ reporterLabel: 'Thành viên', isMine: false });

      const carol = await reportsSeenBy(carolToken);
      expect(carol.map((r) => r['id'])).toEqual([ids.carol]);

      const admin = await reportsSeenBy(adminToken);
      expect(admin.map((r) => r['id'])).toEqual([ids.carol, ids.bob, ids.alice]);
      expect(admin[2]).toMatchObject({ reporterLabel: 'Thành viên', isMine: false });
    });

    it('never holds a user id or an email, and stops showing a group’s reports to a member who left', async () => {
      await seedReports();
      const text = JSON.stringify(await reportsSeenBy(adminToken));
      for (const id of [ALICE, BOB, CAROL, ADMIN]) expect(text).not.toContain(id);
      expect(text).not.toMatch(/reporterId|userId|email|@/);

      await harness.prisma.groupMember.delete({
        where: { groupId_userId: { groupId: GROUP, userId: BOB } },
      });
      expect(await reportsSeenBy(bobToken)).toEqual([]);
    });
  });

  describe('section 5: GET /v1/plan-runs/{runId}/log', () => {
    it('answers 401 without a token', async () => {
      expectProblem(await runLog(RUN, null), 'unauthenticated');
    });

    it('answers 404 for a bad or missing run, a non-member, and another member’s unsaved run', async () => {
      expectProblem(await runLog('not-a-uuid', bobToken), 'not-found');
      expectProblem(await runLog(MISSING_UUID, bobToken), 'not-found');
      expectProblem(await runLog(RUN, carolToken), 'not-found');
      expectProblem(await runLog(DRAFT_RUN, bobToken), 'not-found');
      expectProblem(await runLog(PROPOSED_RUN, bobToken), 'not-found');
    });

    it('shows a member the log of a saved plan’s run: tool calls, repair rounds, violations blocked, the trace id and its reports', async () => {
      const onRun = made(
        await report(PLAN, 1, { reason: 'closed', note: NOTE_TEXT }, aliceToken, '"3"'),
      );
      // A report on another plan (the manual one) is not on this run.
      made(await report(MANUAL_PLAN, 0, { reason: 'closed' }, aliceToken, '"2"'));

      const res = await runLog(RUN, bobToken);
      expect(res.status).toBe(200);
      const body = bodyOf(res);
      expect(body).toEqual({
        runId: RUN,
        groupId: GROUP,
        traceId: traceIdOfRun(RUN),
        stage: 'BUILT',
        startedAt: ANY_STRING,
        planId: PLAN,
        planStatus: 'SAVED',
        toolCalls: 3,
        repairRounds: 1,
        durationMs: 41_250,
        inputTokens: 18_342,
        outputTokens: 2_210,
        warning: null,
        violationsBlocked: VIOLATIONS_BLOCKED,
        toolLog: [
          {
            seq: 1,
            tool: 'get_profile',
            args: '{}',
            ok: true,
            error: null,
            durationMs: 12,
            createdAt: ANY_STRING,
          },
          {
            seq: 2,
            tool: 'search_places',
            args: '{"query": ',
            ok: false,
            error: 'arguments are not JSON',
            durationMs: 3,
            createdAt: ANY_STRING,
          },
          {
            seq: 3,
            tool: 'validate_plan',
            args: '{"schedule":{"stops":[]}}',
            ok: true,
            error: null,
            durationMs: 40,
            createdAt: ANY_STRING,
          },
        ],
        reports: [{ ...onRun, isMine: false, reporterLabel: 'Thành viên' }],
      });
      expect(body['traceId']).toMatch(/^[0-9a-f]{32}$/);

      // Never prompts, the request, the memberMap or any user id.
      const text = JSON.stringify(body);
      expect(text).not.toContain(PROMPT_TEXT);
      for (const id of [ALICE, BOB]) expect(text).not.toContain(id);
    });

    it('shows the creator their own unsaved runs, with no plan when none was built', async () => {
      const draft = await runLog(DRAFT_RUN, aliceToken);
      expect(draft.status).toBe(200);
      expect(bodyOf(draft)).toMatchObject({
        runId: DRAFT_RUN,
        planId: DRAFT_PLAN,
        planStatus: 'DRAFT',
        toolLog: [],
        violationsBlocked: [],
        reports: [],
      });

      const proposed = await runLog(PROPOSED_RUN, aliceToken);
      expect(proposed.status).toBe(200);
      expect(bodyOf(proposed)).toMatchObject({
        runId: PROPOSED_RUN,
        stage: 'PROPOSED',
        planId: null,
        planStatus: null,
      });
    });

    it('shows an admin any run', async () => {
      for (const runId of [RUN, DRAFT_RUN, PROPOSED_RUN, OTHER_RUN]) {
        const res = await runLog(runId, adminToken);
        expect(res.status).toBe(200);
        expect(bodyOf(res)['runId']).toBe(runId);
      }
    });

    it('stops showing a run to a member who left the group', async () => {
      await harness.prisma.groupMember.delete({
        where: { groupId_userId: { groupId: GROUP, userId: BOB } },
      });
      expectProblem(await runLog(RUN, bobToken), 'not-found');
    });
  });

  describe('section 1: logs and traces (PA#5 D15)', () => {
    function sentText(): string {
      return [
        ...telemetry.spans
          .getFinishedSpans()
          .map(
            (s) =>
              `${s.name} ${JSON.stringify(s.attributes)} ${JSON.stringify(s.events.map((e) => [e.name, e.attributes]))}`,
          ),
        ...telemetry.logs
          .getFinishedLogRecords()
          .map((r) => `${String(r.body)} ${JSON.stringify(r.attributes)}`),
      ].join('\n');
    }

    function lines(): Record<string, unknown>[] {
      return telemetry.logs
        .getFinishedLogRecords()
        .map((r) => JSON.parse(String(r.body)) as Record<string, unknown>);
    }

    it('writes stop.reported as a log line and a span event in the run’s trace, without the note or the reporter', async () => {
      const created = made(
        await report(PLAN, 1, { reason: 'closed', note: NOTE_TEXT }, bobToken, '"3"'),
      );
      const traceId = traceIdOfRun(RUN);
      const expected = {
        reportId: created['id'],
        planId: PLAN,
        runId: RUN,
        stopIndex: 1,
        placeId: 'p002',
        reason: 'closed',
      };

      const reported = lines().filter((line) => line['event'] === 'stop.reported');
      expect(reported).toEqual([
        expect.objectContaining({
          ...expected,
          level: 'info',
          service: 'api',
          groupId: GROUP,
          traceId,
        }),
      ]);

      const stages = telemetry.spans
        .getFinishedSpans()
        .filter((s) => s.name === 'stage' && s.attributes['stage'] === 'report');
      expect(stages).toHaveLength(1);
      const [span] = stages;
      if (!span) return;
      expect(span.spanContext().traceId).toBe(traceId);
      expect(span.parentSpanContext).toBeUndefined();
      expect(span.attributes).toMatchObject({ 'run.id': RUN, 'group.id': GROUP });
      expect(span.events.map((e) => e.name)).toEqual(['stop.reported']);
      expect(span.events[0]?.attributes).toMatchObject({
        'report.id': created['id'],
        'plan.id': PLAN,
        'stop.index': 1,
        'place.id': 'p002',
        reason: 'closed',
      });

      const sent = sentText();
      expect(sent).not.toContain(NOTE_TEXT);
      expect(sent).not.toContain(BOB);
      expect(sent).not.toContain(BOB_NAME.trim());
    });

    it('logs a report on a manual plan without a run id or a run’s trace id', async () => {
      made(await report(MANUAL_PLAN, 0, { reason: 'bad_fit', note: NOTE_TEXT }, bobToken, '"2"'));
      const reported = lines().filter((line) => line['event'] === 'stop.reported');
      expect(reported).toHaveLength(1);
      expect(reported[0]).toMatchObject({ planId: MANUAL_PLAN, groupId: GROUP, reason: 'bad_fit' });
      expect(reported[0]).not.toHaveProperty('runId');
      expect(sentText()).not.toContain(NOTE_TEXT);
    });

    it('logs no client text from a refused report', async () => {
      const header = 'W/"note-in-header-4b1d"';
      await report(PLAN, 0, { reason: 'closed', note: NOTE_TEXT }, bobToken, header);
      await report(PLAN, 0, { reason: NOTE_TEXT }, bobToken, '"3"');
      const sent = sentText();
      expect(sent).not.toContain(NOTE_TEXT);
      expect(sent).not.toContain('note-in-header-4b1d');
    });
  });
});
