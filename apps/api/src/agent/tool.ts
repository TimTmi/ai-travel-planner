import { z } from 'zod';
import type { ModelTool, ModelToolCall } from '../model/model-client';
import type { AgentSession } from './agent-service';

// The seam between the agent loop (A5) and its tools (A6). A tool is a strict zod schema of its
// arguments and a handler. The handler gets the run's session from the caller, never from the
// model: no schema has a user, group or run field, and a strict schema refuses any key it does not
// name, `userId` included.

/** The arguments of a tool: a strict zod object (defineTool refuses any other). */
export type ToolArgs = z.ZodObject;

export interface AgentTool<S extends ToolArgs = ToolArgs> {
  name: string;
  description: string;
  args: S;
  /**
   * Returns what the model is sent, as JSON. Throws ToolError for a failure the model should hear
   * about (no such place). `signal` is the run's deadline, for a handler that waits on I/O.
   */
  run(args: z.output<S>, session: AgentSession, signal: AbortSignal): unknown;
}

/**
 * Keeps the handler's argument type tied to the schema. Throws when the schema lets unknown keys
 * through (a plain z.object): zod's types cannot tell it from z.strictObject, so this is checked
 * when the tool is defined, and a tool with a loose schema never loads.
 */
export function defineTool<S extends ToolArgs>(tool: AgentTool<S>): AgentTool {
  // A strict object's catchall is z.never(); a plain one has none, a loose one z.unknown().
  if (tool.args.def.catchall?._zod.def.type !== 'never') {
    throw new Error(`Tool ${tool.name}: its arguments must be a z.strictObject`);
  }
  return tool;
}

/** A failure the model is told about. Any other error from a handler is a bug and propagates. */
export class ToolError extends Error {
  override readonly name = 'ToolError';
}

export function toModelTool(tool: AgentTool): ModelTool {
  return {
    name: tool.name,
    description: tool.description,
    parameters: z.toJSONSchema(tool.args),
  };
}

/** What the model is sent back (`content`), and what the run log records (`error` when not ok). */
export type ToolOutcome = { ok: true; content: string } | { ok: false; error: string };

export const CUT_BY_TIME_LIMIT = 'cut by the time limit';

/**
 * Runs one tool call as the model made it: find the tool, parse the raw arguments, check them,
 * run the handler. Each failure is a tool error for the model, and the handler never runs on bad
 * arguments. A handler still running when `signal` fires is left behind, cut by the time limit.
 */
export async function dispatchToolCall(
  tools: readonly AgentTool[],
  call: ModelToolCall,
  session: AgentSession,
  signal: AbortSignal,
): Promise<ToolOutcome> {
  const tool = tools.find((t) => t.name === call.name);
  if (!tool) {
    const names = tools.map((t) => t.name).join(', ') || 'none';
    return { ok: false, error: `unknown tool "${call.name}"; the tools are: ${names}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(call.arguments);
  } catch {
    return { ok: false, error: 'the arguments are not JSON' };
  }
  const args = tool.args.safeParse(raw);
  if (!args.success) {
    const issues = args.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    return { ok: false, error: `invalid arguments: ${issues.join('; ')}` };
  }
  if (signal.aborted) return { ok: false, error: CUT_BY_TIME_LIMIT };
  const work = Promise.resolve().then(() => tool.run(args.data, session, signal));
  try {
    const result = await untilAborted(work, signal);
    if (result === CUT) return { ok: false, error: CUT_BY_TIME_LIMIT };
    return { ok: true, content: JSON.stringify(result) ?? 'null' };
  } catch (error) {
    if (error instanceof ToolError) return { ok: false, error: error.message };
    throw error;
  }
}

export const CUT = Symbol('cut');

/** `work`'s result, or CUT as soon as `signal` fires. A late rejection of `work` is handled. */
export function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | typeof CUT> {
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(CUT);
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
