import { z } from 'zod';
import { requireEnv } from '../env';
import {
  ModelError,
  type ModelClient,
  type ModelFinishReason,
  type ModelMessage,
  type ModelReply,
  type ModelRequest,
} from './model-client';

/** The one place the model is named. */
export const MODEL_ID = 'accounts/fireworks/models/glm-5p3-flash';

/**
 * How much the model reasons before it answers, the one generation setting sent. A9's smoke run
 * (AI-LOG) found about 80% of the output was hidden reasoning, at 140–215 tokens a second, and the
 * 90 s limit cut stage 2's answer in both runs. `low` is the lowest value we know of for this
 * model (low, high, max); a value or name Fireworks refuses shows in the 400's providerDetail.
 */
export const REASONING_EFFORT = 'low';

/** Fireworks' OpenAI-compatible chat completions endpoint. */
export const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';

/** The part of `fetch` the client uses. Tests pass a fake one, so no test reaches Fireworks. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** How much of the provider's explanation of a 4xx is kept. */
const DETAIL_LENGTH = 300;

// One streamed chunk, only the fields we read; anything else (reasoning_content, ids, …) is
// ignored. A tool call comes in pieces keyed by `index`: the first has its id and name, the rest
// add to its arguments. The token usage comes in a chunk of its own at the end.
const wireChunk = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullish(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number().int().nonnegative(),
                  id: z.string().nullish(),
                  function: z
                    .object({ name: z.string().nullish(), arguments: z.string().nullish() })
                    .nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
        finish_reason: z.string().nullish(),
      }),
    )
    .nullish(),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative(),
      completion_tokens: z.number().int().nonnegative(),
    })
    .nullish(),
});

const wireError = z.object({ error: z.object({ message: z.string() }) });

const FINISH_REASONS: readonly string[] = ['stop', 'tool_calls', 'length'];

export class FireworksModelClient implements ModelClient {
  readonly modelId = MODEL_ID;
  // Private fields, not TypeScript `private`: they stay out of JSON.stringify and util.inspect, so
  // logging the client (or anything holding it) never prints the key.
  readonly #apiKey: string;
  readonly #fetch: Fetch;

  constructor(options: { apiKey: string; fetch: Fetch }) {
    // fetch trims the header it sends, so the key is trimmed here too, or a key echoed by the
    // provider would escape the redaction. Anything else outside visible ASCII would make fetch
    // throw an error that quotes the header; the message here never quotes the key.
    const apiKey = options.apiKey.trim();
    if (!/^[\x21-\x7E]+$/.test(apiKey)) {
      throw new Error('FireworksModelClient needs an API key of visible ASCII characters');
    }
    this.#apiKey = apiKey;
    this.#fetch = options.fetch;
  }

  /**
   * Streams the reply (`stream: true`) and joins it into one ModelReply. `onData` is called each
   * time bytes arrive, so the caller can tell a call that has gone silent from one still writing.
   */
  async complete(
    request: ModelRequest,
    signal: AbortSignal,
    onData?: () => void,
  ): Promise<ModelReply> {
    // Outside the try: a request that cannot be serialised is our bug, not the service failing.
    const body = JSON.stringify(requestBody(request));
    try {
      const response = await this.#fetch(FIREWORKS_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.#apiKey}`,
          'content-type': 'application/json',
        },
        body,
        signal,
      });
      if (!response.ok) {
        // Reading the body is part of the call: the signal can cut it too.
        const text = await response.text();
        throw new ModelError('http', `The model service answered HTTP ${response.status}`, {
          status: response.status,
          providerDetail: response.status < 500 ? this.providerDetail(text) : undefined,
        });
      }
      return await readStream(response, onData);
    } catch (error) {
      if (error instanceof ModelError) throw error;
      if (signal.aborted) throw new ModelError('aborted', 'The model call was aborted');
      throw new ModelError('network', 'The model service did not answer', { cause: error });
    }
  }

  /** The provider's `error.message`, without the key, then cut short (in that order, so no part of the key survives the cut). */
  private providerDetail(text: string): string | undefined {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return undefined;
    }
    const parsed = wireError.safeParse(json);
    if (!parsed.success) return undefined;
    return parsed.data.error.message.split(this.#apiKey).join('[redacted]').slice(0, DETAIL_LENGTH);
  }
}

