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

/** Fireworks' OpenAI-compatible chat completions endpoint. */
export const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';

/** The part of `fetch` the client uses. Tests pass a fake one, so no test reaches Fireworks. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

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

const FINISH_REASONS: readonly string[] = ['stop', 'tool_calls', 'length'];

export class FireworksModelClient implements ModelClient {
  private readonly apiKey: string;
  private readonly fetch: Fetch;

  constructor(options: { apiKey: string; fetch: Fetch }) {
    if (!options.apiKey) throw new Error('FireworksModelClient needs an API key');
    this.apiKey = options.apiKey;
    this.fetch = options.fetch;
  }

  async complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply> {
    const response = await this.fetch(FIREWORKS_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(requestBody(request)),
      signal,
    });
    const text = await response.text();

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ModelError('bad-response', 'The model reply is not JSON');
    }
    return parseReply(json);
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
