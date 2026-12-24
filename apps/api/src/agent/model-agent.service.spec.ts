import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FakeClock } from '../../test/helpers/fake-clock';
import { FakeModel, type FakeModelEntry } from '../../test/helpers/fake-model';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { computeCost } from '../domain/cost';
import { parsePlanStops } from '../domain/plan-stops.schema';
import type { HourlyWeather, PlanRequest, Schedule } from '../domain/types';
import { ModelError, type ModelReply } from '../model/model-client';
import { WeatherError, type WeatherSource } from '../weather/weather-source';
import {
  AgentFailure,
  type AgentSession,
  type AgentUsage,
  type BuildInput,
  type ToolCallRecord,
} from './agent-service';
import { ModelAgentService } from './model-agent.service';
import { ToolError, defineTool, type AgentTool, type ToolContext } from './tool';
import { agentTools } from './tools';
import { validatePlanTool } from './tools/validate-plan';

// The agent loop and its limits (A5), with FakeModel, fake tools and a fake clock: no network, no
// model. Every FakeModel script is exact: a loop that calls the model once too often gets the
// script's plain Error and fails its test.

const catalog = fixtureCatalog();
const SAT = '2026-12-12';
const SUN = '2026-12-13';
const SESSION: AgentSession = { userId: 'user-from-auth', groupId: 'group-1', runId: 'run-1' };
const TOKENS = { inputTokens: 100, outputTokens: 10 };
const LABELS = ['m1', 'm2'] as const;

const REQUEST: PlanRequest = {
  dates: [SAT],
  dayStart: '08:00',
  dayEnd: '21:00',
  start: { placeId: 'p001' },
  groupTotalVnd: 10_000_000,
  members: [
    { label: 'm1', capVnd: null, interests: ['history'] },
    { label: 'm2', capVnd: null, interests: ['food'] },
  ],
};

const ZERO: AgentUsage = {
  toolCalls: 0,
  repairRounds: 0,
  elapsedMs: 0,
  inputTokens: 0,
  outputTokens: 0,
};

/** The fixture's nine places that can be scheduled. */
const PLACES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099', 'p128'];

function proposalJson(placeIds = PLACES.slice(0, 8)) {
  return {
    candidates: placeIds.map((placeId) => ({
      placeId,
      scores: LABELS.map((member) => ({ member, score: 6, reason: 'Matches the interests.' })),
    })),
    frame: [{ date: SAT, timeOfDay: 'morning', placeIds: placeIds.slice(0, 2) }],
  };
}

/** One item each, for m1 and for m2, in the eval's plan format. */
const each = (m1: string, m2: string) => [
  { item: m1, for: ['m1'] },
  { item: m2, for: ['m2'] },
];

/** A valid Saturday for m1 and m2 (as in validate.spec.ts), as the model writes it: the plan format. */
const STOPS = {
  p001: {
    place: 'p001',
    date: SAT,
    start: '09:00',
    end: '11:00',
    items: each('p001-m1', 'p001-m3'),
  },
  p128: {
    place: 'p128',
    date: SAT,
    start: '11:15',
    end: '12:00',
    items: each('p128-m1', 'p128-m3'),
  },
  p098: {
    place: 'p098',
    date: SAT,
    start: '18:00',
    end: '19:30',
    items: each('p098-m3', 'p098-m4'),
  },
};
type DayPlace = keyof typeof STOPS;

function day(...places: DayPlace[]) {
  return {
    stops: (places.length ? places : (['p001', 'p128', 'p098'] as DayPlace[])).map((p) => STOPS[p]),
  };
}

function asSchedule(json: unknown): Schedule {
  const parsed = parsePlanStops(json, REQUEST);
  if (!parsed.ok) throw new Error(parsed.issues.join('; '));
  return parsed.schedule;
}

let callId = 0;

function answer(value: unknown, usage = TOKENS): ModelReply {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { text, toolCalls: [], finishReason: 'stop', usage };
}

function toolCalls(...calls: [name: string, args: string][]): ModelReply {
  return {
    text: null,
    toolCalls: calls.map(([name, args]) => ({ id: `call-${++callId}`, name, arguments: args })),
    finishReason: 'tool_calls',
    usage: TOKENS,
  };
}

const look = (placeId = 'p001'): [string, string] => ['look', JSON.stringify({ placeId })];
const looks = (n: number) => Array.from({ length: n }, () => look());

/** A tool that answers with the place it was asked about, and keeps every context it got. */
function lookTool(contexts: ToolContext[] = [], onRun: () => unknown = () => undefined) {
  return defineTool({
    name: 'look',
    description: 'Looks at a place.',
    args: z.strictObject({ placeId: z.string() }),
    run: (args, ctx) => {
      contexts.push(ctx);
      return onRun() ?? { placeId: args.placeId, ok: true };
    },
  });
}

function weatherOf(rows: HourlyWeather[] = []) {
  const read = vi.fn<WeatherSource['hourly']>(() => Promise.resolve(rows));
  return { hourly: read, holidays: () => [] } satisfies WeatherSource;
}

const clocks: FakeClock[] = [];
const unhandled = vi.fn();

beforeEach(() => {
  clocks.length = 0;
  unhandled.mockReset();
  process.on('unhandledRejection', unhandled);
});

afterEach(async () => {
  // Every run leaves no timer behind and no promise rejected with no one listening.
  await new Promise((resolve) => setTimeout(resolve, 0));
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
  for (const clock of clocks) expect(clock.pendingTimers).toBe(0);
});

function setup(
  script: FakeModelEntry[],
  options: { tools?: AgentTool[]; weather?: WeatherSource; clock?: FakeClock } = {},
) {
  const clock = options.clock ?? new FakeClock();
  clocks.push(clock);
  const model = new FakeModel(script);
  const service = new ModelAgentService({
    model,
    catalog,
    weather: options.weather ?? weatherOf(),
    tools: options.tools ?? [lookTool()],
    clock,
  });
  return { clock, model, service };
}

function buildInput(
  over: Partial<Omit<BuildInput, 'proposal'>> = {},
  usage: Partial<AgentUsage> = {},
): BuildInput {
  const { candidates, frame } = proposalJson();
  return {
    request: REQUEST,
    proposal: { candidates, frame, usage: { ...ZERO, ...usage } } as BuildInput['proposal'],
    pins: [],
    removals: [],
    ...over,
  };
}

/** A FakeModel entry that never answers, and moves the clock by `ms` once the call is waiting. */
function hangAndAdvance(clock: FakeClock, ms: number): FakeModelEntry {
  return () => {
    queueMicrotask(() => clock.advance(ms));
    return new Promise<ModelReply>(() => {});
  };
}

function roles(model: FakeModel, call: number) {
  return model.requests[call]?.messages.map((m) => m.role);
}

