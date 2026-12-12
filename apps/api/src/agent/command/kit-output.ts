import { toPlanStops, type PlanStopsJson } from '../../domain/plan-stops.schema';
import type { CostSummary, MemberLabel, Schedule } from '../../domain/types';
import type { AgentUsage, ToolCallRecord } from '../agent-service';

// What the agent command writes for one request (T2.1), in the eval kit's formats
// (eval/README.md, "Plans (output)" and "Tool-call log (output)").

/** One line of plans.jsonl. */
export interface KitPlan {
  requestId: string;
  stops: PlanStopsJson['stops'];
  perPersonCost: Record<string, number>;
  toolCalls: number;
  seconds: number;
}

/** One line of tool-log.jsonl. */
export interface KitToolCall {
  requestId: string;
  seq: number;
  tool: string;
  /** The arguments' value when the model wrote JSON, else the text it wrote. */
  args: unknown;
}

/**
 * One tool call as the model made it, rejected calls included: the eval scores the structure of
 * what the model sent, so nothing our tools did with it is written. Arguments that are not JSON
 * stay the string they were, which the eval counts as a wrong call.
 */
export function toolLogLine(requestId: string, record: ToolCallRecord): KitToolCall {
  let args: unknown = record.args;
  try {
    args = JSON.parse(record.args);
  } catch {
    // Not JSON: written as the model sent it.
  }
  return { requestId, seq: record.seq, tool: record.tool, args };
}

export interface KitPlanInput {
  requestId: string;
  /** The request's member ids: `memberIds[i]` is our label `m{i+1}`. */
  memberIds: readonly string[];
  schedule: Schedule;
  /** computeCost of `schedule`, never the model's figures. */
  cost: CostSummary;
  /** The run's tool call records, the same ones written to tool-log.jsonl. */
  records: readonly ToolCallRecord[];
  /** The run's usage after its last stage. */
  usage: AgentUsage;
}

/**
 * The plan line in the request's member ids. `toolCalls` counts the records written to the tool
 * log (the eval's TOOL_COUNT_MISMATCH compares the two), which must be the run's own count;
 * `seconds` is the run's time, both stages, as measured.
 */
export function kitPlan(input: KitPlanInput): KitPlan {
  const { requestId, memberIds, schedule, cost, records, usage } = input;
  if (records.length !== usage.toolCalls) {
    throw new Error(
      `${requestId}: ${records.length} tool call records, but the run counted ${usage.toolCalls}`,
    );
  }
  const labels = memberIds.map((_, i): MemberLabel => `m${i + 1}`);
  const idOf = (label: string) => memberIds[labels.indexOf(label as MemberLabel)]!;
  const stops = toPlanStops(schedule, labels).map((stop) => ({
    ...stop,
    items: stop.items.map((entry) => (entry.for ? { ...entry, for: entry.for.map(idOf) } : entry)),
  }));
  return {
    requestId,
    stops,
    perPersonCost: Object.fromEntries(
      labels.map((label, i) => [memberIds[i]!, cost.perMemberVnd[label] ?? 0]),
    ),
    toolCalls: records.length,
    seconds: usage.elapsedMs / 1000,
  };
}
