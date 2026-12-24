import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIREWORKS_URL, FireworksModelClient, MODEL_ID, fireworksFromEnv } from './fireworks';
import { ModelError, type ModelReply, type ModelRequest, type ModelTool } from './model-client';

// Every client here gets a fake fetch: no test reaches Fireworks. The unit-test setup
// (test/helpers/no-network.ts) also makes the global fetch fail, which "the key and the network" checks.

// Low entropy on purpose: a made-up key that secret scanners do not take for a real one.
const KEY = 'test-key-test-key-test-key';
/** Stands for prompt text: no error message may repeat it. */
const PROMPT = 'PROMPT-TEXT-m1-likes-history';

interface Sent {
  url: string;
  init: RequestInit;
}

function client(respond: (init: RequestInit) => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const model = new FireworksModelClient({
    apiKey: KEY,
    fetch: (url, init) => {
      sent.push({ url, init });
      return Promise.resolve(respond(init));
    },
  });
  return { model, sent };
}

const live = () => new AbortController().signal;

function ask(content = PROMPT): ModelRequest {
  return { messages: [{ role: 'user', content }], tools: [] };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A chat completion as Fireworks sends it, with one choice. */
function completion(
  message: Record<string, unknown>,
  finishReason: string | null = 'stop',
): Record<string, unknown> {
  return {
    id: 'cmpl-1',
    object: 'chat.completion',
    created: 1765238400,
    model: MODEL_ID,
    choices: [
      { index: 0, message: { role: 'assistant', ...message }, finish_reason: finishReason },
    ],
    usage: { prompt_tokens: 812, completion_tokens: 64, total_tokens: 876 },
  };
}

/** One server-sent event of a stream, as Fireworks frames it. */
const event = (chunk: unknown) => `data: ${JSON.stringify(chunk)}\n\n`;

/** A streamed reply from its events, each event one read of the body. */
function stream(events: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(e));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}

/**
 * A completion as Fireworks streams it (the live probe of PA#5, AI-LOG): the message's fields in a
 * first delta, each tool call in a delta of its own keyed by `index`, the finish reason in its own
 * chunk, then the usage in a last chunk with no choice, and `[DONE]`.
 */