/** The client the app uses. The key is read when this is called, never when the module loads. */
export function fireworksFromEnv(): FireworksModelClient {
  return new FireworksModelClient({
    apiKey: requireEnv('FIREWORKS_API_KEY'),
    fetch: (url, init) => fetch(url, init),
  });
}

function requestBody(request: ModelRequest) {
  return {
    model: MODEL_ID,
    messages: request.messages.map(wireMessage),
    reasoning_effort: REASONING_EFFORT,
    // Streamed, so a call that has gone silent can be told from one still writing (agent-loop.ts).
    // Fireworks ends the stream with a chunk of token usage by default.
    stream: true,
    // Some OpenAI-compatible servers reject an empty `tools` list, so none is sent.
    ...(request.tools.length > 0 && {
      tools: request.tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      })),
    }),
  };
}

function wireMessage(message: ModelMessage) {
  switch (message.role) {
    case 'system':
    case 'user':
      return { role: message.role, content: message.content };
    case 'assistant':
      return {
        role: 'assistant',
        content: message.content,
        ...(message.toolCalls.length > 0 && {
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: call.arguments },
          })),
        }),
      };
    case 'tool':
      return { role: 'tool', tool_call_id: message.toolCallId, content: message.content };
  }
}

/** Reads the server-sent events of a streamed reply, `data:` lines up to `[DONE]`, into one reply. */
async function readStream(response: Response, onData?: () => void): Promise<ModelReply> {
  const reply = new StreamedReply();
  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onData?.();
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        reply.line(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
    }
    reply.line(buffer + decoder.decode());
  }
  return reply.finish();
}

class StreamedReply {
  private text: string | null = null;
  private readonly calls = new Map<number, { id: string; name: string; arguments: string }>();
  private finishWire: string | undefined;
  private usage?: { inputTokens: number; outputTokens: number };

  /** One line of the stream: comments, blank lines and other fields are not data. */
  line(raw: string): void {
    const line = raw.trimEnd();
    if (!line.startsWith('data:')) return;
    const data = line.slice('data:'.length).trim();
    if (data === '[DONE]') return;
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      throw new ModelError('bad-response', 'A chunk of the model reply is not JSON');
    }
    const parsed = wireChunk.safeParse(json);
    if (!parsed.success) {
      // The path only: an issue's message or input could quote the reply, which can echo the prompt.
      const path = parsed.error.issues[0]?.path.join('.') ?? '';
      throw new ModelError('bad-response', `The model reply has an unexpected shape at "${path}"`);
    }
    const { choices, usage } = parsed.data;
    for (const choice of choices?.slice(0, 1) ?? []) {
      const delta = choice.delta;
      if (typeof delta?.content === 'string') this.text = (this.text ?? '') + delta.content;
      for (const piece of delta?.tool_calls ?? []) {
        const call = this.calls.get(piece.index) ?? { id: '', name: '', arguments: '' };
        call.id ||= piece.id ?? '';
        call.name ||= piece.function?.name ?? '';
        call.arguments += piece.function?.arguments ?? '';
        this.calls.set(piece.index, call);
      }
      if (choice.finish_reason) this.finishWire = choice.finish_reason;
    }
    if (usage) {
      this.usage = { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
    }
  }

  finish(): ModelReply {
    // The usage chunk is the last one: a stream without it was cut short.
    if (!this.usage) throw new ModelError('bad-response', 'The model reply has no token usage');
    const indexes = [...this.calls.keys()].sort((a, b) => a - b);
    const toolCalls = indexes.map((index, i) => {
      const call = this.calls.get(index)!;
      if (!call.id || !call.name) {
        throw new ModelError(
          'bad-response',
          `The model reply has an unexpected shape at "tool_calls.${i}"`,
        );
      }
      return call;
    });
    return {
      text: this.text,
      toolCalls,
      finishReason: finishReason(this.finishWire),
      usage: this.usage,
    };
  }
}

function finishReason(reason: string | null | undefined): ModelFinishReason {
  return reason && FINISH_REASONS.includes(reason) ? (reason as ModelFinishReason) : 'other';
}
