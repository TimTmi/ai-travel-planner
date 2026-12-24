import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fileWeatherSource } from '../../src/weather/file-weather-source';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../helpers/fixture';
import { StubAgentService } from '../helpers/stub-agent';
import { installTestTelemetry, type TestTelemetry } from '../helpers/telemetry';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';
const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const MISSING_UUID = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';
const OTHER_GROUP = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b';
const VALID_STOP = {
  placeId: 'p001',
  date: '2027-01-01',
  start: '09:00',
  end: '11:00',
  items: { m1: ['p001-m1'] },
};
const TRIP = {
  dates: ['2027-01-01'],
  dayStart: '08:00',
  dayEnd: '21:00',
  start: { placeId: 'p001' },
};

type Line = Record<string, unknown>;

function expectProblem(res: request.Response, slug: string, status: number): void {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect((res.body as { type: string }).type).toBe(`${PROBLEM_BASE}${slug}`);
}

describe('Plan sessions API (docs/contract/plan-sessions.md)', () => {
  const catalog = fixtureCatalog();
  let telemetry: TestTelemetry;
  let harness: TestAppHarness;
  let aliceToken: string;
  let bobToken: string;

  beforeAll(async () => {
    telemetry = installTestTelemetry();
    harness = await createTestApp({
      catalog,
      agentService: new StubAgentService(catalog),
      weatherSource: fileWeatherSource(join(FIXTURE_DATA_DIR, 'weather.json')),
    });
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await harness.prisma.user.createMany({ data: [{ id: ALICE }, { id: BOB }] });
    await harness.prisma.group.create({
      data: { id: GROUP, totalVnd: 500_000n, createdBy: ALICE },
    });
    await harness.prisma.group.create({
      data: { id: OTHER_GROUP, totalVnd: 500_000n, createdBy: ALICE },
    });
    await harness.prisma.groupMember.createMany({
      data: [
        { groupId: GROUP, userId: ALICE, capVnd: null },
        { groupId: OTHER_GROUP, userId: ALICE, capVnd: null },
        { groupId: OTHER_GROUP, userId: BOB, capVnd: null },
      ],
    });
    telemetry.reset();
  });

  afterAll(async () => {
    await harness?.close();
    await telemetry?.uninstall();
  });

  function open(body: string, token: string | null = aliceToken, groupId = GROUP): request.Test {
    const req = request(harness.app.getHttpServer())
      .post(`/v1/groups/${groupId}/plan-sessions`)
      .set('Content-Type', 'application/json');
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req.send(body);
  }

  it('answers 401 → 404 → invalid-json → validation, in that order', async () => {
    const res401 = await open('{"mode":"agent"}', null);
    expectProblem(res401, 'unauthenticated', 401);
    expect(res401.headers['www-authenticate']).toMatch(/^Bearer/);

    // Not a member, an unknown group or a non-UUID: 404, before the body is read.
    expectProblem(await open('{not json', bobToken), 'not-found', 404);
    expectProblem(await open('{"mode":"agent"}', aliceToken, MISSING_UUID), 'not-found', 404);
    expectProblem(await open('{"mode":"agent"}', aliceToken, 'not-a-uuid'), 'not-found', 404);

    expectProblem(await open('{not json'), 'invalid-json', 400);

    for (const body of ['{}', '{"mode":"AGENT"}', '{"mode":"chat"}', '{"mode":1}']) {
      const res = await open(body);
      expectProblem(res, 'validation', 400);
      expect((res.body as { errors: { pointer: string }[] }).errors).toEqual([
        expect.objectContaining({ pointer: '/mode' }),
      ]);
    }
    expect(await harness.prisma.planSession.count()).toBe(0);
  });

  it('opens a session stamped by the server, logs plan_session.opened without a user id, and counts it', async () => {
    const before = Date.now();
    // A time the browser sends is ignored: only the server stamps openedAt.
    const res = await open('{"mode":"manual","openedAt":"2020-01-01T00:00:00.000Z"}');
    const after = Date.now();

    expect(res.status).toBe(201);
    const body = res.body as { id: string; groupId: string; mode: string; openedAt: string };
    expect(Object.keys(body).sort()).toEqual(['groupId', 'id', 'mode', 'openedAt']);
    expect(body).toMatchObject({ groupId: GROUP, mode: 'manual' });
    const openedAt = Date.parse(body.openedAt);
    expect(openedAt).toBeGreaterThanOrEqual(before);
    expect(openedAt).toBeLessThanOrEqual(after);

    const stored = await harness.prisma.planSession.findUniqueOrThrow({ where: { id: body.id } });
    expect(stored).toMatchObject({
      groupId: GROUP,
      createdBy: ALICE,
      mode: 'MANUAL',
      savedAt: null,
      durationMs: null,
      editsBeforeSave: 0,
      violationsBlocked: 0,
    });
    expect(stored.openedAt.toISOString()).toBe(body.openedAt);

    const lines = telemetry.logs
      .getFinishedLogRecords()
      .map((r) => JSON.parse(String(r.body)) as Record<string, unknown>)
      .filter((line) => line['event'] === 'plan_session.opened');
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'info',
        sessionId: body.id,
        groupId: GROUP,
        mode: 'manual',
        openedAt: body.openedAt,
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain(ALICE);

    const points = await telemetry.points('plan_sessions');
    const manualOpened = points.find(
      (p) => p.attributes['mode'] === 'manual' && p.attributes['event'] === 'opened',
    );
    expect(manualOpened?.value).toBe(1);
  });

  function send(
    method: 'post' | 'put',
    path: string,
    body?: unknown,
    token = aliceToken,
  ): request.Test {
    const req = request(harness.app.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${token}`);
    return body === undefined
      ? req
      : req.set('Content-Type', 'application/json').send(JSON.stringify(body));
  }

  async function openSession(mode: string, token = aliceToken, groupId = GROUP): Promise<string> {
    const res = await open(JSON.stringify({ mode }), token, groupId);
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  }

  function sessionLines(sessionId: string): Line[] {
    return telemetry.logs
      .getFinishedLogRecords()
      .map((r) => JSON.parse(String(r.body)) as Line)
      .filter((line) => line['sessionId'] === sessionId);
  }

  it('refuses a run whose sessionId is not an open agent session of the caller in this group', async () => {
    const manual = await openSession('manual');
    const otherGroup = await openSession('agent', aliceToken, OTHER_GROUP);
    const bobs = await openSession('agent', bobToken, OTHER_GROUP);

    for (const sessionId of [MISSING_UUID, 'not-a-uuid', 42, null, manual, otherGroup]) {
      const res = await send('post', `/v1/groups/${GROUP}/plan-runs`, { ...TRIP, sessionId });
      expectProblem(res, 'validation', 400);
      expect((res.body as { errors: { pointer: string }[] }).errors).toEqual([
        expect.objectContaining({ pointer: '/sessionId' }),
      ]);
    }
    // BOB's session, sent by ALICE in the group it was opened in: refused the same way.
    const res = await send('post', `/v1/groups/${OTHER_GROUP}/plan-runs`, {
      ...TRIP,
      sessionId: bobs,
    });
    expectProblem(res, 'validation', 400);
    expect(await harness.prisma.agentRun.count()).toBe(0);

    // Without a sessionId a run still starts, with no session.
    const plain = await send('post', `/v1/groups/${GROUP}/plan-runs`, TRIP);
    expect(plain.status).toBe(201);
    const run = await harness.prisma.agentRun.findUniqueOrThrow({
      where: { id: (plain.body as { runId: string }).runId },
    });
    expect(run.sessionId).toBeNull();
  });

  it('carries an agent session from run start to Save, counts edits and blocked violations, and closes it once', async () => {
    const sessionId = await openSession('agent');
    const openedAt = (
      await harness.prisma.planSession.findUniqueOrThrow({ where: { id: sessionId } })
    ).openedAt.toISOString();

    const start = await send('post', `/v1/groups/${GROUP}/plan-runs`, { ...TRIP, sessionId });
    expect(start.status).toBe(201);
    const runId = (start.body as { runId: string }).runId;
    const confirm = await send('post', `/v1/plan-runs/${runId}/confirm`, {
      pins: ['p001'],
      removals: ['p002'],
    });
    expect(confirm.status).toBe(201);
    const plan = (confirm.body as { plan: { id: string; schedule: unknown } }).plan;
    expect(
      (await harness.prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).sessionId,
    ).toBe(sessionId);

    // The stub's draft has no items: Save refuses it, and each problem counts.
    const refused = await send('post', `/v1/plans/${plan.id}/save`);
    expect(refused.status).toBe(422);
    const refusedCount = (refused.body as { errors: unknown[] }).errors.length;
    expect(refusedCount).toBeGreaterThan(0);

    // The same schedule sent back is a check, not an edit.
    const unchanged = await send('put', `/v1/plans/${plan.id}`, plan.schedule);
    expect(unchanged.status).toBe(200);
    const unchangedCount = (unchanged.body as { violations: unknown[] }).violations.length;

    // A changed schedule with no violation is one edit and adds nothing blocked.
    const edited = await send('put', `/v1/plans/${plan.id}`, { stops: [VALID_STOP] });
    expect(edited.status).toBe(200);
    expect((edited.body as { violations: unknown[] }).violations).toEqual([]);

    // A 400 is not a check: nothing is counted.
    expect((await send('put', `/v1/plans/${plan.id}`, { stops: 'x' })).status).toBe(400);

    let session = await harness.prisma.planSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session).toMatchObject({
      savedAt: null,
      editsBeforeSave: 1,
      violationsBlocked: refusedCount + unchangedCount,
    });

    // The agent's own refused answers are added once, when the session closes.
    await harness.prisma.agentRun.update({
      where: { id: runId },
      data: { violationsBlocked: [{ stage: 'build', problems: ['closed p002', 'rain p003'] }] },
    });

    const saved = await send('post', `/v1/plans/${plan.id}/save`);
    expect(saved.status).toBe(200);
    session = await harness.prisma.planSession.findUniqueOrThrow({ where: { id: sessionId } });
    const savedAt = session.savedAt?.toISOString() ?? '';
    expect(session.durationMs).toBe(Date.parse(savedAt) - Date.parse(openedAt));
    expect(session.violationsBlocked).toBe(refusedCount + unchangedCount + 2);

    const lines = sessionLines(sessionId).filter((l) => l['event'] === 'plan_session.saved');
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'info',
        groupId: GROUP,
        mode: 'agent',
        planId: plan.id,
        runId,
        openedAt,
        savedAt,
        durationMs: session.durationMs,
        editsBeforeSave: 1,
        violationsBlocked: refusedCount + unchangedCount + 2,
      }),
    ]);
    expect(JSON.stringify(sessionLines(sessionId))).not.toContain(ALICE);
    const agentSaved = (await telemetry.points('plan_sessions')).find(
      (p) => p.attributes['mode'] === 'agent' && p.attributes['event'] === 'saved',
    );
    expect(agentSaved?.value).toBe(1);

    // A repeated Save closes nothing again, and a closed session starts no run.
    expect((await send('post', `/v1/plans/${plan.id}/save`)).status).toBe(200);
    expect(sessionLines(sessionId).filter((l) => l['event'] === 'plan_session.saved')).toHaveLength(
      1,
    );
    expectProblem(
      await send('post', `/v1/groups/${GROUP}/plan-runs`, { ...TRIP, sessionId }),
      'validation',
      400,
    );
  });

  it('counts no edit on a plan with no run, only the violations its checks found', async () => {
    const sessionId = await openSession('manual');
    const plan = await harness.prisma.plan.create({
      data: {
        groupId: GROUP,
        status: 'DRAFT',
        highestMemberSpendVnd: 0n,
        createdBy: ALICE,
        schedule: { stops: [] },
        memberMap: [{ label: 'm1', userId: ALICE }],
        sessionId,
      },
    });

    // A changed schedule missing m1's item: a refused check, never an edit.
    const res = await send('put', `/v1/plans/${plan.id}`, {
      stops: [{ ...VALID_STOP, items: {} }],
    });
    expect(res.status).toBe(200);
    const found = (res.body as { violations: unknown[] }).violations.length;
    expect(found).toBeGreaterThan(0);
    expect(
      await harness.prisma.planSession.findUniqueOrThrow({ where: { id: sessionId } }),
    ).toMatchObject({ editsBeforeSave: 0, violationsBlocked: found });
  });
});