function sse(completed: Record<string, unknown>): Response {
  const { choices, usage, ...top } = completed;
  const first = (choices as Record<string, unknown>[] | undefined)?.[0] ?? {};
  const { tool_calls: calls, ...fields } = (first.message ?? {}) as Record<string, unknown>;
  const chunk = (delta: unknown, finish: unknown = null) => ({
    ...top,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  return stream([
    event(chunk(fields)),
    ...((calls as unknown[] | undefined) ?? []).map((call, index) =>
      event(chunk({ tool_calls: [{ index, ...(call as object) }] })),
    ),
    event(chunk({}, first.finish_reason ?? null)),
    ...(usage === undefined ? [] : [event({ ...top, choices: [], usage })]),
    'data: [DONE]\n\n',
  ]);
}

function toolCall(id: string, name: string, args: unknown) {
  return { id, type: 'function', function: { name, arguments: args } };
}

async function sentBody(request: ModelRequest): Promise<Record<string, unknown>> {
  const { model, sent } = client(() => sse(completion({ content: 'ok' })));
  await model.complete(request, live());
  return JSON.parse(sent[0]?.init.body as string) as Record<string, unknown>;
}

async function replyTo(response: Response | (() => Response)): Promise<ModelReply> {
  const { model } = client(typeof response === 'function' ? response : () => response);
  return model.complete(ask(), live());
}

async function failure(model: FireworksModelClient, signal = live()): Promise<ModelError> {
  const error = await model.complete(ask(), signal).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ModelError);
  return error as ModelError;
}

const usage = { inputTokens: 812, outputTokens: 64 };

describe('FireworksModelClient: the request', () => {
  it('posts to Fireworks chat completions, naming glm-5p3-flash', async () => {
    const { model, sent } = client(() => sse(completion({ content: 'ok' })));
    await model.complete(ask(), live());

    expect(FIREWORKS_URL).toBe('https://api.fireworks.ai/inference/v1/chat/completions');
    expect(MODEL_ID).toBe('accounts/fireworks/models/glm-5p3-flash');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(FIREWORKS_URL);
    expect(sent[0]?.init.method).toBe('POST');
    expect(new Headers(sent[0]?.init.headers).get('content-type')).toBe('application/json');
    expect((await sentBody(ask())).model).toBe(MODEL_ID);
  });

  it('sends the whole conversation: an assistant turn with tool calls and their results', async () => {
    const body = await sentBody({
      messages: [
        { role: 'system', content: 'You plan a day in Ho Chi Minh City.' },
        { role: 'user', content: 'm1 likes history, m2 likes food.' },
        {
          role: 'assistant',
          content: null,
          toolCalls: [
            { id: 'call_1', name: 'get_menu', arguments: '{"placeId":"p001"}' },
            { id: 'call_2', name: 'get_travel_time', arguments: '{"from":"p001","to":"p037"}' },
          ],
        },
        { role: 'tool', toolCallId: 'call_1', content: '{"items":[]}' },
        { role: 'tool', toolCallId: 'call_2', content: '{"minutes":12}' },
        { role: 'assistant', content: 'Here is the frame.', toolCalls: [] },
        { role: 'user', content: 'Build it.' },
      ],
      tools: [],
    });

    expect(body.messages).toStrictEqual([
      { role: 'system', content: 'You plan a day in Ho Chi Minh City.' },
      { role: 'user', content: 'm1 likes history, m2 likes food.' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'get_menu', arguments: '{"placeId":"p001"}' },
          },
          {
            id: 'call_2',
            type: 'function',
            function: { name: 'get_travel_time', arguments: '{"from":"p001","to":"p037"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"items":[]}' },
      { role: 'tool', tool_call_id: 'call_2', content: '{"minutes":12}' },
      { role: 'assistant', content: 'Here is the frame.' },
      { role: 'user', content: 'Build it.' },
    ]);
  });

  it('sends the tool definitions as OpenAI-style function tools', async () => {
    const tools: ModelTool[] = [
      {
        name: 'get_menu',
        description: "A place's menu items with prices.",
        parameters: {
          type: 'object',
          properties: { placeId: { type: 'string' } },
          required: ['placeId'],
          additionalProperties: false,
        },
      },
      {
        name: 'get_weather',
        description: 'Hourly chance of rain.',
        parameters: { type: 'object', properties: {} },
      },
    ];

    expect((await sentBody({ ...ask(), tools })).tools).toStrictEqual([
      {
        type: 'function',
        function: {
          name: 'get_menu',
          description: "A place's menu items with prices.",
          parameters: tools[0]?.parameters,
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_weather',
          description: 'Hourly chance of rain.',
          parameters: { type: 'object', properties: {} },
        },
      },
    ]);
  });

  it('sends no tools field when there are no tools, and no setting but the reasoning and the stream', async () => {
    expect(Object.keys(await sentBody(ask())).sort()).toEqual([
      'messages',
      'model',
      'reasoning_effort',
      'stream',
    ]);
    const withTool = await sentBody({
      ...ask(),
      tools: [{ name: 't', description: 'd', parameters: { type: 'object' } }],
    });
    expect(Object.keys(withTool).sort()).toEqual([
      'messages',
      'model',
      'reasoning_effort',
      'stream',
      'tools',
    ]);
  });

  it('asks for a streamed reply, so a call that goes silent can be cut', async () => {
    expect((await sentBody(ask())).stream).toBe(true);
  });

  it('asks for the least reasoning, so a run fits its 90 seconds (A9 smoke run)', async () => {
    expect((await sentBody(ask())).reasoning_effort).toBe('low');
  });

  it('puts the key in the Authorization header and nowhere else', async () => {
    const { model, sent } = client(() => sse(completion({ content: 'ok' })));
    await model.complete(ask(), live());
    const { url, init } = sent[0] ?? { url: '', init: {} };
    const headers = new Headers(init.headers);

    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(url).not.toContain(KEY);
    expect(init.body).not.toContain(KEY);
    headers.delete('authorization');
    expect([...headers.values()].join(' ')).not.toContain(KEY);
  });
});

describe('FireworksModelClient: the reply', () => {
  it('reads a text reply with its token usage', async () => {
    expect(await replyTo(sse(completion({ content: 'Hello' })))).toStrictEqual({
      text: 'Hello',
      toolCalls: [],
      finishReason: 'stop',
      usage,
    });
  });

  it('reads one tool call', async () => {
    const reply = await replyTo(
      sse(
        completion(
          { content: null, tool_calls: [toolCall('call_1', 'get_menu', '{"placeId":"p001"}')] },
          'tool_calls',
        ),
      ),
    );

    expect(reply).toStrictEqual({
      text: null,
      toolCalls: [{ id: 'call_1', name: 'get_menu', arguments: '{"placeId":"p001"}' }],
      finishReason: 'tool_calls',
      usage,
    });
  });

  it('reads several tool calls in one reply, in order, with the text beside them', async () => {
    const reply = await replyTo(
      sse(
        completion(
          {
            content: 'Checking two places.',
            tool_calls: [
              toolCall('call_a', 'get_menu', '{"placeId":"p037"}'),
              toolCall('call_b', 'get_menu', '{"placeId":"p001"}'),
              toolCall('call_c', 'get_travel_time', '{"from":"p037","to":"p001"}'),
            ],
          },
          'tool_calls',
        ),
      ),
    );

    expect(reply.text).toBe('Checking two places.');
    expect(reply.toolCalls).toStrictEqual([
      { id: 'call_a', name: 'get_menu', arguments: '{"placeId":"p037"}' },
      { id: 'call_b', name: 'get_menu', arguments: '{"placeId":"p001"}' },
      { id: 'call_c', name: 'get_travel_time', arguments: '{"from":"p037","to":"p001"}' },
    ]);
  });

  it.each([
    ['not valid JSON', '{"placeId": "p001"'],
    ['spaced JSON', '{ "placeId" :  "p001" }'],
    ['an unknown key', '{"placeId":"p001","userId":"u1"}'],
    ['an empty string', ''],
  ])('keeps the arguments as the raw string the model sent: %s', async (_, args) => {
    const reply = await replyTo(
      sse(completion({ content: null, tool_calls: [toolCall('call_1', 'get_menu', args)] })),
    );

    expect(reply.toolCalls[0]?.arguments).toBe(args);
  });

  it('ignores the fields it does not read', async () => {
    const reply = await replyTo(
      sse(completion({ content: 'Hello', reasoning_content: 'Thinking…', refusal: null })),
    );

    expect(reply).toStrictEqual({ text: 'Hello', toolCalls: [], finishReason: 'stop', usage });
  });

  it('reads a missing content as no text', async () => {
    expect((await replyTo(sse(completion({}, 'stop')))).text).toBeNull();
  });

  it.each([
    ['stop', 'stop'],
    ['tool_calls', 'tool_calls'],
    ['length', 'length'],
    ['content_filter', 'other'],
    ['eos', 'other'],
    [null, 'other'],
  ])('reads finish_reason %s as %s', async (wire, ours) => {
    expect((await replyTo(sse(completion({ content: 'x' }, wire)))).finishReason).toBe(ours);
  });

  it('joins a reply streamed in pieces, as the live probe showed it, tool calls by index', async () => {
    const top = { id: 'cmpl-1', object: 'chat.completion.chunk', model: MODEL_ID, usage: null };
    const piece = (delta: unknown, finish: string | null = null) =>
      event({ ...top, choices: [{ index: 0, delta, finish_reason: finish }] });
    const call = (index: number, part: Record<string, unknown>) =>
      piece({ tool_calls: [{ index, ...part }] });
    const reply = await replyTo(
      stream([
        piece({ role: 'assistant' }),
        piece({ content: 'Two ' }),
        piece({ content: 'dates.' }),
        call(0, {
          id: 'tool-a',
          type: 'function',
          function: { name: 'get_weather', arguments: '' },
        }),
        call(0, { function: { arguments: '{"date": "' } }),
        call(0, { function: { arguments: '2027-01-01"}' } }),
        call(1, {
          id: 'tool-b',
          type: 'function',
          function: { name: 'get_weather', arguments: '' },
        }),
        call(1, { function: { arguments: '{"date": "2027-01-02"}' } }),
        piece({}, 'tool_calls'),
        event({
          ...top,
          choices: [],
          usage: { prompt_tokens: 202, completion_tokens: 32, total_tokens: 234 },
        }),
        'data: [DONE]\n\n',
      ]),
    );

    expect(reply).toStrictEqual({
      text: 'Two dates.',
      toolCalls: [
        { id: 'tool-a', name: 'get_weather', arguments: '{"date": "2027-01-01"}' },
        { id: 'tool-b', name: 'get_weather', arguments: '{"date": "2027-01-02"}' },
      ],
      finishReason: 'tool_calls',
      usage: { inputTokens: 202, outputTokens: 32 },
    });
  });

  it('reads an event split across two reads of the body', async () => {
    const whole = event({ choices: [{ index: 0, delta: { content: 'Hello' } }] });
    const reply = await replyTo(
      stream([
        whole.slice(0, 20),
        whole.slice(20),
        event({ choices: [], usage: { prompt_tokens: 812, completion_tokens: 64 } }),
      ]),
    );

    expect(reply).toStrictEqual({ text: 'Hello', toolCalls: [], finishReason: 'other', usage });
  });

  it('calls onData each time part of the reply arrives', async () => {
    const { model } = client(() => sse(completion({ content: 'ok' })));
    const onData = vi.fn();
    await model.complete(ask(), live(), onData);

    // The message, the finish reason, the usage and [DONE]: four reads of the body.
    expect(onData).toHaveBeenCalledTimes(4);
  });

  const good = completion({ content: PROMPT });
  const withCall = (call: unknown) =>
    completion({ content: PROMPT, tool_calls: [call] }, 'tool_calls');

  it.each<[string, () => Response]>([
    ['a body that is not a stream', () => new Response(`<html>${PROMPT}</html>`, { status: 200 })],
    ['a chunk that is not JSON', () => stream([`data: {"choices": "${PROMPT}`, '\n\n'])],
    ['choices that are not a list', () => stream([event({ choices: { 0: PROMPT } })])],
    [
      'arguments that are not a string',
      () => sse(withCall(toolCall('c1', 'get_menu', { placeId: 'p001' }))),
    ],
    [
      'a tool call with no id',
      () => sse(withCall({ type: 'function', function: { name: 'get_menu', arguments: '{}' } })),
    ],
    ['a tool call with an empty id', () => sse(withCall(toolCall('', 'get_menu', '{}')))],
    [
      'a tool call with no name',
      () => sse(withCall({ id: 'c1', type: 'function', function: { arguments: '{}' } })),
    ],
    [
      'no usage: a stream cut short before its last chunk',
      () => sse({ ...good, usage: undefined }),
    ],
    [
      'usage tokens that are not numbers',
      () => sse({ ...good, usage: { prompt_tokens: '812', completion_tokens: 64 } }),
    ],
  ])('rejects %s as a bad response that does not quote it', async (_, response) => {
    const { model } = client(response);
    const error = await failure(model);

    expect(error.kind).toBe('bad-response');
    expect(error.message).not.toContain(PROMPT);
  });
});

describe('FireworksModelClient: the key and the network', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses an empty key', () => {
    expect(
      () => new FireworksModelClient({ apiKey: '', fetch: () => Promise.reject(new Error()) }),
    ).toThrow('API key');
  });

  it('reads FIREWORKS_API_KEY when the app asks for the client, not when the module loads', () => {
    vi.stubEnv('FIREWORKS_API_KEY', '');
    expect(() => fireworksFromEnv()).toThrow('FIREWORKS_API_KEY');

    vi.stubEnv('FIREWORKS_API_KEY', KEY);
    expect(fireworksFromEnv()).toBeInstanceOf(FireworksModelClient);
  });

  it('runs every unit test with a global fetch that fails', async () => {
    // A local address, so even without the setup this would not reach any service.
    await expect(fetch('http://127.0.0.1:9/')).rejects.toThrow('Tests make no network calls');
  });
});

