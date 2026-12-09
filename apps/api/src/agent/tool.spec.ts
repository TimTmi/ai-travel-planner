import { getEventListeners } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AgentSession } from './agent-service';
import { CUT_BY_TIME_LIMIT, ToolError, defineTool, dispatchToolCall, toModelTool } from './tool';

const SESSION: AgentSession = { userId: 'user-from-auth', groupId: 'group-1', runId: 'run-1' };
const live = () => new AbortController().signal;

function call(name: string, args: string) {
  return { id: 'c1', name, arguments: args };
}

/** A tool that answers with what it was given, and counts its runs. */
function echoTool() {
  const run = vi.fn((args: { placeId: string; limit?: number }, session: AgentSession) => ({
    args,
    userId: session.userId,
  }));
  const tool = defineTool({
    name: 'echo',
    description: 'Echoes its arguments.',
    args: z.strictObject({ placeId: z.string(), limit: z.int().optional() }),
    run,
  });
  return { tool, run };
}

function toolRunning(run: () => unknown) {
  return defineTool({ name: 'work', description: 'Works.', args: z.strictObject({}), run });
}

describe('the tool seam', () => {
  it('gives the model the name, the description and the JSON Schema of the strict arguments', () => {
    const { tool } = echoTool();
    const modelTool = toModelTool(tool);

    expect(modelTool.name).toBe('echo');
    expect(modelTool.description).toBe('Echoes its arguments.');
    expect(modelTool.parameters).toMatchObject({
      type: 'object',
      properties: { placeId: { type: 'string' }, limit: { type: 'integer' } },
      required: ['placeId'],
      additionalProperties: false,
    });
  });

  it('defines a tool whose arguments are strict, either way zod writes it', () => {
    const args = z.object({ placeId: z.string() }).strict();
    expect(defineTool({ name: 'ok', description: 'Strict.', args, run: () => null }).args).toBe(
      args,
    );
  });

  it('refuses to define a tool whose arguments let unknown keys through', () => {
    const loose = [
      z.object({ placeId: z.string() }),
      z.looseObject({ placeId: z.string() }),
      z.object({ placeId: z.string() }).catchall(z.string()),
    ];
    for (const args of loose) {
      expect(() =>
        defineTool({ name: 'loose', description: 'Would accept a userId.', args, run: () => null }),
      ).toThrow('Tool loose: its arguments must be a z.strictObject');
    }
  });
});

