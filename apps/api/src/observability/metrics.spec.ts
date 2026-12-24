import type { Histogram } from '@opentelemetry/sdk-metrics';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import { AGENT_TOOL_NAMES, agentTools } from '../agent/tools';
import type { WeatherSource } from '../weather/weather-source';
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

  it('starts each fixed counter series at 0, so the first model error or limit after a restart counts', async () => {
    telemetry = installTestTelemetry();
    metrics.startAtZero();

    const at = async (name: string) =>
      Object.fromEntries(
        (await telemetry!.points(name)).map((p) => [JSON.stringify(p.attributes), p.value]),
      );
    expect(await at('model_calls')).toEqual({
      '{"outcome":"ok"}': 0,
      '{"outcome":"retry"}': 0,
      '{"outcome":"timeout"}': 0,
      '{"outcome":"error"}': 0,
    });
    expect(Object.keys(await at('agent_runs_stopped_by_limit')).sort()).toEqual([
      '{"limit":"repair_rounds"}',
      '{"limit":"time"}',
      '{"limit":"tool_calls"}',
    ]);
    expect(Object.keys(await at('weather_unavailable'))).toHaveLength(4);
    expect(await at('plan_runs_started')).toEqual({ '{}': 0 });
    expect(Object.keys(await at('plan_runs_ended'))).toHaveLength(6);
    expect(await at('model_spend')).toEqual({ '{}': 0 });
    expect(Object.keys(await at('agent_tool_calls'))).toHaveLength(
      2 * (AGENT_TOOL_NAMES.length + 1),
    );

    // An event then lands on the same series, so Prometheus sees 0 → 1.
    metrics.modelCall('error');
    metrics.runStopped('time');
    expect((await at('model_calls'))['{"outcome":"error"}']).toBe(1);
    expect((await at('agent_runs_stopped_by_limit'))['{"limit":"time"}']).toBe(1);
  });

  it("starts a tool-call series for each of the agent's tools", () => {
    const weather = {} as WeatherSource;
    expect(agentTools({ catalog: fixtureCatalog(), weather }).map((t) => t.name)).toEqual([
      ...AGENT_TOOL_NAMES,
    ]);
  });

  it('counts each run for the SLO: within 60 s of agent time or not, by how it ended', async () => {
    telemetry = installTestTelemetry();
    metrics.startAtZero();
    metrics.planRunEnded('draft', 60_000); // exactly 60 s: good
    metrics.planRunEnded('draft', 60_001);
    metrics.planRunEnded('failed', 2_000); // fast, but no draft: bad

    const ended = Object.fromEntries(
      (await telemetry.points('plan_runs_ended')).map((p) => [
        `${String(p.attributes['outcome'])}/${String(p.attributes['within_slo'])}`,
        p.value,
      ]),
    );
    expect(ended).toEqual({
      'draft/true': 1,
      'draft/false': 1,
      'no_draft/true': 0,
      'no_draft/false': 0,
      'failed/true': 1,
      'failed/false': 0,
    });
  });

  it('starts the four plan-session series at 0, then counts sessions by mode and event (D19)', async () => {
    telemetry = installTestTelemetry();
    metrics.startAtZero();
    metrics.planSession('manual', 'opened');

    const sessions = Object.fromEntries(
      (await telemetry.points('plan_sessions')).map((p) => [
        `${String(p.attributes['mode'])}/${String(p.attributes['event'])}`,
        p.value,
      ]),
    );
    expect(sessions).toEqual({
      'agent/opened': 0,
      'agent/saved': 0,
      'manual/opened': 1,
      'manual/saved': 0,
    });
  });
});