/** A fetch that behaves like the real one with its signal: it fails as soon as the signal fires. */
function hangingFetch(init: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    const signal = init.signal;
    // Real fetch rejects with the signal's reason as it is, whatever it is (a string included).
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const fail = () => reject(signal?.reason);
    if (signal?.aborted) return fail();
    signal?.addEventListener('abort', fail, { once: true });
  });
}

describe('FireworksModelClient: errors', () => {
  it('passes the caller’s signal to fetch', async () => {
    const { model, sent } = client(() => sse(completion({ content: 'ok' })));
    const signal = live();
    await model.complete(ask(), signal);

    expect(sent[0]?.init.signal).toBe(signal);
  });

  it('is aborted when the signal has already fired', async () => {
    const controller = new AbortController();
    controller.abort();
    const { model } = client(hangingFetch);

    expect((await failure(model, controller.signal)).kind).toBe('aborted');
  });

  it.each([
    ['an abort', undefined],
    ['a deadline (TimeoutError)', new DOMException('The operation timed out.', 'TimeoutError')],
  ])('is aborted when the signal fires during the call: %s', async (_, reason) => {
    const controller = new AbortController();
    const { model } = client(hangingFetch);
    const pending = failure(model, controller.signal);
    controller.abort(reason);

    expect((await pending).kind).toBe('aborted');
  });

  it('is aborted when the signal fires while the body is still arriving', async () => {
    const controller = new AbortController();
    let headersSent!: () => void;
    const arrived = new Promise<void>((resolve) => (headersSent = resolve));
    const { model } = client((init) => {
      headersSent();
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new TextEncoder().encode('{"choices":'));
          init.signal?.addEventListener('abort', () => stream.error(init.signal?.reason), {
            once: true,
          });
        },
      });
      return new Response(body, { status: 200 });
    });
    const pending = failure(model, controller.signal);
    await arrived;
    controller.abort();

    expect((await pending).kind).toBe('aborted');
  });

  it('is a network error when fetch fails without an abort, and keeps the cause', async () => {
    const cause = new TypeError('fetch failed');
    const { model } = client(() => Promise.reject(cause));
    const error = await failure(model);

    expect(error.kind).toBe('network');
    expect(error.cause).toBe(cause);
    expect(error.name).toBe('ModelError');
    expect(error).toBeInstanceOf(Error);
  });

  it.each([400, 401, 403, 404, 413, 429, 500, 502, 503])(
    'is an http error with status %i, and its message holds no key, body or prompt',
    async (status) => {
      const { model } = client(() =>
        json({ error: { message: `Rejected ${PROMPT} with key ${KEY}` }, body: PROMPT }, status),
      );
      const error = await failure(model);

      expect(error.kind).toBe('http');
      expect(error.status).toBe(status);
      expect(error.message).toContain(String(status));
      expect(error.message).not.toContain(KEY);
      expect(error.message).not.toContain(PROMPT);
      expect(error.message).not.toContain('Rejected');
    },
  );

  it("keeps the provider's explanation of a 4xx apart from the message", async () => {
    const { model } = client(() =>
      json(
        {
          error: {
            object: 'error',
            type: 'invalid_request_error',
            message: 'Invalid schema for function search_places',
          },
        },
        400,
      ),
    );
    const error = await failure(model);

    expect(error.providerDetail).toBe('Invalid schema for function search_places');
    expect(error.message).not.toContain('search_places');
  });

  it.each<[string, () => Response]>([
    ['a 5xx', () => json({ error: { message: 'upstream overloaded' } }, 503)],
    ['a 4xx body that is not JSON', () => new Response('Too Many Requests', { status: 429 })],
    ['a 4xx whose error is a string', () => json({ error: 'quota exceeded' }, 429)],
    ['a 4xx with no error', () => json({ detail: 'quota exceeded' }, 429)],
  ])('has no provider detail for %s', async (_, response) => {
    expect((await failure(client(response).model)).providerDetail).toBeUndefined();
  });

  it('removes the key from the provider detail', async () => {
    const { model } = client(() =>
      json({ error: { message: `Invalid API key ${KEY}, and again ${KEY}.` } }, 401),
    );
    const error = await failure(model);

    expect(error.providerDetail).toBe('Invalid API key [redacted], and again [redacted].');
    expect(error.message).not.toContain(KEY);
  });

  it('cuts the provider detail to 300 characters', async () => {
    const { model } = client(() => json({ error: { message: 'x'.repeat(400) } }, 400));

    expect((await failure(model)).providerDetail).toBe('x'.repeat(300));
  });

  it('removes the key before cutting, so no part of a key across the cut survives', async () => {
    const { model } = client(() => json({ error: { message: `${'x'.repeat(290)}${KEY}` } }, 401));
    const detail = (await failure(model)).providerDetail;

    expect(detail).toBe(`${'x'.repeat(290)}[redacted]`);
    expect(detail).not.toContain(KEY.slice(0, 6));
  });
});

