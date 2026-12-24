// The seam between the agent (A5) and the model it talks to. Two implementations: Fireworks
// (fireworks.ts) for the app and the agent command, and FakeModel (test/helpers/fake-model.ts), a
// script of replies for tests. Nothing here retries: the agent owns the budget of calls and time.

export interface ModelToolCall {
  /** Sent back with the tool's result, so the model can match the two. */
  id: string;
  name: string;
  /**
   * The raw string the model sent, never parsed here: the run log keeps it exactly as sent, and a
   * tool's zod schema turns bad JSON into a tool error for the model rather than a crash.
   */
  arguments: string;
}

export type ModelMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; toolCalls: ModelToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };

export interface ModelTool {
  name: string;
  description: string;
  /** JSON Schema of the arguments (A6 derives it from the tool's zod schema). */
  parameters: Record<string, unknown>;
}

export interface ModelRequest {
  messages: ModelMessage[];
  tools: ModelTool[];
}

/** Any finish reason other than the first three is `other`. Decide by `toolCalls`, not by this. */
export type ModelFinishReason = 'stop' | 'tool_calls' | 'length' | 'other';

/** Tokens of one call: the cost of a plan is computed from them. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ModelReply {
  text: string | null;
  toolCalls: ModelToolCall[];
  finishReason: ModelFinishReason;
  usage: ModelUsage;
}

export interface ModelClient {
  /** The model's id, as traces and the spend metric name it. */
  readonly modelId: string;
  /**
   * One chat completion. Rejects with a ModelError: `aborted` as soon as `signal` fires, even in
   * the middle of the call, which is how the agent's 90 s limit cuts a call in flight. `onData`,
   * when given, is called each time part of the reply arrives (agent-loop.ts cuts a silent call).
   */
  complete(request: ModelRequest, signal: AbortSignal, onData?: () => void): Promise<ModelReply>;
}

export const MODEL_CLIENT = Symbol('ModelClient');

/**
 * - `aborted`: the caller's signal fired (the agent's time ran out).
 * - `http`: the model service answered with an error status (`status`).
 * - `network`: no answer at all.
 * - `bad-response`: an answer that is not JSON, or not the expected shape.
 */
export type ModelErrorKind = 'aborted' | 'http' | 'network' | 'bad-response';

/**
 * The only error a ModelClient rejects with. Its message never holds the key, a header, the
 * response body or the prompt. `providerDetail` is the provider's own explanation of a 4xx, cut
 * short and with the key removed, kept apart from the message.
 */
export class ModelError extends Error {
  override readonly name = 'ModelError';
  readonly status?: number;
  readonly providerDetail?: string;

  constructor(
    readonly kind: ModelErrorKind,
    message: string,
    options: { status?: number; providerDetail?: string; cause?: unknown } = {},
  ) {
    // Only a real cause: `{ cause: undefined }` would add an empty `cause` to every error.
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.status = options.status;
    this.providerDetail = options.providerDetail;
  }
}
