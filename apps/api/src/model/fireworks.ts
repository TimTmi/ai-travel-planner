import type { ModelClient, ModelReply, ModelRequest } from './model-client';

/** The one place the model is named. */
export const MODEL_ID = 'accounts/fireworks/models/glm-5p3-flash';

/** Fireworks' OpenAI-compatible chat completions endpoint. */
export const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';

/** The part of `fetch` the client uses. Tests pass a fake one, so no test reaches Fireworks. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export class FireworksModelClient implements ModelClient {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(options: { apiKey: string; fetch: Fetch }) {}

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply> {
    return Promise.reject(new Error('not implemented'));
  }
}

/** The client the app uses. The key is read when this is called, never when the module loads. */
export function fireworksFromEnv(): FireworksModelClient {
  throw new Error('not implemented');
}
