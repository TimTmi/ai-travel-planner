import type { z } from 'zod';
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

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs until the code commit */
export function defineTool<S extends ToolArgs>(tool: AgentTool<S>): AgentTool {
  throw new Error('not implemented');
}

/** A failure the model is told about. Any other error from a handler is a bug and propagates. */
export class ToolError extends Error {
  override readonly name = 'ToolError';
}

export function toModelTool(tool: AgentTool): ModelTool {
  throw new Error('not implemented');
}

/** What the model is sent back (`content`), and what the run log records (`error` when not ok). */
export type ToolOutcome = { ok: true; content: string } | { ok: false; error: string };

export const CUT_BY_TIME_LIMIT = 'cut by the time limit';

export function dispatchToolCall(
  tools: readonly AgentTool[],
  call: ModelToolCall,
  session: AgentSession,
  signal: AbortSignal,
): Promise<ToolOutcome> {
  throw new Error('not implemented');
}
/* eslint-enable @typescript-eslint/no-unused-vars */
