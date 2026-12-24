import type { CostSummary, MemberLabel, PlanRequest, Schedule, Violation } from '../domain/types';
import { ModelError } from '../model/model-client';
import type { ModelCallOutcome } from '../observability/metrics';
import type { WeatherError } from '../weather/weather-source';

// The seam between the agent (track A) and its two callers: the plan-run endpoints (track B, B7)
// and the agent command (T2.1). A run has two stages split by the user's first confirmation; nothing here shares a plan
// with the group: a Draft is only ever shown to its creator until they press Save.

/** Who the run is for. Always from the authenticated request, never from the model's arguments. */
export interface AgentSession {
  userId: string;
  groupId: string;
  runId: string;
}

export interface MemberScore {
  member: MemberLabel;
  /** 0–10 against the member's interests. */
  score: number;
  /** One sentence, based only on data the tools returned. */
  reason: string;
}

export interface Candidate {
  placeId: string;
  scores: MemberScore[];
}

export const TIMES_OF_DAY = ['morning', 'midday', 'afternoon', 'evening', 'night'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/** The frame of the day: which candidates go roughly when. */
export interface FrameSlot {
  date: string;
  timeOfDay: TimeOfDay;
  placeIds: string[];
}

export type AgentLimit = 'tool-calls' | 'repair-rounds' | 'time';

/** Set when a limit was reached: the result is the best draft so far, shown with a red warning. */
export interface AgentWarning {
  limit: AgentLimit;
  message: string;
}

/**
 * What the run has used so far, both stages: stage 2 continues from stage 1's usage, so the limits
 * (12 tool calls, 2 repair rounds, 90 s) cover the whole run. The run log stores these numbers.
 */
export interface AgentUsage {
  /** Tool calls made, rejected ones included: always the number of tool call records so far. */
  toolCalls: number;
  /** Repair rounds over the whole run, both stages (agent_runs.repair_rounds). */
  repairRounds: number;
  /** Time spent inside the agent, not the time the user took to confirm. */
  elapsedMs: number;
  /** Tokens over every model call that answered. A call cut by the time limit reports none. */
  inputTokens: number;
  outputTokens: number;
}

/** One tool call exactly as the model made it, rejected calls included (run log, tool-log.jsonl). */
export interface ToolCallRecord {
  seq: number;
  tool: string;
  /** The arguments exactly as the model wrote them: a JSON string, or text that is not JSON. */
  args: string;
  ok: boolean;
  error?: string;
  durationMs: number;
}

/**
 * One model call, as the run log keeps it: numbers and labels only, never a prompt or a reply. A
 * call cut after MODEL_SILENCE_MS of silence and sent again is two records, the first `retry`.
 */
export interface ModelCallRecord {
  stage: 'propose' | 'build';
  /** The repair rounds of the run before this call: 0 until the first answer is refused. */
  round: number;
  /** How long this one call took, cut calls included. */
  ms: number;
  /** When the first part of its streamed reply arrived; absent when nothing did. */
  firstDataMs?: number;
  /** As on the call's span: `retry` (silent for MODEL_SILENCE_MS), `timeout` (the deadline), `error`. */
  outcome: ModelCallOutcome;
  /** Only for a call that answered. */
  inputTokens?: number;
  outputTokens?: number;
  /** Only for a call that answered: the tool calls its reply asked for, 0 for an answer. */
  toolCalls?: number;
}

/** What one stage did. Its numbers count this stage only; AgentUsage counts the whole run. */
export interface AgentTrace {
  /** This stage's tool calls; `seq` continues across the run. */
  toolCalls: ToolCallRecord[];
  /** Every prompt sent to the model, so the run log can be checked for names and emails. */
  prompts: string[];
  /** Repair rounds in this stage only. The run's total is `AgentUsage.repairRounds`. */
  repairRounds: number;
  /**
   * The violations blocked: the problems of every answer the checks refused in this stage, one
   * entry per answer, as the check returned them (issues in stage 1, violations in stage 2). The
   * answer that ends the stage at a limit is included, though no repair round sends it back.
   */
  blocked: (string | Violation)[][];
  /** This stage's model calls, in order, each attempt its own record. */
  modelCalls: ModelCallRecord[];
}

export interface Proposal {
  /** 8–12 places, unless a limit cut the stage short (then `warning` is set). */
  candidates: Candidate[];
  frame: FrameSlot[];
  usage: AgentUsage;
  trace: AgentTrace;
  warning?: AgentWarning;
}

export interface BuildInput {
  request: PlanRequest;
  proposal: Pick<Proposal, 'candidates' | 'frame' | 'usage'>;
  /** Place ids the user pinned: each must be in the draft. */
  pins: string[];
  /** Place ids the user removed: none may be in the draft. */
  removals: string[];
}

export interface Draft {
  schedule: Schedule;
  /** Computed by code (compute_cost), never taken from the model. */
  cost: CostSummary;
  violations: Violation[];
  usage: AgentUsage;
  trace: AgentTrace;
  warning?: AgentWarning;
}

export interface AgentService {
  /** Stage 1: collect candidates, score them, propose 8–12 places and the frame of the day. */
  propose(session: AgentSession, request: PlanRequest): Promise<Proposal>;
  /** Stage 2, after the user's first confirmation: build, cost, validate, repair. */
  build(session: AgentSession, input: BuildInput): Promise<Draft>;
}

export const AGENT_SERVICE = Symbol('AgentService');

/**
 * A service the run needs failed during a stage: not a limit, so there is no draft and no warning.
 * Either the model service (`http`, `network` or `bad-response`), or the weather service on stage
 * 2's own read, without which rule 5 cannot be checked (A7; a tool's read failing is a ToolError
 * the model is told about). The time limit is never one of these, and any other error is a bug
 * that propagates as it is. Carries what the run used and did so far, so the run can still be
 * logged in full. Callers tell the two apart by the class of `cause`.
 */
export class AgentFailure extends Error {
  override readonly name = 'AgentFailure';
  declare readonly cause: ModelError | WeatherError;

  constructor(
    readonly stage: 'propose' | 'build',
    /** The whole run so far: stage 2's includes stage 1's. */
    readonly usage: AgentUsage,
    /** This stage's trace, as on Proposal and Draft: stage 1's was logged when stage 1 ended. */
    readonly trace: AgentTrace,
    /**
     * Whether trying again later may work: no answer, an answer we could not read, or an HTTP
     * 408, 429 or 5xx. Any other status (401, a request the service refused) is our own error.
     */
    readonly retryable: boolean,
    cause: ModelError | WeatherError,
  ) {
    super(
      cause instanceof ModelError
        ? `The model service failed during ${stage}: ${cause.kind}`
        : `The weather service failed during ${stage}`,
      { cause },
    );
  }
}
