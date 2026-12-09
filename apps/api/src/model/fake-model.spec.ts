import { getEventListeners } from 'node:events';
import { describe, expect, it } from 'vitest';
import { FakeModel } from '../../test/helpers/fake-model';
import { ModelError, type ModelReply, type ModelRequest } from './model-client';

function reply(text: string): ModelReply {
  return { text, toolCalls: [], finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 2 } };
}

function ask(content: string): ModelRequest {
  return { messages: [{ role: 'user', content }], tools: [] };
}

const live = () => new AbortController().signal;

/** Lets pending promise callbacks run, so a test can check that a call is still waiting. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FakeModel', () => {
  it('gives the script replies in order', async () => {
    const model = new FakeModel([reply('first'), reply('second')]);

    expect(await model.complete(ask('a'), live())).toEqual(reply('first'));
    expect(await model.complete(ask('b'), live())).toEqual(reply('second'));
  });

  it('calls a function entry with the request and the signal, and gives its reply', async () => {
    const signal = live();
    const request: ModelRequest = {
      messages: [
        { role: 'user', content: 'plan' },
        {
          role: 'assistant',
          content: null,
          toolCalls: [{ id: 'c1', name: 'get_menu', arguments: '{"placeId":"p001"}' }],
        },
        { role: 'tool', toolCallId: 'c1', content: '{"items":3}' },
      ],
      tools: [],
    };
    const seen: [ModelRequest, AbortSignal][] = [];
    const model = new FakeModel([
      (req, sig) => {
        seen.push([req, sig]);
        const last = req.messages.at(-1);
        return reply(last?.role === 'tool' ? `tool said ${last.content}` : 'no tool result');
      },
    ]);

    expect(await model.complete(request, signal)).toEqual(reply('tool said {"items":3}'));
    expect(seen).toEqual([[request, signal]]);
  });

  it('waits for an async function entry', async () => {
    const model = new FakeModel([() => Promise.resolve(reply('later'))]);

    expect(await model.complete(ask('a'), live())).toEqual(reply('later'));
  });

  it('passes on what a function entry throws, so a test can make the model service fail', async () => {
    const failure = new ModelError('http', 'The model service answered HTTP 429', { status: 429 });
    const model = new FakeModel([
      () => {
        throw failure;
      },
      () => Promise.reject(failure),
    ]);

    await expect(model.complete(ask('a'), live())).rejects.toBe(failure);
    await expect(model.complete(ask('b'), live())).rejects.toBe(failure);
  });

  it('records every request in order', async () => {
    const model = new FakeModel([reply('1'), reply('2')]);
    await model.complete(ask('a'), live());
    await model.complete(ask('b'), live());

    expect(model.requests).toEqual([ask('a'), ask('b')]);
  });

  it('records a copy, so later changes to the message list do not change the record', async () => {
    const model = new FakeModel([reply('1'), reply('2')]);
    const request = ask('a');
    await model.complete(request, live());
    request.messages.push({ role: 'assistant', content: '1', toolCalls: [] });
    request.messages.push({ role: 'user', content: 'b' });
    await model.complete(request, live());

    expect(model.requests[0]).toEqual(ask('a'));
    expect(model.requests[1]?.messages).toHaveLength(3);
  });

  it('throws a plain Error, not a ModelError, when the script runs out', async () => {
    const model = new FakeModel([reply('only')]);
    await model.complete(ask('a'), live());

    const error = await model.complete(ask('b'), live()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ModelError);
    expect((error as Error).message).toContain('call 2');
    expect(model.requests).toHaveLength(2);
  });

  it('rejects as aborted, without running the entry, when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    let ran = false;
    const model = new FakeModel([
      () => {
        ran = true;
        return reply('never');
      },
    ]);

    const error = await model.complete(ask('a'), controller.signal).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelError);
    expect((error as ModelError).kind).toBe('aborted');
    expect(ran).toBe(false);
    expect(model.requests).toEqual([ask('a')]);
  });

  it('rejects as aborted when the signal fires while an entry is still pending', async () => {
    const controller = new AbortController();
    const model = new FakeModel([() => new Promise<ModelReply>(() => {})]);

    let outcome: unknown = 'pending';
    const call = model.complete(ask('a'), controller.signal).then(
      (r) => (outcome = r),
      (e: unknown) => (outcome = e),
    );
    await settle();
    expect(outcome).toBe('pending');

    controller.abort();
    await call;
    expect(outcome).toBeInstanceOf(ModelError);
    expect((outcome as ModelError).kind).toBe('aborted');
    expect(model.requests).toEqual([ask('a')]);
  });

  it('still gives the reply when the signal fires only after the call ended', async () => {
    const controller = new AbortController();
    const model = new FakeModel([reply('done'), reply('next')]);

    expect(await model.complete(ask('a'), controller.signal)).toEqual(reply('done'));
    controller.abort();
    await settle();
    await expect(model.complete(ask('b'), controller.signal)).rejects.toBeInstanceOf(ModelError);
  });
});

describe('FakeModel, review fixes', () => {
  it('records a deep copy: changing a message or the tools afterwards changes no record', async () => {
    const model = new FakeModel([reply('1')]);
    const first = { role: 'user' as const, content: 'a' };
    const parameters: Record<string, unknown> = { type: 'object' };
    const request: ModelRequest = {
      messages: [first],
      tools: [{ name: 't', description: 'd', parameters }],
    };
    await model.complete(request, live());
    first.content = 'changed';
    parameters['type'] = 'string';
    request.tools.push({ name: 'u', description: 'e', parameters: {} });

    expect(model.requests[0]).toEqual({
      messages: [{ role: 'user', content: 'a' }],
      tools: [{ name: 't', description: 'd', parameters: { type: 'object' } }],
    });
  });

  it('throws the plain Error for a call past the script even when the signal has fired', async () => {
    const controller = new AbortController();
    controller.abort();
    const model = new FakeModel([]);

    const error = await model.complete(ask('a'), controller.signal).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ModelError);
    expect((error as Error).message).toContain('call 1');
  });

  it('leaves no abort listener on the signal after its calls, a failed one included', async () => {
    const signal = live();
    const failure = new ModelError('http', 'The model service answered HTTP 429', { status: 429 });
    const model = new FakeModel([
      reply('1'),
      () => Promise.reject(failure),
      () => Promise.resolve(reply('3')),
    ]);
    await model.complete(ask('a'), signal);
    await model.complete(ask('b'), signal).catch(() => undefined);
    await model.complete(ask('c'), signal);
    await settle();

    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });
});
