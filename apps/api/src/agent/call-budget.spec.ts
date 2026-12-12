import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../test/helpers/fake-clock';
import { FakeModel } from '../../test/helpers/fake-model';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { REQUEST, SAT, SESSION, SUN, weatherSource } from '../../test/helpers/tool-harness';
import type { ModelReply } from '../model/model-client';
import { LIMITS } from './limits';
import { ModelAgentService } from './model-agent.service';
import { agentTools } from './tools';

// The 12-call budget with the eval's arguments (T1.11): get_menu takes one place and
// get_travel_time one pair, so search_places gives each place's menu and its minutes from the
// start and to the others listed. A two-date plan (as d04 and d10 of the dev set) through the real
// seven tools: one search and get_weather per date in stage 1, then one search, compute_cost and
// validate_plan in stage 2, and the draft passes every check. FakeModel, no network.

const catalog = fixtureCatalog();
const CANDIDATES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p128'];

let callId = 0;

function calls(...made: [name: string, args: unknown][]): ModelReply {
  return {
    text: null,
    toolCalls: made.map(([name, args]) => ({
      id: `call-${++callId}`,
      name,
      arguments: JSON.stringify(args),
    })),
    finishReason: 'tool_calls',
    usage: { inputTokens: 1, outputTokens: 1 },
  };
}

function answer(value: unknown): ModelReply {
  return {
    text: JSON.stringify(value),
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 1, outputTokens: 1 },
  };
}

const proposal = {
  candidates: CANDIDATES.map((placeId) => ({
    placeId,
    scores: REQUEST.members.map((m) => ({ member: m.label, score: 5, reason: 'From the tools.' })),
  })),
  frame: [{ date: SAT, timeOfDay: 'morning', placeIds: ['p001', 'p128'] }],
};

/** Saturday at p001 then p128, Sunday at p128, in the plan format: the items each member has. */
const each = (m1: string, m2: string) => [
  { item: m1, for: ['m1'] },
  { item: m2, for: ['m2'] },
];
const stops = [
  { place: 'p001', date: SAT, start: '09:00', end: '11:00', items: each('p001-m1', 'p001-m3') },
  { place: 'p128', date: SAT, start: '11:15', end: '12:00', items: each('p128-m1', 'p128-m3') },
  { place: 'p128', date: SUN, start: '11:15', end: '12:00', items: each('p128-m1', 'p128-m3') },
];

interface Found {
  places: {
    id: string;
    items: { itemId: string }[];
    minutesFromStart: number | null;
    minutesTo: Record<string, number>;
  }[];
}

describe('a two-date plan within the call budget, through the seven tools', () => {
  it('needs 6 of the 12 calls: one search in stage 2 gives every menu and every leg', async () => {
    const model = new FakeModel([
      calls(['search_places', {}], ['get_weather', { date: SAT }], ['get_weather', { date: SUN }]),
      answer(proposal),
      calls(['search_places', {}]),
      calls(['compute_cost', { stops }], ['validate_plan', { stops }]),
      answer({ stops }),
    ]);
    const weather = weatherSource();
    const service = new ModelAgentService({
      model,
      catalog,
      weather,
      tools: agentTools({ catalog, weather }),
      clock: new FakeClock(),
    });

    const proposed = await service.propose(SESSION, REQUEST);
    const draft = await service.build(SESSION, {
      request: REQUEST,
      proposal: proposed,
      pins: [],
      removals: [],
    });

    expect(proposed.warning).toBeUndefined();
    expect([...proposed.trace.toolCalls, ...draft.trace.toolCalls].map((c) => c.ok)).toEqual(
      Array.from({ length: 6 }, () => true),
    );
    expect(draft.usage.toolCalls).toBe(6);
    expect(LIMITS.toolCalls - draft.usage.toolCalls).toBe(6);
    expect(draft.warning).toBeUndefined();
    expect(draft.violations).toEqual([]);

    // What stage 2's one search told the model: the candidates kept first, each with its menu,
    // the minutes from the start (p001) for the first stop of each date, and the leg between.
    const told = model.requests[3]?.messages.find((m) => m.role === 'tool');
    const found = JSON.parse(told?.role === 'tool' ? told.content : 'null') as Found;
    expect(
      found.places
        .slice(0, CANDIDATES.length)
        .map((p) => p.id)
        .sort(),
    ).toEqual(CANDIDATES);
    const place = (id: string) => found.places.find((p) => p.id === id)!;
    for (const stop of stops) {
      const ids = place(stop.place).items.map((i) => i.itemId);
      for (const entry of stop.items) expect(ids).toContain(entry.item);
    }
    expect(place('p001').minutesFromStart).toBe(0);
    expect(place('p128').minutesFromStart).toBe(6);
    expect(place('p001').minutesTo.p128).toBe(6);
  });
});
