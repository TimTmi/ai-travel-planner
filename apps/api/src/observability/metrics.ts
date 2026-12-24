import { metrics as otelMetrics, type Meter } from '@opentelemetry/api';
import { AGENT_TOOL_NAMES } from '../agent/tools';
import { VIOLATION_RULES } from '../domain/types';
import type { ModelUsage } from '../model/model-client';
import { modelCostUsd } from '../model/price';

// The metrics behind the PA#5 dashboard (A1b) and the D16 SLO, recorded where the agent loop and
// the plan-run endpoints already count for the run log. Exported over OTLP to Grafana's
// Prometheus, which adds `_total` to counters and the unit to names (plan_run_duration_seconds).
// Every attribute is from a fixed set: no id, no user, nothing the model wrote.
// Plan sessions (D19, criterion 4) are counted by mode when they open and when Save closes them;
// their times are read from the plan_session.* log lines, which carry both server timestamps.

/** D16: a good run returns a draft within 60 s of agent time. */
export const SLO_SECONDS = 60;
/** Plan time for p50/p90, with a boundary at the SLO's 60 s. */
export const PLAN_RUN_BUCKETS_S = [5, 10, 20, 30, 45, SLO_SECONDS, 75, 90, 120];

const RUN_ENDS = ['draft', 'no_draft', 'failed'] as const;
export type RunEnd = (typeof RUN_ENDS)[number];
const MODEL_CALL_OUTCOMES = ['ok', 'retry', 'timeout', 'error'] as const;
export type ModelCallOutcome = (typeof MODEL_CALL_OUTCOMES)[number];
export type StoppedBy = 'tool-calls' | 'repair-rounds' | 'time';
const LIMITS = ['tool_calls', 'repair_rounds', 'time'] as const;
const REPAIR_STAGES = ['propose', 'build'] as const;
const CHECK_STAGES = ['propose', 'build', 'save'] as const;
const WEATHER_STAGES = ['propose', 'build', 'edit', 'save'] as const;
const PLAN_SESSION_MODES = ['agent', 'manual'] as const;
export type PlanSessionMode = (typeof PLAN_SESSION_MODES)[number];
const PLAN_SESSION_EVENTS = ['opened', 'saved'] as const;

function instruments(meter: Meter) {
  return {
    plansStarted: meter.createCounter('plan_runs_started', {
      description: 'Plan runs started (POST /v1/groups/{groupId}/plan-runs).',
    }),
    plansSaved: meter.createCounter('plans_saved', {
      description: 'Plans that became SAVED.',
    }),
    planSessions: meter.createCounter('plan_sessions', {
      description: 'Plan sessions (D19), by mode, when opened and when Save closed them.',
    }),
    planRunDuration: meter.createHistogram('plan_run_duration', {
      description:
        'Agent time of a run over both stages (agent_runs.duration_ms), by how it ended.',
      unit: 's',
      advice: { explicitBucketBoundaries: PLAN_RUN_BUCKETS_S },
    }),
    // The D16 SLO counts runs here, not in the histogram's buckets: a counter series can start
    // at 0 (startAtZero), so increase() also counts the first run after a deploy or a wake.
    planRunsEnded: meter.createCounter('plan_runs_ended', {
      description: 'Plan runs ended, by how, and whether within the 60 s of agent time of the SLO.',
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
  /**
   * Starts every counter series of a fixed label set at 0, once, when export starts. A series
   * Prometheus first sees at 1 has no earlier sample, so increase() reads its first event as 0:
   * after each Render restart, the one model error or limit an alert waits for would not count.
   * Histograms cannot be started this way (a record is an observation).
   */
  startAtZero(): void {
    const i = m();
    i.plansStarted.add(0);
    i.plansSaved.add(0);
    for (const mode of PLAN_SESSION_MODES) {
      for (const event of PLAN_SESSION_EVENTS) i.planSessions.add(0, { mode, event });
    }
    for (const outcome of RUN_ENDS) {
      for (const withinSlo of [true, false])
        i.planRunsEnded.add(0, { outcome, within_slo: withinSlo });
    }
    for (const tool of [...AGENT_TOOL_NAMES, 'unknown']) {
      for (const structureOk of [true, false])
        i.toolCalls.add(0, { tool, structure_ok: structureOk });
    }
    for (const stage of REPAIR_STAGES) i.repairRounds.add(0, { stage });
    for (const stage of CHECK_STAGES) {
      for (const rule of [...VIOLATION_RULES, 'proposal'])
        i.violationsBlocked.add(0, { stage, rule });
    }
    for (const limit of LIMITS) i.runsStopped.add(0, { limit });
    for (const outcome of MODEL_CALL_OUTCOMES) i.modelCalls.add(0, { outcome });
    for (const direction of ['input', 'output']) i.modelTokens.add(0, { direction });
    i.modelSpend.add(0);
    for (const stage of WEATHER_STAGES) i.weatherUnavailable.add(0, { stage });
  },
  planRunStarted(): void {
    m().plansStarted.add(1);
  },
  planSaved(): void {
    m().plansSaved.add(1);
  },
  planSession(mode: PlanSessionMode, event: (typeof PLAN_SESSION_EVENTS)[number]): void {
    m().planSessions.add(1, { mode, event });
  },
  /** A run ended at build (with a draft or none) or failed in a stage; agent time over both. */
  planRunEnded(outcome: RunEnd, elapsedMs: number): void {
    const i = m();
    i.planRunDuration.record(elapsedMs / 1000, { outcome });
    i.planRunsEnded.add(1, { outcome, within_slo: elapsedMs <= SLO_SECONDS * 1000 });
  },
  /** `tool` is a known tool's name, or `unknown`. */
  toolCall(tool: string, structureOk: boolean): void {
    m().toolCalls.add(1, { tool, structure_ok: structureOk });
  },
  repairRound(stage: (typeof REPAIR_STAGES)[number]): void {
    m().repairRounds.add(1, { stage });
  },
  violationsBlocked(stage: (typeof CHECK_STAGES)[number], rules: readonly string[]): void {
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
  weatherUnavailable(stage: (typeof WEATHER_STAGES)[number]): void {
    m().weatherUnavailable.add(1, { stage });
  },
};
