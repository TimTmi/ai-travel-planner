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

// Only the fields we read; anything else in the reply (reasoning_content, ids, …) is ignored.
const wireReply = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(
              z.object({
                id: z.string().min(1),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .nullish(),
        }),
        finish_reason: z.string().nullish(),
      }),
    )
    .min(1),
  usage: z.object({
    prompt_tokens: z.number().int().nonnegative(),
    completion_tokens: z.number().int().nonnegative(),
  }),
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

  async complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply> {
    // Outside the try: a request that cannot be serialised is our bug, not the service failing.
    const body = JSON.stringify(requestBody(request));
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(FIREWORKS_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.#apiKey}`,
          'content-type': 'application/json',
        },
        body,
        signal,
      });
      // Reading the body is part of the call: the signal can cut it too.
      text = await response.text();
    } catch (error) {
      if (signal.aborted) throw new ModelError('aborted', 'The model call was aborted');
      throw new ModelError('network', 'The model service did not answer', { cause: error });
    }

    if (!response.ok) {
      throw new ModelError('http', `The model service answered HTTP ${response.status}`, {
        status: response.status,
        providerDetail: response.status < 500 ? this.providerDetail(text) : undefined,
      });
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ModelError('bad-response', 'The model reply is not JSON');
    }
    return parseReply(json);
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

function parseReply(json: unknown): ModelReply {
  const parsed = wireReply.safeParse(json);
  if (!parsed.success) {
    // The path only: an issue's message or input could quote the reply, which can echo the prompt.
    const path = parsed.error.issues[0]?.path.join('.') ?? '';
    throw new ModelError('bad-response', `The model reply has an unexpected shape at "${path}"`);
  }
  const { choices, usage } = parsed.data;
  // `min(1)` above: the first choice is there.
  const { message, finish_reason } = choices[0]!;
  return {
    text: message.content ?? null,
    toolCalls: (message.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function.name,
      arguments: call.function.arguments,
    })),
    finishReason: finishReason(finish_reason),
    usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens },
  };
}

function finishReason(reason: string | null | undefined): ModelFinishReason {
  return reason && FINISH_REASONS.includes(reason) ? (reason as ModelFinishReason) : 'other';
}
