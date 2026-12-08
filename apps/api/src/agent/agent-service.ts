import type { CostSummary, MemberLabel, PlanRequest, Schedule, Violation } from '../domain/types';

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

/** What the run has used so far. Stage 2 continues from stage 1's usage: the limits cover both. */
export interface AgentUsage {
  toolCalls: number;
  /** Time spent inside the agent, not the time the user took to confirm. */
  elapsedMs: number;
}

/** One tool call exactly as the model made it, rejected calls included (run log, tool-log.jsonl). */
export interface ToolCallRecord {
  seq: number;
  tool: string;
  args: unknown;
  ok: boolean;
  error?: string;
  durationMs: number;
}

export interface AgentTrace {
  toolCalls: ToolCallRecord[];
  /** Every prompt sent to the model, so the run log can be checked for names and emails. */
  prompts: string[];
  repairRounds: number;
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