/** A reply whose body stops after its first bytes and fails when the signal fires, as fetch's does. */
function stalledReply(init: RequestInit, status: number): Response {
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('{"error":'));
      init.signal?.addEventListener('abort', () => stream.error(init.signal?.reason), {
        once: true,
      });
    },
  });
  return new Response(body, { status });
}

describe('FireworksModelClient, review fixes: tests the code already passed', () => {
  it.each([
    ['a string', 'run-deadline'],
    ['an Error of its own', new Error('run deadline')],
  ])('is aborted whatever the abort reason: %s', async (_, reason) => {
    const controller = new AbortController();
    const { model } = client(hangingFetch);
    const pending = failure(model, controller.signal);
    controller.abort(reason);

    expect((await pending).kind).toBe('aborted');
  });

  it('is aborted when the signal fires while an error reply is still arriving', async () => {
    const controller = new AbortController();
    let headersSent!: () => void;
    const arrived = new Promise<void>((resolve) => (headersSent = resolve));
    const { model } = client((init) => {
      headersSent();
      return stalledReply(init, 429);
    });
    const pending = failure(model, controller.signal);
    await arrived;
    controller.abort();

    expect((await pending).kind).toBe('aborted');
  });

  it('is a network error when an error reply breaks off without an abort', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"error":'));
        stream.error(new TypeError('terminated'));
      },
    });
    const { model } = client(() => new Response(body, { status: 503 }));

    expect((await failure(model)).kind).toBe('network');
  });

  it.each([
    ['input tokens that are a fraction', { prompt_tokens: 1.5, completion_tokens: 64 }],
    ['input tokens below zero', { prompt_tokens: -1, completion_tokens: 64 }],
    ['output tokens that are a fraction', { prompt_tokens: 812, completion_tokens: 1.5 }],
    ['output tokens below zero', { prompt_tokens: 812, completion_tokens: -1 }],
  ])('rejects %s as a bad response', async (_, tokens) => {
    const { model } = client(() => sse({ ...completion({ content: 'ok' }), usage: tokens }));

    expect((await failure(model)).kind).toBe('bad-response');
  });

  it('reads the input and output tokens, not the total', async () => {
    const reply = await replyTo(
      sse({
        ...completion({ content: 'ok' }),
        usage: { prompt_tokens: 500, completion_tokens: 20, total_tokens: 900 },
      }),
    );

    expect(reply.usage).toStrictEqual({ inputTokens: 500, outputTokens: 20 });
  });

  it('keeps an empty text as an empty string', async () => {
    expect((await replyTo(sse(completion({ content: '' })))).text).toBe('');
  });
});

