import type { Histogram } from '@opentelemetry/sdk-metrics';
import { afterEach, describe, expect, it } from 'vitest';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import { metrics, PLAN_RUN_BUCKETS_S } from './metrics';

let telemetry: TestTelemetry | undefined;
afterEach(async () => {
  await telemetry?.uninstall();
  telemetry = undefined;
});

describe('metrics', () => {
  it('records nothing and fails nothing before telemetry starts, then records once it has', async () => {
    metrics.planSaved(); // the API's no-op
    telemetry = installTestTelemetry();
    metrics.planSaved();
    const [saved] = await telemetry.points('plans_saved');
    expect(saved?.value).toBe(1);
  });

  it('puts plan time in seconds, by outcome, in buckets with a boundary at the 60 s of the SLO', async () => {
    telemetry = installTestTelemetry();
    metrics.planRunEnded('draft', 42_000);
    metrics.planRunEnded('draft', 61_000);
    metrics.planRunEnded('failed', 3_000);

    const points = await telemetry.points('plan_run_duration');
    const draft = points.find((p) => p.attributes['outcome'] === 'draft')?.value as Histogram;
    expect(PLAN_RUN_BUCKETS_S).toContain(60);
    expect(draft.buckets.boundaries).toEqual(PLAN_RUN_BUCKETS_S);
    expect(draft.count).toBe(2);
    expect(draft.sum).toBe(103);
    // ≤ 60 s: the one good run of the two.
    const upTo60 = draft.buckets.counts
      .slice(0, PLAN_RUN_BUCKETS_S.indexOf(60) + 1)
      .reduce((a, b) => a + b, 0);
    expect(upTo60).toBe(1);
    expect(points.find((p) => p.attributes['outcome'] === 'failed')?.value).toMatchObject({
      count: 1,
    });
  });

  it('names the limits as the dashboard does, and counts weather-unavailable by stage', async () => {
    telemetry = installTestTelemetry();
    metrics.runStopped('tool-calls');
    metrics.runStopped('time');
    metrics.weatherUnavailable('build');
    const limits = (await telemetry.points('agent_runs_stopped_by_limit')).map(
      (p) => p.attributes['limit'],
    );
    expect(limits.sort()).toEqual(['time', 'tool_calls']);
    const [weather] = await telemetry.points('weather_unavailable');
    expect(weather?.attributes).toEqual({ stage: 'build' });
  });
});
