import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../helpers/fixture';
import { StubAgentService } from '../helpers/stub-agent';
import { installTestTelemetry, type TestTelemetry } from '../helpers/telemetry';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';
const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const MISSING_UUID = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';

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
    harness = await createTestApp({ catalog, agentService: new StubAgentService(catalog) });
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await harness.prisma.user.createMany({ data: [{ id: ALICE }, { id: BOB }] });
    await harness.prisma.group.create({
      data: { id: GROUP, totalVnd: 500_000n, createdBy: ALICE },
    });
    await harness.prisma.groupMember.create({
      data: { groupId: GROUP, userId: ALICE, capVnd: null },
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
});