describe('FireworksModelClient, review fixes: the key, our own errors and the cause', () => {
  const noFetch = () => Promise.reject(new Error('not called'));

  it('never shows the key when the client, or something holding it, is printed or serialised', () => {
    const { model } = client(() => sse(completion({ content: 'ok' })));

    expect(JSON.stringify(model)).not.toContain(KEY);
    expect(JSON.stringify({ model })).not.toContain(KEY);
    expect(inspect(model)).not.toContain(KEY);
    expect(inspect({ model }, { showHidden: true, depth: 5 })).not.toContain(KEY);
  });

  it.each([
    ['a line break inside', 'test-key\ntest-key'],
    ['a space inside', 'test-key test-key'],
    ['a letter outside ASCII', 'test-key-té'],
    ['nothing but spaces', '   '],
  ])('refuses a key with %s, without quoting it', (_, apiKey) => {
    let message = '';
    try {
      new FireworksModelClient({ apiKey, fetch: noFetch });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('API key');
    expect(message).not.toContain('test-key');
  });

  it('trims spaces and line breaks around the key, so it is sent and removed as fetch sends it', async () => {
    const sent: Sent[] = [];
    const model = new FireworksModelClient({
      apiKey: ` ${KEY}\n`,
      fetch: (url, init) => {
        sent.push({ url, init });
        return Promise.resolve(json({ error: { message: `Invalid API key ${KEY}` } }, 401));
      },
    });
    const error = await failure(model);

    expect((sent[0]?.init.headers as Record<string, string>)['authorization']).toBe(
      `Bearer ${KEY}`,
    );
    expect(error.providerDetail).toBe('Invalid API key [redacted]');
  });

  it('lets a request that cannot be serialised fail as our own error, before any call', async () => {
    const { model, sent } = client(() => sse(completion({ content: 'ok' })));
    const request: ModelRequest = {
      ...ask(),
      tools: [{ name: 't', description: 'd', parameters: { maximum: 10n } }],
    };
    const error = await model.complete(request, live()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(ModelError);
    expect(sent).toHaveLength(0);
  });

  it('has a cause only when there is one', async () => {
    const http = await failure(client(() => json({}, 500)).model);
    const network = await failure(
      client(() => Promise.reject(new TypeError('fetch failed'))).model,
    );

    expect(Object.hasOwn(http, 'cause')).toBe(false);
    expect(Object.hasOwn(network, 'cause')).toBe(true);
  });
});