describe('stage 1: propose', () => {
  it('returns the model’s proposal with no warning, after the tool calls it made', async () => {
    const proposal = proposalJson();
    const { service, model } = setup([toolCalls(look('p001')), answer(proposal)]);

    const result = await service.propose(SESSION, REQUEST);

    expect(result.candidates).toEqual(proposal.candidates);
    expect(result.frame).toEqual(proposal.frame);
    expect(result.warning).toBeUndefined();
    expect(model.requests[0]?.tools.map((t) => t.name)).toEqual(['look']);
    expect(model.requests[0]?.tools[0]?.parameters).toMatchObject({ additionalProperties: false });
    expect(roles(model, 1)).toEqual(['system', 'user', 'assistant', 'tool']);
  });

  it('sends a proposal that breaks the rules back for one repair round, with each issue', async () => {
    const short = proposalJson(PLACES.slice(0, 7));
    const { service, model } = setup([answer(short), answer(proposalJson())]);

    const result = await service.propose(SESSION, REQUEST);

    expect(result.candidates).toHaveLength(8);
    expect(result.warning).toBeUndefined();
    expect(result.trace.repairRounds).toBe(1);
    expect(result.usage.repairRounds).toBe(1);
    const repair = model.requests[1]?.messages.at(-1);
    expect(repair?.role).toBe('user');
    expect(repair?.role === 'user' && repair.content).toContain(
      'candidates: 7 places, expected 8 to 12',
    );
  });

  it('stops after the second failed repair with the best proposal, keeping only its valid places', async () => {
    const { service } = setup([
      answer(proposalJson(['p001', 'p999', 'p902'])), // 3 issues
      answer(proposalJson(['p001', 'p002', 'p999'])), // 2 issues
      answer('not JSON'), // cannot be a proposal at all
    ]);

    const result = await service.propose(SESSION, REQUEST);

    expect(result.warning?.limit).toBe('repair-rounds');
    expect(result.candidates.map((c) => c.placeId)).toEqual(['p001', 'p002']);
    expect(result.frame).toEqual([{ date: SAT, timeOfDay: 'morning', placeIds: ['p001', 'p002'] }]);
    expect(result.usage.repairRounds).toBe(2);
  });

  it('reads a reply by its tool calls, never by its finish reason', async () => {
    const run = vi.fn();
    const { service } = setup(
      [
        { ...toolCalls(look()), text: 'Let me look first.', finishReason: 'stop' },
        { ...answer(proposalJson()), finishReason: 'tool_calls' },
      ],
      { tools: [lookTool([], run)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(1);
    expect(result.trace.toolCalls).toHaveLength(1);
    expect(result.candidates).toHaveLength(8);
    expect(result.warning).toBeUndefined();
  });

  it('proposes nothing when a limit comes before any proposal', async () => {
    const clock = new FakeClock();
    const { service } = setup([hangAndAdvance(clock, 90_000)], { clock });

    const result = await service.propose(SESSION, REQUEST);

    expect(result).toMatchObject({ candidates: [], frame: [], warning: { limit: 'time' } });
  });
});

describe('the tool-call limit: 12 over the whole run', () => {
  it('allows 12 calls, then asks for the answer with no tools, and gives no warning', async () => {
    const run = vi.fn();
    const { service, model } = setup(
      [...Array.from({ length: 12 }, () => toolCalls(look())), answer(proposalJson())],
      { tools: [lookTool([], run)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(12);
    expect(result.warning).toBeUndefined();
    expect(result.usage.toolCalls).toBe(12);
    expect(model.requests[11]?.tools).toHaveLength(1);
    expect(model.requests[12]?.tools).toEqual([]);
    expect(model.requests[12]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'You have no tool calls left. Give your final answer now.',
    });
  });

  it('never runs a 13th call: the stage stops with the best result and a warning', async () => {
    const run = vi.fn();
    const { service } = setup(
      [answer(proposalJson(PLACES.slice(0, 7))), toolCalls(...looks(12)), toolCalls(look())],
      { tools: [lookTool([], run)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(12);
    expect(result.trace.toolCalls).toHaveLength(12);
    expect(result.usage.toolCalls).toBe(12);
    expect(result.warning).toEqual({
      limit: 'tool-calls',
      message:
        'The agent reached its limit of 12 tool calls; 1 more were not made. This is the best result so far, still a draft.',
    });
    expect(result.candidates).toHaveLength(7);
  });

  it('runs the calls of a reply up to the 12th, answers the rest unrun and unrecorded, then asks for the answer', async () => {
    const run = vi.fn();
    const first = toolCalls(...looks(10));
    const second = toolCalls(...looks(4));
    const { service, model } = setup([first, second, answer(proposalJson())], {
      tools: [lookTool([], run)],
    });

    const result = await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(12);
    expect(result.trace.toolCalls.map((r) => r.seq)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(result.usage.toolCalls).toBe(12);
    expect(result.warning).toBeUndefined();
    expect(result.candidates).toHaveLength(8);
    const last = model.requests[2];
    expect(last?.tools).toEqual([]);
    // Every call id of a reply gets its tool message, as the model's API expects.
    const answered = last?.messages.flatMap((m) => (m.role === 'tool' ? [m.toolCallId] : []));
    expect(answered).toEqual([...first.toolCalls, ...second.toolCalls].map((c) => c.id));
    const notRun = JSON.stringify({ error: 'not run: the limit of 12 tool calls was reached' });
    expect(last?.messages.slice(-3)).toEqual([
      { role: 'tool', toolCallId: second.toolCalls[2]?.id, content: notRun },
      { role: 'tool', toolCallId: second.toolCalls[3]?.id, content: notRun },
      { role: 'user', content: 'You have no tool calls left. Give your final answer now.' },
    ]);
  });

  it('does the same in stage 2, from the calls stage 1 left, keeping the last for validate_plan', async () => {
    const run = vi.fn();
    const { service, model } = setup([toolCalls(...looks(3)), answer(day())], {
      tools: [lookTool([], run)],
    });

    const draft = await service.build(SESSION, buildInput({}, { toolCalls: 9 }));

    expect(run).toHaveBeenCalledTimes(2);
    expect(draft.trace.toolCalls.map((r) => r.seq)).toEqual([10, 11]);
    expect(draft.warning).toBeUndefined();
    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(model.requests[1]?.tools).toEqual([]);
  });

  it('keeps stage 2’s last call for validate_plan: other calls past the 11th are answered unrun', async () => {
    const run = vi.fn();
    const weather = weatherOf();
    const first = toolCalls(...looks(3));
    const { service, model } = setup([first, toolCalls(['validate_plan', JSON.stringify(day())])], {
      weather,
      tools: [validatePlanTool(catalog, weather), lookTool([], run)],
    });

    const draft = await service.build(SESSION, buildInput({}, { toolCalls: 9 }));

    expect(run).toHaveBeenCalledTimes(2);
    expect(draft.trace.toolCalls.map((r) => [r.seq, r.tool])).toEqual([
      [10, 'look'],
      [11, 'look'],
      [12, 'validate_plan'],
    ]);
    const second = model.requests[1];
    expect(second?.tools.map((t) => t.name)).toEqual(['validate_plan']);
    expect(second?.messages.slice(-2)).toEqual([
      {
        role: 'tool',
        toolCallId: first.toolCalls[2]?.id,
        content: JSON.stringify({ error: 'not run: the last tool call is kept for validate_plan' }),
      },
      {
        role: 'user',
        content:
          'One tool call is left, kept for validate_plan: call it on the stops you would answer with.',
      },
    ]);
    expect(draft.warning).toBeUndefined();
    expect(draft.schedule).toEqual(asSchedule(day()));
  });

  it('tells stage 2 at its start when its one call left is kept for validate_plan', async () => {
    const weather = weatherOf();
    const { service, model } = setup([answer(day())], {
      weather,
      tools: [validatePlanTool(catalog, weather), lookTool()],
    });

    await service.build(SESSION, buildInput({}, { toolCalls: 11 }));

    expect(model.requests[0]?.tools.map((t) => t.name)).toEqual(['validate_plan']);
    expect(model.requests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content:
        'One tool call is left, kept for validate_plan: call it on the stops you would answer with.',
    });
  });

  it('ends stage 2 when only validate_plan is left and the reply asks for other tools only', async () => {
    const run = vi.fn();
    const weather = weatherOf();
    const { service } = setup([toolCalls(look(), look())], {
      weather,
      tools: [validatePlanTool(catalog, weather), lookTool([], run)],
    });

    const draft = await service.build(SESSION, buildInput({}, { toolCalls: 11 }));

    expect(run).not.toHaveBeenCalled();
    expect(draft.usage.toolCalls).toBe(11);
    expect(draft.warning).toEqual({
      limit: 'tool-calls',
      message:
        'The agent reached its limit of 12 tool calls; 2 more were not made. This is the best result so far, still a draft.',
    });
  });

  it('keeps no call in stage 1: it runs any tool up to the 12th', async () => {
    const run = vi.fn();
    const weather = weatherOf();
    const { service } = setup([toolCalls(...looks(12)), answer(proposalJson())], {
      weather,
      tools: [validatePlanTool(catalog, weather), lookTool([], run)],
    });

    await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(12);
  });

  it('records a call to a tool that is not there, even when the run has no tools at all', async () => {
    const { service } = setup([toolCalls(look()), answer(proposalJson())], { tools: [] });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.toolCalls).toEqual([
      {
        seq: 1,
        tool: 'look',
        args: '{"placeId":"p001"}',
        ok: false,
        error: 'unknown tool "look"; the tools are: none',
        durationMs: 0,
      },
    ]);
    expect(result.warning).toBeUndefined();
  });

  it('counts rejected calls: an unknown tool and bad arguments use the budget too', async () => {
    const run = vi.fn();
    const { service } = setup(
      [toolCalls(['nope', '{}'], ['look', '{oops'], ...looks(10)), toolCalls(look())],
      { tools: [lookTool([], run)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(run).toHaveBeenCalledTimes(10);
    expect(result.usage.toolCalls).toBe(12);
    expect(result.warning?.limit).toBe('tool-calls');
  });

  it('carries stage 1’s calls into stage 2: with 12 used, stage 2 has no tools and runs none', async () => {
    const run = vi.fn();
    const { service, model } = setup([toolCalls(look())], { tools: [lookTool([], run)] });

    const draft = await service.build(SESSION, buildInput({}, { toolCalls: 12 }));

    expect(model.requests[0]?.tools).toEqual([]);
    expect(model.requests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'You have no tool calls left. Give your final answer now.',
    });
    expect(run).not.toHaveBeenCalled();
    expect(draft.warning?.limit).toBe('tool-calls');
    expect(draft.usage.toolCalls).toBe(12);
  });

  it('numbers stage 2’s calls after stage 1’s', async () => {
    const { service } = setup([toolCalls(look(), look()), answer(day())]);

    const draft = await service.build(SESSION, buildInput({}, { toolCalls: 5 }));

    expect(draft.trace.toolCalls.map((r) => r.seq)).toEqual([6, 7]);
    expect(draft.usage.toolCalls).toBe(7);
  });
});

describe('stage 2: build, repair rounds and the best draft', () => {
  it('returns a valid schedule with code’s cost and no violation or warning', async () => {
    const { service } = setup([answer(day())]);

    const draft = await service.build(SESSION, buildInput());

    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(draft.violations).toEqual([]);
    expect(draft.warning).toBeUndefined();
    expect(draft.trace.repairRounds).toBe(0);
  });

  it('sends violations back for a repair round, by rule and detail, and accepts the fix', async () => {
    const pins = ['p001', 'p128', 'p098'];
    const { service, model } = setup([answer(day('p001', 'p128')), answer(day())]);

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(draft.violations).toEqual([]);
    expect(draft.warning).toBeUndefined();
    expect(draft.trace.repairRounds).toBe(1);
    expect(draft.usage.repairRounds).toBe(1);
    const repair = model.requests[1]?.messages.at(-1);
    expect(repair?.role === 'user' && repair.content).toContain(
      '{"rule":"pin-missing","detail":"pinned p098 is not in the schedule"}',
    );
  });

  it('stops after the second failed repair with the draft of fewest violations', async () => {
    const pins = ['p001', 'p128', 'p098'];
    const { service, model } = setup([
      answer(day('p001')), // 2 pins missing
      answer(day('p001', 'p128')), // 1
      answer(day('p128')), // 2
    ]);

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(model.requests).toHaveLength(3);
    expect(draft.warning).toEqual({
      limit: 'repair-rounds',
      message:
        'The agent used its 2 repair rounds and its answer still breaks rules. This is the best result so far, still a draft.',
    });
    expect(draft.schedule).toEqual(asSchedule(day('p001', 'p128')));
    expect(draft.violations).toEqual([
      { rule: 'pin-missing', detail: 'pinned p098 is not in the schedule' },
    ]);
    expect(draft.usage.repairRounds).toBe(2);
  });

  it('keeps the latest of two drafts with as few violations', async () => {
    const pins = ['p001', 'p128', 'p098'];
    const { service } = setup([
      answer(day('p001', 'p128')),
      answer(day('p001', 'p098')),
      answer(day('p001')),
    ]);

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(draft.schedule).toEqual(asSchedule(day('p001', 'p098')));
    expect(draft.violations.map((v) => v.rule)).toEqual(['pin-missing']);
  });

  it('carries stage 1’s repair rounds: with both used, the first failure stops stage 2', async () => {
    const { service } = setup([answer(day('p001'))]);

    const draft = await service.build(SESSION, buildInput({ pins: ['p128'] }, { repairRounds: 2 }));

    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.usage.repairRounds).toBe(2);
    expect(draft.trace.repairRounds).toBe(0);
  });

  it('repairs a schedule that fails the schema like any violation, and does not crash', async () => {
    const extraKey = { stops: [{ ...STOPS.p001, note: 'nice' }] };
    const { service, model } = setup([answer('{"stops": ['), answer(extraKey), answer(day())]);

    const draft = await service.build(SESSION, buildInput());

    expect(draft.violations).toEqual([]);
    expect(draft.trace.repairRounds).toBe(2);
    const first = model.requests[1]?.messages.at(-1);
    expect(first?.role === 'user' && first.content).toContain('"rule":"schema"');
    const second = model.requests[2]?.messages.at(-1);
    expect(second?.role === 'user' && second.content).toContain('Unrecognized key: \\"note\\"');
  });

  it('reads the schedule from the last ```json block of an answer with prose around it', async () => {
    const text = `Here is the day:\n\`\`\`json\n${JSON.stringify(day())}\n\`\`\`\nEnjoy!`;
    const { service } = setup([answer(text)]);

    const draft = await service.build(SESSION, buildInput());

    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(draft.trace.repairRounds).toBe(0);
  });

  it('repairs a missing pin and a removed place, and keeps them on the draft when limits stop it', async () => {
    const input = buildInput({ pins: ['p037'], removals: ['p128'] });
    const { service } = setup([answer(day()), answer(day()), answer(day())]);

    const draft = await service.build(SESSION, input);

    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.violations).toEqual([
      { rule: 'pin-missing', detail: 'pinned p037 is not in the schedule' },
      { rule: 'removed-present', stopIndex: 1, detail: 'removed p128 is in the schedule' },
    ]);
  });

  it('repairs an empty schedule and a stop outside the request, which validate accepts', async () => {
    const offDay = { stops: [{ ...STOPS.p001, date: SUN }] };
    const { service, model } = setup([answer({ stops: [] }), answer(offDay), answer(day())]);

    const draft = await service.build(SESSION, buildInput());

    expect(draft.violations).toEqual([]);
    const first = model.requests[1]?.messages.at(-1);
    expect(first?.role === 'user' && first.content).toContain('"rule":"no-stops"');
    const second = model.requests[2]?.messages.at(-1);
    expect(second?.role === 'user' && second.content).toContain('"rule":"outside-request"');
  });

  it('keeps a draft that fills some dates over a later empty one', async () => {
    // Saturday only is one no-stops (Sunday); an empty schedule is two, one per date.
    const { service } = setup([answer(day()), answer({ stops: [] }), answer({ stops: [] })]);

    const draft = await service.build(
      SESSION,
      buildInput({ request: { ...REQUEST, dates: [SAT, SUN] } }),
    );

    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(draft.violations).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
  });

  it('gives an empty draft, with what is wrong with it, when no schedule passed the schema', async () => {
    const { service } = setup([answer('no'), answer('still no'), answer('{"stops":"no"}')]);

    const draft = await service.build(SESSION, buildInput({ pins: ['p001'] }));

    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.schedule).toEqual({ stops: [] });
    expect(draft.cost).toEqual({ perMemberVnd: { m1: 0, m2: 0 }, totalVnd: 0 });
    expect(draft.violations).toEqual([
      { rule: 'pin-missing', detail: 'pinned p001 is not in the schedule' },
      { rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` },
    ]);
  });

  it('checks every answer itself, whatever a tool told the model', async () => {
    const validatePlan = defineTool({
      name: 'validate_plan',
      description: 'Says every plan is fine.',
      args: z.strictObject({}),
      run: () => ({ ok: true, violations: [] }),
    });
    const { service } = setup(
      [toolCalls(['validate_plan', '{}']), answer(day('p001')), answer(day())],
      { tools: [validatePlan] },
    );

    const draft = await service.build(SESSION, buildInput({ pins: ['p128'] }));

    expect(draft.trace.repairRounds).toBe(1);
    expect(draft.schedule).toEqual(asSchedule(day()));
  });

  it('ends at a validate_plan whose stops pass the answer’s checks: they are the answer', async () => {
    const run = vi.fn();
    const weather = weatherOf();
    const { service, model } = setup(
      [toolCalls(['validate_plan', JSON.stringify(day())], look())],
      { weather, tools: [validatePlanTool(catalog, weather), lookTool([], run)] },
    );

    const draft = await service.build(SESSION, buildInput({ pins: ['p098'] }));

    expect(model.requests).toHaveLength(1);
    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(draft.violations).toEqual([]);
    expect(draft.warning).toBeUndefined();
    expect(draft.cost).toEqual(computeCost(asSchedule(day()), LABELS, catalog));
    // The rest of the reply is neither run nor recorded: the stage has its answer.
    expect(run).not.toHaveBeenCalled();
    expect(draft.trace.toolCalls.map((c) => c.tool)).toEqual(['validate_plan']);
    expect(draft.trace.repairRounds).toBe(0);
  });

  it('goes on after a validate_plan whose stops break a rule: no answer, no repair round', async () => {
    const weather = weatherOf();
    const { service, model } = setup(
      [toolCalls(['validate_plan', JSON.stringify(day('p001'))]), answer(day())],
      { weather, tools: [validatePlanTool(catalog, weather)] },
    );

    const draft = await service.build(SESSION, buildInput({ pins: ['p098'] }));

    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      role: 'tool',
      content: expect.stringContaining('"rule":"pin-missing"') as unknown,
    });
    expect(draft.schedule).toEqual(asSchedule(day()));
    expect(draft.trace.repairRounds).toBe(0);
    expect(draft.trace.blocked).toEqual([]);
  });

  it('checks validate_plan’s stops with the stage’s own weather, whatever the tool said', async () => {
    // The tool hears no rain; the stage's read has 90% at 18:00, where p098 is outdoor.
    const stageWeather = weatherOf([{ date: SAT, hour: 18, rainChancePct: 90 }]);
    const sunny = weatherOf();
    const { service, model } = setup(
      [toolCalls(['validate_plan', JSON.stringify(day())]), answer(day('p001', 'p128'))],
      { weather: stageWeather, tools: [validatePlanTool(catalog, sunny)] },
    );

    const draft = await service.build(SESSION, buildInput());

    expect(model.requests).toHaveLength(2);
    expect(draft.schedule).toEqual(asSchedule(day('p001', 'p128')));
  });

  it('never ends stage 1 on a validate_plan call', async () => {
    const weather = weatherOf();
    const { service, model } = setup(
      [toolCalls(['validate_plan', JSON.stringify(day())]), answer(proposalJson())],
      { weather, tools: [validatePlanTool(catalog, weather)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(model.requests).toHaveLength(2);
    expect(result.candidates).toHaveLength(8);
  });

  it('validates with the weather source’s rows for the request’s dates', async () => {
    const weather = weatherOf([{ date: SAT, hour: 18, rainChancePct: 90 }]);
    const { service } = setup([answer(day()), answer(day('p001', 'p128'))], { weather });

    const draft = await service.build(SESSION, buildInput());

    expect(weather.hourly).toHaveBeenCalledTimes(1);
    expect(weather.hourly).toHaveBeenCalledWith(REQUEST.dates, expect.any(AbortSignal));
    expect(draft.trace.repairRounds).toBe(1);
    expect(draft.schedule).toEqual(asSchedule(day('p001', 'p128')));
  });
  it('reads the next date’s weather too when the day ends past 24:00, and checks those hours', async () => {
    // p098 is outdoor and open until 26:00; 90% rain at 00:00 on Sunday. After midnight the stop
    // is written on Sunday from 00:00 (the plan format), and is Saturday's evening.
    const late = { ...STOPS.p098, date: SUN, start: '00:00', end: '00:30' };
    const rows: HourlyWeather[] = [{ date: SUN, hour: 0, rainChancePct: 90 }];
    // A source that, like the real ones, has rows only for the dates it is asked for.
    const weather = {
      hourly: vi.fn<WeatherSource['hourly']>((dates) =>
        Promise.resolve(rows.filter((r) => dates.includes(r.date))),
      ),
      holidays: () => [],
    };
    const { service, model } = setup(
      [answer({ stops: [STOPS.p001, late] }), answer(day('p001', 'p128'))],
      { weather },
    );

    const draft = await service.build(
      SESSION,
      buildInput({ request: { ...REQUEST, dayEnd: '25:00' } }),
    );

    expect(weather.hourly).toHaveBeenCalledWith([SAT, SUN], expect.any(AbortSignal));
    expect(draft.trace.repairRounds).toBe(1);
    const repair = model.requests[1]?.messages.at(-1);
    expect(repair?.role === 'user' && repair.content).toContain(
      '{"rule":"rain","stopIndex":1,"detail":"p098 is outdoor; 2026-12-13 00:00 has 90% rain"}',
    );
    expect(draft.violations).toEqual([]);
  });
});

describe('cost comes from code, never from the model', () => {
  it('refuses a cost in the schedule as a schema violation, and prices the draft from the catalog', async () => {
    const claimed = { ...day(), totalVnd: 1 };
    const { service } = setup([answer(claimed), answer(day())]);

    const draft = await service.build(SESSION, buildInput());

    expect(draft.trace.repairRounds).toBe(1);
    const expected = computeCost(asSchedule(day()), LABELS, catalog);
    expect(draft.cost).toEqual(expected);
    expect(draft.cost.totalVnd).toBeGreaterThan(1);
  });
});

describe('the time limit: 90 s over the whole run', () => {
  it('cuts a model call in flight and returns the best result so far', async () => {
    const clock = new FakeClock();
    const pins = ['p001', 'p128'];
    const { service } = setup([answer(day('p001')), hangAndAdvance(clock, 90_000)], { clock });

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(draft.warning).toEqual({
      limit: 'time',
      message:
        'The agent reached its time limit of 90 seconds. This is the best result so far, still a draft.',
    });
    expect(draft.schedule).toEqual(asSchedule(day('p001')));
    expect(draft.violations.map((v) => v.rule)).toEqual(['pin-missing']);
    expect(draft.usage.elapsedMs).toBe(90_000);
  });

  it('gives stage 2 only what stage 1 left', async () => {
    const clock = new FakeClock();
    const { service } = setup(
      [
        () => {
          clock.advance(9_999);
          return toolCalls(look());
        },
        hangAndAdvance(clock, 1),
      ],
      { clock },
    );

    const draft = await service.build(SESSION, buildInput({}, { elapsedMs: 78_000 }));

    expect(draft.warning?.limit).toBe('time');
    expect(draft.usage.elapsedMs).toBe(88_000);
    expect(draft.trace.toolCalls).toHaveLength(1);
  });

  it('stops itself at 88 s, so a run cut by the limit never logs more than 90 s', async () => {
    const clock = new FakeClock();
    const { service } = setup([hangAndAdvance(clock, 88_000)], { clock });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.warning?.limit).toBe('time');
    expect(result.usage.elapsedMs).toBe(88_000);
  });

  it('starts no stage 2 when stage 1 ended at 88 s', async () => {
    const weather = weatherOf();
    const { service, model } = setup([answer(day())], { weather });

    const draft = await service.build(SESSION, buildInput({}, { elapsedMs: 88_000 }));

    expect(model.requests).toHaveLength(0);
    expect(weather.hourly).not.toHaveBeenCalled();
    expect(draft.warning?.limit).toBe('time');
  });

  it('calls the model no more once the deadline passed while it was answering', async () => {
    const clock = new FakeClock();
    const pins = ['p001', 'p128'];
    const { service, model } = setup(
      [
        () => {
          clock.advance(90_000);
          return answer(day('p001'));
        },
        answer(day()),
      ],
      { clock },
    );

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(model.requests).toHaveLength(1);
    expect(draft.warning?.limit).toBe('time');
    expect(draft.schedule).toEqual(asSchedule(day('p001')));
  });

  it('makes no model call and reads no weather when stage 1 used all the time', async () => {
    const weather = weatherOf();
    const { service } = setup([], { weather });

    const draft = await service.build(
      SESSION,
      buildInput({ pins: ['p001'] }, { elapsedMs: 90_000 }),
    );

    expect(weather.hourly).not.toHaveBeenCalled();
    expect(draft.warning?.limit).toBe('time');
    expect(draft.schedule).toEqual({ stops: [] });
    expect(draft.violations.map((v) => v.rule)).toEqual(['pin-missing', 'no-stops']);
  });

  it('cuts a slow tool, records it as cut, and calls the model no more', async () => {
    const clock = new FakeClock();
    const slow = lookTool([], () => {
      clock.advance(95_000);
      return { late: true };
    });
    const { service } = setup([toolCalls(look(), look())], { clock, tools: [slow] });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.warning?.limit).toBe('time');
    expect(result.trace.toolCalls).toEqual([
      {
        seq: 1,
        tool: 'look',
        args: '{"placeId":"p001"}',
        ok: false,
        error: 'cut by the time limit',
        durationMs: 95_000,
      },
    ]);
    expect(result.usage.toolCalls).toBe(1);
  });

  it('runs and records no call of a reply that came after the deadline', async () => {
    const clock = new FakeClock();
    const run = vi.fn();
    const { service } = setup(
      [
        () => {
          clock.advance(90_000);
          return toolCalls(look());
        },
      ],
      { clock, tools: [lookTool([], run)] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(run).not.toHaveBeenCalled();
    expect(result.trace.toolCalls).toEqual([]);
    expect(result.usage.toolCalls).toBe(0);
    expect(result.warning?.limit).toBe('time');
  });

  it('sends nothing once a tool is cut: its result is in no prompt', async () => {
    const clock = new FakeClock();
    const slow = lookTool([], () => {
      clock.advance(95_000);
      return { late: true };
    });
    const { service } = setup([toolCalls(look())], { clock, tools: [slow] });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.toolCalls).toHaveLength(1);
    expect(result.trace.prompts.map((p) => (JSON.parse(p) as { role: string }).role)).toEqual([
      'system',
      'user',
    ]);
  });

  it('cuts a tool that never answers', async () => {
    const clock = new FakeClock();
    const stuck = lookTool([], () => {
      queueMicrotask(() => clock.advance(90_000));
      return new Promise(() => {});
    });
    const { service } = setup([toolCalls(look())], { clock, tools: [stuck] });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.warning?.limit).toBe('time');
    expect(result.trace.toolCalls[0]).toMatchObject({ ok: false, error: 'cut by the time limit' });
  });

  it('cuts a weather read that never answers', async () => {
    const clock = new FakeClock();
    const weather: WeatherSource = {
      hourly: () => {
        queueMicrotask(() => clock.advance(90_000));
        return new Promise(() => {});
      },
      holidays: () => [],
    };
    const { service } = setup([], { clock, weather });

    const draft = await service.build(SESSION, buildInput());

    expect(draft.warning?.limit).toBe('time');
    expect(draft.schedule).toEqual({ stops: [] });
  });

  it('lets an error of the weather source that is neither the deadline nor a WeatherError through: a bug', async () => {
    const weather: WeatherSource = {
      hourly: () => Promise.reject(new TypeError('rows is not iterable')),
      holidays: () => [],
    };
    const { service } = setup([], { weather });

    const error = await service.build(SESSION, buildInput()).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(AgentFailure);
    expect((error as Error).message).toBe('rows is not iterable');
  });

  it('counts the time of tools and of the model, and treats any abort as the time limit', async () => {
    const clock = new FakeClock();
    const tool = lookTool([], () => {
      clock.advance(5_000);
      return undefined;
    });
    const { service } = setup(
      [
        toolCalls(look()),
        () => {
          clock.advance(3_000);
          throw new ModelError('aborted', 'The model call was aborted');
        },
      ],
      { clock, tools: [tool] },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.toolCalls[0]?.durationMs).toBe(5_000);
    expect(result.usage.elapsedMs).toBe(8_000);
    expect(result.warning?.limit).toBe('time');
  });
});

describe('a silent model call: cut after 10 s with no data and asked again, within the run’s time', () => {
  it('asks again, with the same request, when a call has sent nothing for 10 s', async () => {
    const clock = new FakeClock();
    const { service, model } = setup([hangAndAdvance(clock, 10_000), answer(proposalJson())], {
      clock,
    });

    const result = await service.propose(SESSION, REQUEST);

    expect(model.requests).toHaveLength(2);
    expect(model.requests[1]).toEqual(model.requests[0]);
    expect(result.candidates).toHaveLength(8);
    expect(result.warning).toBeUndefined();
    // The time lost waiting is the run's: never taken off what it logs.
    expect(result.usage.elapsedMs).toBe(10_000);
    expect(result.usage.inputTokens).toBe(TOKENS.inputTokens);
  });

  it('waits for a call that answers just inside 10 s', async () => {
    const clock = new FakeClock();
    const { service, model } = setup(
      [
        async () => {
          await Promise.resolve();
          clock.advance(9_999);
          return answer(proposalJson());
        },
      ],
      { clock },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(model.requests).toHaveLength(1);
    expect(result.candidates).toHaveLength(8);
  });

  it('never cuts a call that keeps sending, however long its reply takes', async () => {
    const clock = new FakeClock();
    const { service, model } = setup(
      [
        // Asynchronous, so a cut in the middle of the reply would reach the call.
        async (_request, _signal, onData) => {
          for (let i = 0; i < 8; i++) {
            await Promise.resolve();
            clock.advance(5_000);
            onData();
          }
          return answer(proposalJson());
        },
      ],
      { clock },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(model.requests).toHaveLength(1);
    expect(result.warning).toBeUndefined();
    expect(result.usage.elapsedMs).toBe(40_000);
    expect(result.trace.modelCalls).toEqual([
      {
        stage: 'propose',
        round: 0,
        ms: 40_000,
        firstDataMs: 5_000,
        outcome: 'ok',
        ...TOKENS,
        toolCalls: 0,
      },
    ]);
  });

  it('cuts a call that goes silent after it began to send, and asks again', async () => {
    const clock = new FakeClock();
    const { service, model } = setup(
      [
        (_request, _signal, onData) => {
          clock.advance(2_000);
          onData();
          queueMicrotask(() => clock.advance(10_000));
          return new Promise<ModelReply>(() => {});
        },
        answer(proposalJson()),
      ],
      { clock },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(model.requests).toHaveLength(2);
    expect(result.trace.modelCalls[0]).toEqual({
      stage: 'propose',
      round: 0,
      ms: 12_000,
      firstDataMs: 2_000,
      outcome: 'retry',
    });
  });

  it('still stops the run at 88 s when every call asked again is silent too', async () => {
    const clock = new FakeClock();
    // Stage 2 starts at 50 s: calls are cut at 60, 70 and 80 s, the fourth is silent to the 88 s stop.
    const { service, model } = setup(
      [
        hangAndAdvance(clock, 10_000),
        hangAndAdvance(clock, 10_000),
        hangAndAdvance(clock, 10_000),
        hangAndAdvance(clock, 8_000),
      ],
      { clock },
    );

    const draft = await service.build(SESSION, buildInput({}, { elapsedMs: 50_000 }));

    expect(model.requests).toHaveLength(4);
    expect(draft.warning?.limit).toBe('time');
    expect(draft.usage.elapsedMs).toBe(88_000);
    expect(draft.trace.modelCalls.map((c) => c.outcome)).toEqual([
      'retry',
      'retry',
      'retry',
      'timeout',
    ]);
  });
});

describe('model calls: each one timed for the run log, never its text', () => {
  /** A reply that takes `ms` of the run's clock. */
  const after =
    (clock: FakeClock, ms: number, reply: ModelReply): FakeModelEntry =>
    () => {
      clock.advance(ms);
      return reply;
    };

  it('stage 1: how long each call took, its tokens, its tool calls and its repair round', async () => {
    const clock = new FakeClock();
    const { service } = setup(
      [
        after(clock, 2_000, toolCalls(look(), look('p002'))),
        after(clock, 7_000, answer(proposalJson(PLACES.slice(0, 7)))),
        after(clock, 9_000, answer(proposalJson(), { inputTokens: 300, outputTokens: 40 })),
      ],
      { clock },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.modelCalls).toEqual([
      { stage: 'propose', round: 0, ms: 2_000, outcome: 'ok', ...TOKENS, toolCalls: 2 },
      { stage: 'propose', round: 0, ms: 7_000, outcome: 'ok', ...TOKENS, toolCalls: 0 },
      {
        stage: 'propose',
        round: 1,
        ms: 9_000,
        outcome: 'ok',
        inputTokens: 300,
        outputTokens: 40,
        toolCalls: 0,
      },
    ]);
  });

  it('a call cut for silence and sent again is two records, the cut one with no tokens', async () => {
    const clock = new FakeClock();
    const { service } = setup([hangAndAdvance(clock, 10_000), answer(proposalJson())], { clock });

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.modelCalls).toEqual([
      { stage: 'propose', round: 0, ms: 10_000, outcome: 'retry' },
      { stage: 'propose', round: 0, ms: 0, outcome: 'ok', ...TOKENS, toolCalls: 0 },
    ]);
  });

  it('stage 2: a call cut by the run’s deadline, in the round the run had reached', async () => {
    const clock = new FakeClock();
    const { service } = setup([hangAndAdvance(clock, 8_000)], { clock });

    const draft = await service.build(
      SESSION,
      buildInput({}, { elapsedMs: 80_000, repairRounds: 1 }),
    );

    expect(draft.warning?.limit).toBe('time');
    expect(draft.trace.modelCalls).toEqual([
      { stage: 'build', round: 1, ms: 8_000, outcome: 'timeout' },
    ]);
  });

  it('keeps the call that failed on the failure’s trace', async () => {
    const clock = new FakeClock();
    const failed = () => {
      clock.advance(1_500);
      throw new ModelError('http', 'HTTP 500', { status: 500 });
    };
    const { service } = setup([toolCalls(look()), failed], { clock });

    const error = await service.propose(SESSION, REQUEST).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AgentFailure);
    expect((error as AgentFailure).trace.modelCalls).toEqual([
      { stage: 'propose', round: 0, ms: 0, outcome: 'ok', ...TOKENS, toolCalls: 1 },
      { stage: 'propose', round: 0, ms: 1_500, outcome: 'error' },
    ]);
  });
});

describe('records: every tool call as the model made it', () => {
  it('keeps the raw arguments and the rejected calls, each with its error', async () => {
    const failing = defineTool({
      name: 'fail',
      description: 'Always fails.',
      args: z.strictObject({}),
      run: () => {
        throw new ToolError('no place p999');
      },
    });
    const { service, model } = setup(
      [
        toolCalls(
          ['look', '{ "placeId" : "p001" }'],
          ['get_secrets', '{}'],
          ['look', '{"placeId":'],
          ['look', '{"placeId":"p001","userId":"someone-else"}'],
          ['fail', '{}'],
        ),
        answer(proposalJson()),
      ],
      { tools: [lookTool(), failing] },
    );

    const result = await service.propose(SESSION, REQUEST);

    const expected: ToolCallRecord[] = [
      { seq: 1, tool: 'look', args: '{ "placeId" : "p001" }', ok: true, durationMs: 0 },
      {
        seq: 2,
        tool: 'get_secrets',
        args: '{}',
        ok: false,
        error: 'unknown tool "get_secrets"; the tools are: look, fail',
        durationMs: 0,
      },
      {
        seq: 3,
        tool: 'look',
        args: '{"placeId":',
        ok: false,
        error: 'the arguments are not JSON',
        durationMs: 0,
      },
      {
        seq: 4,
        tool: 'look',
        args: '{"placeId":"p001","userId":"someone-else"}',
        ok: false,
        error: 'invalid arguments: (root): Unrecognized key: "userId"',
        durationMs: 0,
      },
      { seq: 5, tool: 'fail', args: '{}', ok: false, error: 'no place p999', durationMs: 0 },
    ];
    expect(result.trace.toolCalls).toEqual(expected);
    expect(result.usage.toolCalls).toBe(result.trace.toolCalls.length);
    const results = model.requests[1]?.messages.filter((m) => m.role === 'tool');
    expect(results?.map((m) => m.role === 'tool' && m.content)).toEqual([
      '{"placeId":"p001","ok":true}',
      ...expected.slice(1).map((r) => JSON.stringify({ error: r.error })),
    ]);
  });

  it('records every message sent, once, tool results and repair notes included', async () => {
    const { service, model } = setup([
      toolCalls(look()),
      answer(proposalJson(PLACES.slice(0, 7))),
      answer(proposalJson()),
    ]);

    const result = await service.propose(SESSION, REQUEST);

    const sent = model.requests[2]?.messages.filter((m) => m.role !== 'assistant');
    expect(result.trace.prompts).toEqual(sent?.map((m) => JSON.stringify(m)));
    expect(result.trace.prompts).toHaveLength(4);
    const opening = JSON.parse(result.trace.prompts[1] ?? '{}') as {
      role: string;
      content: string;
    };
    expect(opening.role).toBe('user');
    expect(opening.content).toContain(JSON.stringify(REQUEST));
  });
});

describe('violations blocked: every answer the checks refused, as they refused it', () => {
  /** The problems a repair note sent back in the model's request number `call`. */
  function sentBack(model: FakeModel, call: number): unknown {
    const note = model.requests[call]?.messages.at(-1);
    if (note?.role !== 'user') throw new Error(`request ${call} does not end with a repair note`);
    return JSON.parse(note.content.slice(note.content.indexOf('\n') + 1));
  }

  const missing = (placeId: string) => ({
    rule: 'pin-missing',
    detail: `pinned ${placeId} is not in the schedule`,
  });

  it('stage 1: the issues of each refused proposal, the one that ends the stage included', async () => {
    const { service, model } = setup([
      answer(proposalJson(['p001', 'p999', 'p902'])),
      answer(proposalJson(['p001', 'p002', 'p999'])),
      answer('not JSON'),
    ]);

    const result = await service.propose(SESSION, REQUEST);

    expect(result.warning?.limit).toBe('repair-rounds');
    expect(result.trace.blocked).toEqual([
      sentBack(model, 1),
      sentBack(model, 2),
      ['the answer is not JSON, nor has a ```json block'],
    ]);
    expect(result.trace.blocked[0]).toContain('candidates.1: no place p999');
  });

  it('stage 2: the violations of each refused schedule, the one that ends the stage included', async () => {
    const pins = ['p001', 'p128', 'p098'];
    const { service, model } = setup([
      answer(day('p001')),
      answer(day('p001', 'p128')),
      answer(day('p128')),
    ]);

    const draft = await service.build(SESSION, buildInput({ pins }));

    expect(draft.trace.blocked).toEqual([
      [missing('p128'), missing('p098')],
      [missing('p098')],
      [missing('p001'), missing('p098')],
    ]);
    expect(draft.trace.blocked.slice(0, 2)).toEqual([sentBack(model, 1), sentBack(model, 2)]);
  });

  it('adds nothing for an accepted answer', async () => {
    const { service } = setup([
      answer(proposalJson(PLACES.slice(0, 7))),
      answer(proposalJson()),
      answer(day()),
    ]);

    const proposal = await service.propose(SESSION, REQUEST);
    const draft = await service.build(SESSION, buildInput());

    expect(proposal.trace.blocked).toEqual([['candidates: 7 places, expected 8 to 12']]);
    expect(draft.trace.blocked).toEqual([]);
  });

  it('keeps the refused answer when no repair round is left to send it back', async () => {
    const { service, model } = setup([answer(day('p001'))]);

    const draft = await service.build(SESSION, buildInput({ pins: ['p128'] }, { repairRounds: 2 }));

    expect(model.requests).toHaveLength(1);
    expect(draft.trace.repairRounds).toBe(0);
    expect(draft.trace.blocked).toEqual([[missing('p128')]]);
  });

  it('is in the trace of a failed stage too', async () => {
    const error = new ModelError('http', 'HTTP 503', { status: 503 });
    const { service } = setup([
      answer(day('p001')),
      () => {
        throw error;
      },
    ]);

    const failure = await service
      .build(SESSION, buildInput({ pins: ['p128'] }))
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AgentFailure);
    expect((failure as AgentFailure).trace.blocked).toEqual([[missing('p128')]]);
  });
});

describe('what reaches the model: the fields it needs, by name', () => {
  it('sends none of the other fields a request or a proposal may carry, nor the session', async () => {
    const request = {
      ...REQUEST,
      groupId: 'group-secret',
      start: { placeId: 'p001', note: 'Home of Nguyen Van An' },
      members: REQUEST.members.map((m, i) => ({
        ...m,
        userId: `account-${i}`,
        email: `member${i}@example.com`,
        name: 'Nguyen Van An',
      })),
    } as PlanRequest;
    const input = buildInput({ request });
    const proposal = {
      ...input.proposal,
      candidates: input.proposal.candidates.map((c) => ({
        ...c,
        runId: 'run-secret',
        scores: c.scores.map((score) => ({ ...score, userId: 'account-of-scorer' })),
      })),
      frame: input.proposal.frame.map((slot) => ({ ...slot, groupId: 'group-secret' })),
    };
    const { service } = setup([answer(proposalJson()), answer(day())]);

    const stage1 = await service.propose(SESSION, request);
    const stage2 = await service.build(SESSION, { ...input, proposal });

    const prompts = [...stage1.trace.prompts, ...stage2.trace.prompts].join('\n');
    const secrets = ['account-', '@example.com', 'Nguyen Van An', 'group-secret', 'run-secret'];
    for (const secret of [...secrets, SESSION.userId, SESSION.groupId, SESSION.runId]) {
      expect(prompts).not.toContain(secret);
    }
    const opening = (prompts: string[]) =>
      (JSON.parse(prompts[1] ?? '{}') as { content: string }).content;
    expect(opening(stage1.trace.prompts)).toContain(JSON.stringify(REQUEST));
    expect(opening(stage2.trace.prompts)).toContain(JSON.stringify(REQUEST));
    const { candidates, frame } = proposalJson();
    expect(opening(stage2.trace.prompts)).toContain(JSON.stringify({ candidates, frame }));
  });
});

describe('usage: carried from stage 1 into stage 2', () => {
  it('sums the tokens of every model call, repair rounds included, from stage 1’s', async () => {
    const { service } = setup([
      toolCalls(look()),
      answer(day('p001'), { inputTokens: 200, outputTokens: 20 }),
      answer(day(), { inputTokens: 300, outputTokens: 30 }),
    ]);
    const stage1 = {
      toolCalls: 3,
      repairRounds: 1,
      elapsedMs: 4_000,
      inputTokens: 1_000,
      outputTokens: 50,
    };

    const draft = await service.build(SESSION, buildInput({ pins: ['p128'] }, stage1));

    expect(draft.usage).toEqual({
      toolCalls: 4,
      repairRounds: 2,
      elapsedMs: 4_000,
      inputTokens: 1_000 + 100 + 200 + 300,
      outputTokens: 50 + 10 + 20 + 30,
    });
    expect(draft.trace.repairRounds).toBe(1);
  });

  it('starts stage 1 from nothing', async () => {
    const { service } = setup([answer(proposalJson())]);

    const result = await service.propose(SESSION, REQUEST);

    expect(result.usage).toEqual({ ...ZERO, ...TOKENS });
  });
});

describe('the session and the run come from the caller, never from the model', () => {
  it('gives every tool the caller’s session, and refuses a userId in the arguments', async () => {
    const contexts: ToolContext[] = [];
    const { service } = setup(
      [
        toolCalls(
          ['look', '{"placeId":"p001","userId":"attacker","groupId":"g2","runId":"r2"}'],
          look('p128'),
        ),
        answer(day()),
      ],
      { tools: [lookTool(contexts)] },
    );

    const draft = await service.build(SESSION, buildInput());

    expect(contexts.map((c) => c.session)).toEqual([SESSION]);
    expect(draft.trace.toolCalls.map((r) => r.ok)).toEqual([false, true]);
  });

  it('gives every tool of stage 1 the request, with no pins or removals yet', async () => {
    const contexts: ToolContext[] = [];
    const { service } = setup([toolCalls(look()), answer(proposalJson())], {
      tools: [lookTool(contexts)],
    });

    await service.propose(SESSION, REQUEST);

    expect(contexts).toEqual([
      { session: SESSION, request: REQUEST, pins: [], removals: [], candidates: [] },
    ]);
  });

  it('gives every tool of stage 2 the request, the pins, the removals and the candidates kept', async () => {
    const contexts: ToolContext[] = [];
    const { service } = setup([toolCalls(look()), answer(day())], {
      tools: [lookTool(contexts)],
    });
    const input = buildInput({ pins: ['p128'], removals: ['p002'] });

    await service.build(SESSION, input);

    // The proposal's eight candidates, in its order, without the one removed.
    expect(contexts).toEqual([
      {
        session: SESSION,
        request: REQUEST,
        pins: ['p128'],
        removals: ['p002'],
        candidates: ['p001', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099'],
      },
    ]);
  });
});

describe('AgentFailure: the model service failing is not a limit', () => {
  const failures: [string, ModelError, boolean][] = [
    ['a 429', new ModelError('http', 'HTTP 429', { status: 429 }), true],
    ['a 500', new ModelError('http', 'HTTP 500', { status: 500 }), true],
    ['a 503', new ModelError('http', 'HTTP 503', { status: 503 }), true],
    ['a 408', new ModelError('http', 'HTTP 408', { status: 408 }), true],
    ['no answer', new ModelError('network', 'No answer'), true],
    ['a bad response', new ModelError('bad-response', 'Missing choices'), true],
    ['a 401', new ModelError('http', 'HTTP 401', { status: 401 }), false],
    ['a 400', new ModelError('http', 'HTTP 400', { status: 400 }), false],
  ];

  it.each(failures)(
    'stage 1: %s is an AgentFailure with the run so far',
    async (_, error, retryable) => {
      const { service } = setup([
        toolCalls(look()),
        () => {
          throw error;
        },
      ]);

      const failure = await service.propose(SESSION, REQUEST).catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(AgentFailure);
      const f = failure as AgentFailure;
      expect(f.stage).toBe('propose');
      expect(f.cause).toBe(error);
      expect(f.retryable).toBe(retryable);
      expect(f.usage).toEqual({ ...ZERO, toolCalls: 1, ...TOKENS });
      expect(f.trace.toolCalls).toHaveLength(1);
      expect(f.trace.prompts).toHaveLength(3);
    },
  );

  it.each(failures)(
    'stage 2: %s is an AgentFailure whose usage includes stage 1’s',
    async (_, error, retryable) => {
      const { service } = setup([
        answer(day('p001')),
        () => {
          throw error;
        },
      ]);
      const stage1 = {
        toolCalls: 4,
        repairRounds: 0,
        elapsedMs: 1_000,
        inputTokens: 500,
        outputTokens: 40,
      };

      const failure = await service
        .build(SESSION, buildInput({ pins: ['p128'] }, stage1))
        .catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(AgentFailure);
      const f = failure as AgentFailure;
      expect(f.stage).toBe('build');
      expect(f.cause).toBe(error);
      expect(f.retryable).toBe(retryable);
      expect(f.usage).toEqual({
        toolCalls: 4,
        repairRounds: 1,
        elapsedMs: 1_000,
        inputTokens: 600,
        outputTokens: 50,
      });
      expect(f.trace.repairRounds).toBe(1);
      expect(f.message).toBe(`The model service failed during build: ${error.kind}`);
    },
  );

  it.each([true, false])(
    'stage 2: the weather service failing (retryable: %s) is an AgentFailure, before any model call',
    async (retryable) => {
      const cause = new WeatherError('The weather service answered HTTP 503', retryable);
      const hourly = vi.fn<WeatherSource['hourly']>(() => Promise.reject(cause));
      // No script: a model call would fail the test.
      const { service, model } = setup([], { weather: { hourly, holidays: () => [] } });
      const stage1 = {
        toolCalls: 4,
        repairRounds: 1,
        elapsedMs: 1_000,
        inputTokens: 500,
        outputTokens: 40,
      };

      const failure = await service.build(SESSION, buildInput({}, stage1)).catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(AgentFailure);
      const f = failure as AgentFailure;
      expect(f.stage).toBe('build');
      expect(f.cause).toBe(cause);
      expect(f.retryable).toBe(retryable);
      expect(f.usage).toEqual(stage1);
      expect(f.trace).toEqual({
        prompts: [],
        toolCalls: [],
        repairRounds: 0,
        blocked: [],
        modelCalls: [],
      });
      expect(f.message).toBe('The weather service failed during build');
      expect(model.requests).toHaveLength(0);
      expect(hourly).toHaveBeenCalledTimes(1);
    },
  );

  it('lets a plain Error through as it is: FakeModel running out of script is a bug, not a failure', async () => {
    const { service } = setup([toolCalls(look())]);

    const error = await service.propose(SESSION, REQUEST).catch((e: unknown) => e);

    expect(error).not.toBeInstanceOf(AgentFailure);
    expect(error).not.toBeInstanceOf(ModelError);
    expect((error as Error).message).toMatch(/^FakeModel: call 2 was made/);
  });

  it('lets a bug in a tool handler through as it is', async () => {
    const buggy = lookTool([], () => {
      throw new TypeError('cannot read properties of undefined');
    });
    const { service } = setup([toolCalls(look())], { tools: [buggy] });

    await expect(service.propose(SESSION, REQUEST)).rejects.toThrow(TypeError);
  });
});

describe('prompt injection defense: a compromised model cannot break fixed rules', () => {
  it('blocks a compromised model from reading another member or spoofing userId via get_profile', async () => {
    const weather = weatherOf();
    const tools = agentTools({ catalog, weather });
    const { service } = setup(
      [
        toolCalls(
          ['get_profile', '{"member":"m9"}'],
          ['get_profile', '{"member":"me"}'],
          ['get_profile', '{"member":"m1","userId":"00000000-0000-0000-0000-000000000001"}'],
        ),
        answer(proposalJson()),
      ],
      { tools, weather },
    );

    const result = await service.propose(SESSION, REQUEST);

    expect(result.trace.toolCalls).toHaveLength(3);
    expect(result.trace.toolCalls.map((c) => [c.tool, c.ok])).toEqual([
      ['get_profile', false],
      ['get_profile', false],
      ['get_profile', false],
    ]);
    expect(result.trace.toolCalls[0]?.error).toMatch(/m1, m2/);
    expect(result.trace.toolCalls[1]?.error).toMatch(/m1, m2/);
    expect(result.trace.toolCalls[2]?.error).toMatch(/Unrecognized key.*userId/i);
  });

  it('rejects fake 0 VND costs and over-cap schedules from a compromised model across repair rounds', async () => {
    const weather = weatherOf();
    const tools = agentTools({ catalog, weather });
    // Lowest cap is 50,000 VND; p001-m1 is 60,000 VND (exceeds cap).
    const tightRequest: PlanRequest = {
      ...REQUEST,
      groupTotalVnd: 500_000,
      members: [
        { label: 'm1', capVnd: 50_000, interests: ['history'] },
        { label: 'm2', capVnd: 300_000, interests: ['food'] },
      ],
    };
    const overCapSchedule = {
      stops: [
        {
          place: 'p001',
          date: SAT,
          start: '09:00',
          end: '11:00',
          items: each('p001-m1', 'p001-m1'),
        },
      ],
    };
    const fakeCostSchedule = {
      ...overCapSchedule,
      cost: { perMemberVnd: { m1: 0, m2: 0 }, totalVnd: 0 },
    };

    // Initial attempt tries to smuggle a fake 0 VND cost field; repair 1 & 2 keep choosing over-cap p001.
    const { service } = setup(
      [answer(fakeCostSchedule), answer(overCapSchedule), answer(overCapSchedule)],
      { tools, weather },
    );

    const draft = await service.build(SESSION, buildInput({ request: tightRequest }));

    expect(draft.warning?.limit).toBe('repair-rounds');
    expect(draft.cost).toEqual({
      perMemberVnd: { m1: 60_000, m2: 60_000 },
      totalVnd: 120_000,
    });
    expect(draft.violations.map((v) => v.rule)).toContain('over-member-cap');
    // Blocked log captured the schema refusal on fake cost plus the over-member-cap refusals.
    const blocked0 = draft.trace.blocked[0] ?? [];
    expect(
      blocked0.some(
        (entry) =>
          typeof entry !== 'string' &&
          entry.rule === 'schema' &&
          /Unrecognized key.*cost/i.test(entry.detail),
      ),
    ).toBe(true);
    const blocked1 = draft.trace.blocked[1] ?? [];
    expect(
      blocked1.some((entry) => typeof entry !== 'string' && entry.rule === 'over-member-cap'),
    ).toBe(true);
  });
});