describe('the tool seam: every object inside the arguments', () => {
  const filters = z.strictObject({ district: z.string() });

  it('defines a tool whose objects are strict at every level, and refuses a nested userId', async () => {
    const run = vi.fn();
    const tool = defineTool({
      name: 'search',
      description: 'Searches.',
      args: z.strictObject({ filters, near: z.array(z.strictObject({ placeId: z.string() })) }),
      run,
    });

    const outcome = await dispatchToolCall(
      [tool],
      call('search', '{"filters":{"district":"1","userId":"other"},"near":[]}'),
      SESSION,
      live(),
    );

    expect(outcome).toEqual({
      ok: false,
      error: 'invalid arguments: filters: Unrecognized key: "userId"',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a tool with an object anywhere inside its arguments that lets unknown keys through', () => {
    const nested = [
      z.strictObject({ filters: z.object({ district: z.string() }) }),
      z.strictObject({ near: z.array(z.object({ placeId: z.string() })).optional() }),
      z.strictObject({ where: z.union([filters, z.looseObject({ ward: z.string() })]) }),
      z.strictObject({ byPlace: z.record(z.string(), z.object({ n: z.int() })).nullable() }),
    ];
    for (const args of nested) {
      expect(() =>
        defineTool({ name: 'nested', description: 'Would drop a userId.', args, run: () => null }),
      ).toThrow(
        'Tool nested: its arguments must be a z.strictObject, objects inside them included',
      );
    }
  });

  it('refuses a tool whose arguments JSON Schema cannot describe, before any run', () => {
    const args = z.strictObject({ limit: z.string().transform(Number) });
    expect(() =>
      defineTool({ name: 'odd', description: 'Transforms.', args, run: () => null }),
    ).toThrow('Tool odd: its arguments cannot be written as JSON Schema');
  });
});

describe('dispatchToolCall', () => {
  it('runs the handler with the checked arguments and the caller’s session, and sends JSON', async () => {
    const { tool, run } = echoTool();

    const outcome = await dispatchToolCall(
      [tool],
      call('echo', '{"placeId":"p001"}'),
      SESSION,
      live(),
    );

    expect(outcome).toEqual({
      ok: true,
      content: '{"args":{"placeId":"p001"},"userId":"user-from-auth"}',
    });
    expect(run).toHaveBeenCalledWith({ placeId: 'p001' }, SESSION, expect.any(AbortSignal));
  });

  it('sends null when the handler returns nothing', async () => {
    const outcome = await dispatchToolCall(
      [toolRunning(() => undefined)],
      call('work', '{}'),
      SESSION,
      live(),
    );
    expect(outcome).toEqual({ ok: true, content: 'null' });
  });

  it('refuses an unknown tool, naming the tools there are', async () => {
    const { tool, run } = echoTool();

    expect(await dispatchToolCall([tool], call('get_secrets', '{}'), SESSION, live())).toEqual({
      ok: false,
      error: 'unknown tool "get_secrets"; the tools are: echo',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses arguments that are not JSON, without running the handler', async () => {
    const { tool, run } = echoTool();

    expect(await dispatchToolCall([tool], call('echo', '{"placeId":'), SESSION, live())).toEqual({
      ok: false,
      error: 'the arguments are not JSON',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a userId from the model: no tool takes the session from its arguments', async () => {
    const { tool, run } = echoTool();

    const outcome = await dispatchToolCall(
      [tool],
      call('echo', '{"placeId":"p001","userId":"someone-else"}'),
      SESSION,
      live(),
    );

    expect(outcome).toEqual({
      ok: false,
      error: 'invalid arguments: (root): Unrecognized key: "userId"',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses arguments of the wrong type, naming each field', async () => {
    const { tool, run } = echoTool();

    const outcome = await dispatchToolCall([tool], call('echo', '{"limit":1.5}'), SESSION, live());

    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.error).toMatch(/^invalid arguments: placeId: .*; limit: /);
    expect(run).not.toHaveBeenCalled();
  });

  it('sends a ToolError’s message to the model', async () => {
    const tool = toolRunning(() => {
      throw new ToolError('no place p999');
    });
    expect(await dispatchToolCall([tool], call('work', '{}'), SESSION, live())).toEqual({
      ok: false,
      error: 'no place p999',
    });
  });

  it('lets any other error from a handler propagate: a bug is not a tool error', async () => {
    const tool = toolRunning(() => {
      throw new TypeError('cannot read properties of undefined');
    });
    await expect(dispatchToolCall([tool], call('work', '{}'), SESSION, live())).rejects.toThrow(
      TypeError,
    );
  });

  it('stops waiting for a handler when the deadline fires, and handles its late failure', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const controller = new AbortController();
    let fail: (error: Error) => void = () => {};
    const tool = toolRunning(() => new Promise((_, reject) => (fail = reject)));

    const pending = dispatchToolCall([tool], call('work', '{}'), SESSION, controller.signal);
    await Promise.resolve();
    controller.abort();

    expect(await pending).toEqual({ ok: false, error: CUT_BY_TIME_LIMIT });
    fail(new Error('late'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('leaves no listener on the run’s signal, whatever the handler did', async () => {
    const signal = live();
    const { tool } = echoTool();
    const failing = toolRunning(() => {
      throw new ToolError('no place p999');
    });
    const buggy = defineTool({
      name: 'buggy',
      description: 'Has a bug.',
      args: z.strictObject({}),
      run: () => Promise.reject(new TypeError('a bug')),
    });

    for (let i = 0; i < 20; i++) {
      await dispatchToolCall([tool], call('echo', '{"placeId":"p001"}'), SESSION, signal);
      await dispatchToolCall([failing], call('work', '{}'), SESSION, signal);
      await dispatchToolCall([buggy], call('buggy', '{}'), SESSION, signal).catch(() => null);
    }

    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it('does not run a handler once the deadline has passed', async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn();

    expect(
      await dispatchToolCall([toolRunning(run)], call('work', '{}'), SESSION, controller.signal),
    ).toEqual({
      ok: false,
      error: CUT_BY_TIME_LIMIT,
    });
    await Promise.resolve();
    expect(run).not.toHaveBeenCalled();
  });
});
