import type { AgentTrace, AgentUsage, AgentWarning } from '../agent/agent-service';
import type { Violation } from '../domain/types';

// The run log (A8) as pure data: what RunLogService writes for one stage of a run, from what the
// agent returned (a Proposal, a Draft or an AgentFailure) and what the run already holds. Records
// are kept exactly as the trace has them: the raw arguments, rejected calls with their error, and
// every prompt as sent. Nothing here reads a name or an email: the trace has none to give.
// One exception to "exactly": PostgreSQL refuses U+0000 in text and in jsonb, so a NUL the model
// wrote is stored as the six characters \u0000 (see noNul).

export type RunStage = 'propose' | 'build';

/** agent_runs.warning: each stage's warning, set when that stage reached a limit. */
export interface StageWarnings {
  propose?: AgentWarning;
  build?: AgentWarning;
}

/** One entry of agent_runs.violations_blocked: the problems of one answer the checks refused. */
export interface BlockedAnswer {
  stage: RunStage;
  problems: (string | Violation)[];
}

/** What a stage returned. A Proposal, a Draft and an AgentFailure all fit. */
export interface StageLog {
  /** The whole run so far: the run's counters are set to it, never added to. */
  usage: AgentUsage;
  /** This stage's records only. */
  trace: AgentTrace;
  warning?: AgentWarning;
}

/** What the run already holds, read with the run's row locked. */
export interface StoredRun {
  /** The run's counters (agent_runs), the usage of every stage logged so far. */
  usage: AgentUsage;
  /** The highest model_prompts.seq of the run, 0 when it has none. */
  lastPromptSeq: number;
  warning: StageWarnings | null;
  violationsBlocked: BlockedAnswer[];
}

export interface RunLogRows {
  prompts: { runId: string; seq: number; content: string }[];
  toolCalls: {
    runId: string;
    seq: number;
    tool: string;
    /** As the model wrote it, JSON or not. */
    args: string;
    ok: boolean;
    error: string | null;
    durationMs: number;
  }[];
  run: {
    toolCalls: number;
    repairRounds: number;
    durationMs: number;
    inputTokens: number;
    outputTokens: number;
    warning: StageWarnings | null;
    violationsBlocked: BlockedAnswer[];
  };
}

export function runLogRows(
  runId: string,
  stage: RunStage,
  outcome: StageLog,
  stored: StoredRun,
): RunLogRows {
  const { usage, trace, warning } = outcome;
  const gaps = usageGaps(stored.usage, usage, trace);
  if (gaps.length > 0) {
    throw new Error(
      `The ${stage} stage does not continue the run’s stored usage: ${gaps.join('; ')}`,
    );
  }
  return {
    prompts: trace.prompts.map((content, i) => ({
      runId,
      seq: stored.lastPromptSeq + i + 1,
      content,
    })),
    // Tool calls keep the seq the loop gave them: it already continues across the run.
    toolCalls: trace.toolCalls.map((call) => ({
      runId,
      seq: call.seq,
      tool: noNul(call.tool),
      args: noNul(call.args),
      ok: call.ok,
      error: call.error === undefined ? null : noNul(call.error),
      durationMs: call.durationMs,
    })),
    run: {
      toolCalls: usage.toolCalls,
      repairRounds: usage.repairRounds,
      durationMs: usage.elapsedMs,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      warning: warning ? { ...stored.warning, [stage]: warning } : stored.warning,
      violationsBlocked: [
        ...stored.violationsBlocked,
        ...trace.blocked.map((problems) => ({
          stage,
          problems: problems.map((p) =>
            typeof p === 'string' ? noNul(p) : { ...p, detail: noNul(p.detail) },
          ),
        })),
      ],
    },
  };
}

/**
 * Why a stage's usage cannot follow what the run has stored, or nothing when it can. Usage covers
 * the whole run, so a stage started from stale counts (a retry built from the proposal's usage, not
 * the run's) would set the counters back and lose the failed attempt. Tool calls and repair rounds
 * must add up exactly: every answer the model gives either makes a tool call, earns a repair round
 * or ends the stage, so stale usage that lost an answer's tokens is refused here too. Time and
 * tokens can only be checked not to go back: a failed attempt that got no answer adds time alone.
 */
function usageGaps(stored: AgentUsage, usage: AgentUsage, trace: AgentTrace): string[] {
  const gaps: string[] = [];
  const counts = [
    ['tool calls', usage.toolCalls, stored.toolCalls, trace.toolCalls.length],
    ['repair rounds', usage.repairRounds, stored.repairRounds, trace.repairRounds],
  ] as const;
  for (const [name, got, before, added] of counts) {
    if (got !== before + added) {
      gaps.push(`${name} ${got}, expected ${before} stored + ${added} in this stage`);
    }
  }
  for (const key of ['elapsedMs', 'inputTokens', 'outputTokens'] as const) {
    if (usage[key] < stored[key]) {
      gaps.push(`${key} ${usage[key]} is below the stored ${stored[key]}`);
    }
  }
  return gaps;
}

/**
 * Text the model wrote, with each NUL as the six characters \u0000, which PostgreSQL accepts in
 * text and jsonb: one NUL would otherwise fail the insert and the caller's stage change with it.
 * The only text it cannot tell apart is a \u0000 the model wrote as those six characters itself.
 * Prompts need none of this: they are JSON, which writes a NUL that way already. A violation's
 * rule and member come from fixed sets, so only its detail can carry the model's text.
 */
function noNul(text: string): string {
  return text.replaceAll('\u0000', '\\u0000');
}
