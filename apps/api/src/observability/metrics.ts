import { metrics as otelMetrics, type Meter } from '@opentelemetry/api';
import type { ModelUsage } from '../model/model-client';
import { modelCostUsd } from '../model/price';

// The metrics behind the PA#5 dashboard (A1b) and the D16 SLO, recorded where the agent loop and
// the plan-run endpoints already count for the run log. Exported over OTLP to Grafana's
// Prometheus, which adds `_total` to counters and the unit to names (plan_run_duration_seconds).
// Every attribute is from a fixed set: no id, no user, nothing the model wrote.
//
// Plan sessions by mode (D19, criterion 4) come with A2: it adds `plan_sessions{mode}` here,
// counted when a session opens and saves, beside plans_saved.

/** D16: a good run returns a draft within 60 s of agent time, so 60 is a bucket boundary. */
export const PLAN_RUN_BUCKETS_S = [5, 10, 20, 30, 45, 60, 75, 90, 120];

export type RunEnd = 'draft' | 'no_draft' | 'failed';
export type ModelCallOutcome = 'ok' | 'retry' | 'timeout' | 'error';
export type StoppedBy = 'tool-calls' | 'repair-rounds' | 'time';

function instruments(meter: Meter) {
  return {
    plansStarted: meter.createCounter('plan_runs_started', {
      description: 'Plan runs started (POST /v1/groups/{groupId}/plan-runs).',
    }),
    plansSaved: meter.createCounter('plans_saved', {
      description: 'Plans that became SAVED.',
    }),
    planRunDuration: meter.createHistogram('plan_run_duration', {
      description:
        'Agent time of a run over both stages (agent_runs.duration_ms), by how it ended.',
      unit: 's',
      advice: { explicitBucketBoundaries: PLAN_RUN_BUCKETS_S },
    }),
    toolCalls: meter.createCounter('agent_tool_calls', {
      description: 'Tool calls the model made, rejected ones included, by structure.',
    }),
    repairRounds: meter.createCounter('agent_repair_rounds', {
      description: 'Repair rounds sent back to the model.',
    }),
    violationsBlocked: meter.createCounter('validator_violations_blocked', {
      description: 'Problems the checks refused, one per problem, by rule.',
    }),
    runsStopped: meter.createCounter('agent_runs_stopped_by_limit', {
      description: 'Stages stopped by a limit: 12 tool calls, 90 s or 2 repair rounds.',
    }),
    modelCalls: meter.createCounter('model_calls', {
      description: 'Model call attempts, by outcome.',
    }),
    modelTokens: meter.createCounter('model_tokens', {
      description: 'Model tokens, by direction.',
    }),
    modelSpend: meter.createCounter('model_spend', {
      description: 'Model spend at the README list price, every input token at full price.',
      unit: 'USD',
    }),
    weatherUnavailable: meter.createCounter('weather_unavailable', {
      description: 'Requests answered 503 weather-unavailable, by stage.',
    }),
  };
}

let cache: { meter: Meter; instruments: ReturnType<typeof instruments> } | undefined;

/**
 * The instruments of the current meter provider. Taken on each use: a meter got before
 * startTelemetry runs (at import) would be the API's no-op for good.
 */
function m() {
  const meter = otelMetrics.getMeter('api');
  if (cache?.meter !== meter) cache = { meter, instruments: instruments(meter) };
  return cache.instruments;
}

export const metrics = {
  planRunStarted(): void {
    m().plansStarted.add(1);
  },
  planSaved(): void {
    m().plansSaved.add(1);
  },
  /** A run ended at build (with a draft or none) or failed in a stage; agent time over both. */
  planRunEnded(outcome: RunEnd, elapsedMs: number): void {
    m().planRunDuration.record(elapsedMs / 1000, { outcome });
  },
  /** `tool` is a known tool's name, or `unknown`. */
  toolCall(tool: string, structureOk: boolean): void {
    m().toolCalls.add(1, { tool, structure_ok: structureOk });
  },
  repairRound(stage: 'propose' | 'build'): void {
    m().repairRounds.add(1, { stage });
  },
  violationsBlocked(stage: 'propose' | 'build' | 'save', rules: readonly string[]): void {
    for (const rule of rules) m().violationsBlocked.add(1, { stage, rule });
  },
  runStopped(limit: StoppedBy): void {
    m().runsStopped.add(1, { limit: limit.replace('-', '_') });
  },
  modelCall(outcome: ModelCallOutcome, usage?: ModelUsage): void {
    const i = m();
    i.modelCalls.add(1, { outcome });
    if (!usage) return;
    i.modelTokens.add(usage.inputTokens, { direction: 'input' });
    i.modelTokens.add(usage.outputTokens, { direction: 'output' });
    i.modelSpend.add(modelCostUsd(usage));
  },
  weatherUnavailable(stage: 'propose' | 'build' | 'edit' | 'save'): void {
    m().weatherUnavailable.add(1, { stage });
  },
};
