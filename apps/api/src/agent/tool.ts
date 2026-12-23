import { z } from 'zod';
import type { PlanRequest } from '../domain/types';
import type { ModelTool, ModelToolCall } from '../model/model-client';
import type { AgentSession } from './agent-service';

// The seam between the agent loop (A5) and its tools (A6). A tool is a strict zod schema of its
// arguments and a handler. The handler gets the run's session and request from the caller, never
// from the model: no schema has a user, group or run field, and a strict schema refuses any key it
// does not name, `userId` included.

/** What the caller knows about the run, given to every handler. Never from the model. */
export interface ToolContext {
  session: AgentSession;
  /** The run's request: member labels, caps and interests, dates, hours, the group total. */
  request: PlanRequest;
  /** Stage 2 only: the places the user pinned and removed. Empty in stage 1. */
  pins: readonly string[];
  removals: readonly string[];
  /** Stage 2 only: the proposal's candidates the user kept (none removed), in its order. */
  candidates: readonly string[];
}

/** The arguments of a tool: a strict zod object (defineTool refuses any other). */
export type ToolArgs = z.ZodObject;

export interface AgentTool<S extends ToolArgs = ToolArgs> {
  name: string;
  description: string;
  args: S;
  /**
   * Returns what the model is sent: a plain JSON value, money as a number (JSON.stringify cannot
   * write a BigInt, and that bug would end the run). Throws ToolError for a failure the model
   * should hear about (no such place). `signal` is the run's deadline, for a handler that waits on
   * I/O.
   */
  run(args: z.output<S>, ctx: ToolContext, signal: AbortSignal): unknown;
}

/**
 * Keeps the handler's argument type tied to the schema, and refuses, when the tool is defined so
 * that it never loads:
 * - an object anywhere in the arguments that lets unknown keys through (a plain z.object). zod's
 *   types cannot tell it from z.strictObject, its JSON Schema tells the model it is strict all the
 *   same, and parsing would silently drop a `userId` instead of refusing it;
 * - arguments JSON Schema cannot describe (a transform), which could never be sent to the model.
 */
export function defineTool<S extends ToolArgs>(tool: AgentTool<S>): AgentTool {
  const loose: string[] = [];
  try {
    z.toJSONSchema(tool.args, {
      // Called for every schema inside the arguments. A strict object's catchall is z.never(); a
      // plain one has none, a loose one z.unknown().
      override: ({ zodSchema, path }) => {
        const def = zodSchema._zod.def;
        if (def.type !== 'object') return;
        if ((def as z.core.$ZodObjectDef).catchall?._zod.def.type !== 'never') {
          loose.push(path.join('.') || '(root)');
        }
      },
    });
  } catch (error) {
    throw new Error(`Tool ${tool.name}: its arguments cannot be written as JSON Schema`, {
      cause: error,
    });
  }
  if (loose.length > 0) {
    throw new Error(
      `Tool ${tool.name}: its arguments must be a z.strictObject, objects inside them included; ` +
        `not strict: ${loose.join(', ')}`,
    );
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

const UNKNOWN_TOOL = 'unknown tool "';
const NOT_JSON = 'the arguments are not JSON';
const INVALID_ARGUMENTS = 'invalid arguments: ';

/**
 * A failed call's error as a short code for traces and metrics, never the message itself (it can
 * quote what the model wrote). The first three are calls whose structure was wrong.
 */
export type ToolErrorCode =
  'unknown-tool' | 'not-json' | 'invalid-arguments' | 'time-limit' | 'tool-error';

export function toolErrorCode(error: string): ToolErrorCode {
  if (error.startsWith(UNKNOWN_TOOL)) return 'unknown-tool';
  if (error === NOT_JSON) return 'not-json';
  if (error.startsWith(INVALID_ARGUMENTS)) return 'invalid-arguments';
  if (error === CUT_BY_TIME_LIMIT) return 'time-limit';
  return 'tool-error';
}

/** Whether a call was well formed: a known tool, JSON arguments that pass its schema. */
export function structureOk(code: ToolErrorCode | undefined): boolean {
  return code !== 'unknown-tool' && code !== 'not-json' && code !== 'invalid-arguments';
}

/**
 * Runs one tool call as the model made it: find the tool, parse the raw arguments, check them,
 * run the handler. Each failure is a tool error for the model, and the handler never runs on bad
 * arguments. A handler still running when `signal` fires is left behind, cut by the time limit.
 */
export async function dispatchToolCall(
  tools: readonly AgentTool[],
  call: ModelToolCall,
  ctx: ToolContext,
  signal: AbortSignal,
): Promise<ToolOutcome> {
  const tool = tools.find((t) => t.name === call.name);
  if (!tool) {
    const names = tools.map((t) => t.name).join(', ') || 'none';
    return { ok: false, error: `${UNKNOWN_TOOL}${call.name}"; the tools are: ${names}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(call.arguments);
  } catch {
    return { ok: false, error: NOT_JSON };
  }
  const args = tool.args.safeParse(raw);
  if (!args.success) {
    const issues = args.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    return { ok: false, error: `${INVALID_ARGUMENTS}${issues.join('; ')}` };
  }
  if (signal.aborted) return { ok: false, error: CUT_BY_TIME_LIMIT };
  const work = Promise.resolve().then(() => tool.run(args.data, ctx, signal));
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
