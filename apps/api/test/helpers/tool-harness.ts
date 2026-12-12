import { expect, it, vi } from 'vitest';
import type { PlaceCatalog } from '../../src/catalog/place-catalog';
import type { AgentSession } from '../../src/agent/agent-service';
import { ModelAgentService } from '../../src/agent/model-agent.service';
import { dispatchToolCall, type AgentTool, type ToolContext } from '../../src/agent/tool';
import { holidaysOn } from '../../src/domain/holidays';
import type { HourlyWeather, PlanRequest } from '../../src/domain/types';
import type { ModelReply } from '../../src/model/model-client';
import type { WeatherSource } from '../../src/weather/weather-source';
import { FakeClock } from './fake-clock';
import { FakeModel } from './fake-model';

// What every agent tool's spec checks (A6), and a run through the real agent with FakeModel: no
// network, no model.

export const SAT = '2026-12-12';
export const SUN = '2026-12-13';
export const SESSION: AgentSession = {
  userId: 'user-from-auth',
  groupId: 'group-1',
  runId: 'run-1',
};

/** Two members with different interests and one cap, on a Saturday and a Sunday. */
export const REQUEST: PlanRequest = {
  dates: [SAT, SUN],
  dayStart: '08:00',
  dayEnd: '22:00',
  start: { placeId: 'p001' },
  groupTotalVnd: 2_000_000,
  members: [
    { label: 'm1', capVnd: 500_000, interests: ['history', 'architecture'] },
    { label: 'm2', capVnd: null, interests: ['food', 'street_food'] },
  ],
};

export function runContext(over: Partial<ToolContext> = {}): ToolContext {
  return { session: SESSION, request: REQUEST, pins: [], removals: [], candidates: [], ...over };
}

/**
 * A weather source with these rows, returning only the dates it is asked for, and the committed
 * holiday list (D9), as the live source has it.
 */
export function weatherSource(rows: HourlyWeather[] = []) {
  return {
    hourly: vi.fn<WeatherSource['hourly']>((dates) =>
      Promise.resolve(rows.filter((r) => dates.includes(r.date))),
    ),
    holidays: vi.fn<WeatherSource['holidays']>(holidaysOn),
  };
}

/** One call to the tool as the model would make it: `args` is sent as JSON unless a string. */
export function callTool(tool: AgentTool, args: unknown, ctx: ToolContext = runContext()) {
  const raw = typeof args === 'string' ? args : JSON.stringify(args);
  return dispatchToolCall(
    [tool],
    { id: 'c1', name: tool.name, arguments: raw },
    ctx,
    new AbortController().signal,
  );
}

/** The value the model is sent for a call that succeeds; fails the test on a refused call. */
export async function resultOf(tool: AgentTool, args: unknown, ctx: ToolContext = runContext()) {
  const outcome = await callTool(tool, args, ctx);
  if (!outcome.ok) throw new Error(`expected ${tool.name} to succeed: ${outcome.error}`);
  return JSON.parse(outcome.content) as unknown;
}

/** The error the model is sent for a call that is refused; fails the test on a success. */
export async function errorOf(tool: AgentTool, args: unknown, ctx: ToolContext = runContext()) {
  const outcome = await callTool(tool, args, ctx);
  if (outcome.ok) throw new Error(`expected ${tool.name} to be refused: ${outcome.content}`);
  return outcome.error;
}

/** The tool with its handler spied on, to see whether it ran. */
function spied(tool: AgentTool) {
  const run = vi.fn((...args: Parameters<AgentTool['run']>) => tool.run(...args));
  return { tool: { ...tool, run }, run };
}

function reply(text: string | null, calls: { name: string; arguments: string }[] = []): ModelReply {
  return {
    text,
    toolCalls: calls.map((c, i) => ({ id: `call-${i + 1}`, ...c })),
    finishReason: calls.length ? 'tool_calls' : 'stop',
    usage: { inputTokens: 1, outputTokens: 1 },
  };
}

/** Eight of the fixture's candidates, scored for REQUEST's members: a stage-1 answer code accepts. */
function acceptedProposal(): string {
  const placeIds = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p128'];
  return JSON.stringify({
    candidates: placeIds.map((placeId) => ({
      placeId,
      scores: REQUEST.members.map((m) => ({
        member: m.label,
        score: 5,
        reason: 'From the tools.',
      })),
    })),
    frame: [{ date: SAT, timeOfDay: 'morning', placeIds: ['p001'] }],
  });
}

/**
 * Stage 1 through the real agent: the model calls the tool once with `rawArgs`, then answers.
 * Returns the proposal and what the model was sent.
 */
export async function throughAgent(tool: AgentTool, rawArgs: string, catalog: PlaceCatalog) {
  const model = new FakeModel([
    reply(null, [{ name: tool.name, arguments: rawArgs }]),
    reply(acceptedProposal()),
  ]);
  const service = new ModelAgentService({
    model,
    catalog,
    weather: weatherSource(),
    tools: [tool],
    clock: new FakeClock(),
  });
  const proposal = await service.propose(SESSION, REQUEST);
  const sent = model.requests[1]?.messages.find((m) => m.role === 'tool');
  return { proposal, model, toolMessage: sent?.role === 'tool' ? sent.content : undefined };
}

export interface ToolBasics {
  /** The tool's name, as the eval reads it. */
  name: string;
  /** Arguments the tool accepts. */
  valid: Record<string, unknown>;
  /** Arguments the schema refuses, and the field the error must name. */
  invalid: { args: unknown; field: string };
  catalog: PlaceCatalog;
}

/** The tests every tool must pass (A6): call these inside the tool's describe(). */
export function itBehavesAsATool(build: () => AgentTool, basics: ToolBasics) {
  it(`is named ${basics.name}`, () => {
    expect(build().name).toBe(basics.name);
  });

  it.each(['userId', 'groupId', 'runId'])(
    'refuses a %s in the arguments, and the handler never runs',
    async (key) => {
      const { tool, run } = spied(build());
      const error = await errorOf(tool, { ...basics.valid, [key]: 'someone-else' });
      expect(error).toContain(`Unrecognized key: "${key}"`);
      expect(run).not.toHaveBeenCalled();
    },
  );

  it('refuses bad arguments, naming the field, and the handler never runs', async () => {
    const { tool, run } = spied(build());
    const error = await errorOf(tool, basics.invalid.args);
    expect(error).toMatch(/^invalid arguments: /);
    expect(error).toContain(basics.invalid.field);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses arguments that are not JSON', async () => {
    expect(await errorOf(build(), '{"oops":')).toBe('the arguments are not JSON');
  });

  it('works through the agent: the call is recorded as made, and its result reaches the model', async () => {
    const tool = build();
    const rawArgs = JSON.stringify(basics.valid);
    const direct = await callTool(tool, basics.valid);

    const { proposal, toolMessage } = await throughAgent(tool, rawArgs, basics.catalog);

    expect(proposal.warning).toBeUndefined();
    expect(proposal.trace.toolCalls).toEqual([
      { seq: 1, tool: basics.name, args: rawArgs, ok: true, durationMs: 0 },
    ]);
    expect(direct).toEqual({ ok: true, content: toolMessage });
    expect(proposal.trace.prompts).toContain(
      JSON.stringify({ role: 'tool', toolCallId: 'call-1', content: toolMessage }),
    );
  });
}
