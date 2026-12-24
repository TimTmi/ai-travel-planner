import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { traceIdOfRun } from '../../src/observability/run-trace';
import { fileWeatherSource } from '../../src/weather/file-weather-source';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../helpers/fixture';
import { StubAgentService } from '../helpers/stub-agent';
import { installTestTelemetry, type TestTelemetry } from '../helpers/telemetry';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// PA#5 D15 over HTTP: a run's three requests (start, confirm, Save) each open their own `stage`
// span in one trace whose id is the run's UUID, and every log line of the run carries runId,
// groupId and traceId, never a user id.

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const DISPLAY_NAME = 'Trần Thị Bích Ngọc';
const VALID_STOP = {
  placeId: 'p001',
  date: '2027-01-01',
  start: '09:00',
  end: '11:00',
  items: { m1: ['p001-m1'] },
};

describe('One trace per plan run (PA#5 D15)', () => {
  const catalog = fixtureCatalog();
  let telemetry: TestTelemetry;
  let harness: TestAppHarness;
  let token: string;

  beforeAll(async () => {
    telemetry = installTestTelemetry();
    harness = await createTestApp({
      catalog,
      agentService: new StubAgentService(catalog),
      weatherSource: fileWeatherSource(join(FIXTURE_DATA_DIR, 'weather.json')),
    });
    token = await harness.auth.signToken({ sub: ALICE });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await harness.prisma.user.create({
      data: { id: ALICE, interests: ['history'], displayName: DISPLAY_NAME },
    });
    await harness.prisma.group.create({
      data: { id: GROUP, totalVnd: 500_000n, createdBy: ALICE },
    });
    await harness.prisma.groupMember.create({
      data: { groupId: GROUP, userId: ALICE, capVnd: 300_000n },
    });
    telemetry.reset();
  });

  afterAll(async () => {
    await harness?.close();
    await telemetry?.uninstall();
  });

  function post(path: string, body?: unknown): request.Test {
    const req = request(harness.app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${token}`);
    return body === undefined
      ? req
      : req.set('Content-Type', 'application/json').send(JSON.stringify(body));
  }

  it('opens one stage span per request, all in the trace whose id is the run id', async () => {
    const start = await post(`/v1/groups/${GROUP}/plan-runs`, {
      dates: ['2027-01-01'],
      dayStart: '08:00',
      dayEnd: '21:00',
      start: { placeId: 'p001' },
    });
    expect(start.status).toBe(201);
    const runId = (start.body as { runId: string }).runId;
    const confirm = await post(`/v1/plan-runs/${runId}/confirm`, {
      pins: ['p001'],
      removals: ['p002'],
    });
    expect(confirm.status).toBe(201);
    const planId = (confirm.body as { plan: { id: string } }).plan.id;
    // The stub's draft breaks rules: Save refuses it. Fixed by hand, it saves.
    expect((await post(`/v1/plans/${planId}/save`)).status).toBe(422);
    const edit = await request(harness.app.getHttpServer())
      .put(`/v1/plans/${planId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ stops: [VALID_STOP] }));
    expect(edit.status).toBe(200);
    expect((await post(`/v1/plans/${planId}/save`)).status).toBe(200);

    const traceId = traceIdOfRun(runId);
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    const stages = telemetry.spans.getFinishedSpans().filter((s) => s.name === 'stage');
    expect(stages.map((s) => s.attributes['stage'])).toEqual(['propose', 'build', 'save', 'save']);
    expect(stages[2]?.attributes['error.type']).toBe('plan-validation-failed');

    // Each Save runs the backend validator in its own span, under that Save's stage.
    const saveChecks = stages.slice(2).map((stage) =>
      telemetry.spans
        .getFinishedSpans()
        .filter(
          (s) =>
            s.name === 'validate_plan' &&
            s.parentSpanContext?.spanId === stage.spanContext().spanId,
        )
        .map((s) => s.attributes['violations']),
    );
    expect(saveChecks[0]).toEqual([expect.any(Number)]);
    expect(saveChecks[0]?.[0]).toBeGreaterThan(0);
    expect(saveChecks[1]).toEqual([0]);

    // The run's metrics: one start, one draft timed, the refused Save's violations, one Save.
    const sum = async (name: string) =>
      (await telemetry.points(name)).reduce((total, p) => total + Number(p.value), 0);
    expect(await sum('plan_runs_started')).toBe(1);
    expect(await sum('plans_saved')).toBe(1);
    expect(await sum('validator_violations_blocked')).toBe(saveChecks[0]?.[0]);
    const durations = await telemetry.points('plan_run_duration');
    expect(
      durations.map((p) => [p.attributes['outcome'], (p.value as { count: number }).count]),
    ).toEqual([['draft', 1]]);
    for (const stage of stages) {
      expect(stage.spanContext().traceId).toBe(traceId);
      // Each request's stage is a root: nothing stays open across requests.
      expect(stage.parentSpanContext).toBeUndefined();
      expect(stage.attributes).toMatchObject({ 'run.id': runId, 'group.id': GROUP });
    }

    const runLines = telemetry.logs
      .getFinishedLogRecords()
      .map((r) => JSON.parse(String(r.body)) as Record<string, unknown>)
      .filter((line) => line['runId'] === runId);
    expect(runLines.map((line) => line['event'])).toEqual([
      'plan_run.started',
      'plan_run.proposed',
      'plan_run.built',
      'plan.save_refused',
      'plan.saved',
    ]);
    for (const line of runLines) {
      expect(line).toMatchObject({ level: 'info', service: 'api', groupId: GROUP, traceId });
    }

    // D15: no user id or display name in any span or log record of the run's requests.
    const sent = [
      ...telemetry.spans
        .getFinishedSpans()
        .map((s) => `${s.name} ${JSON.stringify(s.attributes)} ${s.status.message ?? ''}`),
      ...telemetry.logs
        .getFinishedLogRecords()
        .map((r) => `${String(r.body)} ${JSON.stringify(r.attributes)}`),
    ].join('\n');
    expect(sent).not.toContain(ALICE);
    expect(sent).not.toContain(DISPLAY_NAME);
  });

  it('logs an edit of a saved plan and a version conflict without a user id or name (D17)', async () => {
    const start = await post(`/v1/groups/${GROUP}/plan-runs`, {
      dates: ['2027-01-01'],
      dayStart: '08:00',
      dayEnd: '21:00',
      start: { placeId: 'p001' },
    });
    const runId = (start.body as { runId: string }).runId;
    const confirm = await post(`/v1/plan-runs/${runId}/confirm`, { pins: ['p001'], removals: [] });
    const planId = (confirm.body as { plan: { id: string } }).plan.id;
    const put = (ifMatch: string) =>
      request(harness.app.getHttpServer())
        .put(`/v1/plans/${planId}`)
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/json')
        .set('If-Match', ifMatch)
        .send(JSON.stringify({ stops: [VALID_STOP] }));
    expect((await put('"1"')).status).toBe(200);
    const saved = await post(`/v1/plans/${planId}/save`);
    expect(saved.status).toBe(200);
    expect(saved.headers['etag']).toBe('"3"');
    telemetry.reset();

    expect((await put('"3"')).status).toBe(200);
    expect((await put('"3"')).status).toBe(412);

    const lines = telemetry.logs
      .getFinishedLogRecords()
      .map((r) => JSON.parse(String(r.body)) as Record<string, unknown>);
    expect(lines).toContainEqual(
      expect.objectContaining({ event: 'plan.edited', planId, version: 4, status: 'SAVED' }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: 'plan.edit_conflict',
        planId,
        currentVersion: 4,
      }),
    );
    const sent = [
      ...telemetry.spans.getFinishedSpans().map((s) => `${s.name} ${JSON.stringify(s.attributes)}`),
      ...telemetry.logs
        .getFinishedLogRecords()
        .map((r) => `${String(r.body)} ${JSON.stringify(r.attributes)}`),
    ].join('\n');
    expect(sent).not.toContain(ALICE);
    expect(sent).not.toContain(DISPLAY_NAME);
  });
});
