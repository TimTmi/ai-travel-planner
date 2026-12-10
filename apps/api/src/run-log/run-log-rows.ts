import type { AgentTrace, AgentUsage, AgentWarning } from '../agent/agent-service';
import type { Violation } from '../domain/types';

// The run log (A8) as pure data: what RunLogService writes for one stage of a run, from what the
// agent returned (a Proposal, a Draft or an AgentFailure) and what the run already holds. Records
// are kept exactly as the trace has them: the raw arguments, rejected calls with their error, and
// every prompt as sent. Nothing here reads a name or an email: the trace has none to give.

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
      tool: call.tool,
      args: call.args,
      ok: call.ok,
      error: call.error ?? null,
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
        ...trace.blocked.map((problems) => ({ stage, problems: [...problems] })),
      ],
    },
  };
}
