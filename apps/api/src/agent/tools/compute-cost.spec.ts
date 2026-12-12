import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import { FakeClock } from '../../../test/helpers/fake-clock';
import { FakeModel } from '../../../test/helpers/fake-model';
import {
  REQUEST,
  SAT,
  SESSION,
  errorOf,
  itBehavesAsATool,
  resultOf,
  runContext,
  weatherSource,
} from '../../../test/helpers/tool-harness';
import type { ModelReply } from '../../model/model-client';
import { ModelAgentService } from '../model-agent.service';
import { computeCostTool } from './compute-cost';

const catalog = fixtureCatalog();
const tool = computeCostTool(catalog);

// Stops in the eval's plan format (eval/README.md), as the model writes them.
const p001 = {
  place: 'p001',
  date: SAT,
  start: '09:00',
  end: '11:00',
  // A full ticket for m1, the free one for m2.
  items: [
    { item: 'p001-m1', for: ['m1'] },
    { item: 'p001-m3', for: ['m2'] },
  ],
};
const p128 = {
  place: 'p128',
  date: SAT,
  start: '11:15',
  end: '12:00',
  items: [
    { item: 'p128-m1', for: ['m1'] },
    { item: 'p128-m3', for: ['m2'] },
  ],
};

describe('compute_cost', () => {
  itBehavesAsATool(() => computeCostTool(catalog), {
    name: 'compute_cost',
    valid: { stops: [p001] },
    invalid: { args: { stops: [{ ...p001, date: '12/12/2026' }] }, field: 'stops.0.date' },
    catalog,
  });

  it('sums the items chosen for each member, priced from the catalog', async () => {
    expect(await resultOf(tool, { stops: [p001, p128] })).toEqual({
      perMemberVnd: { m1: 60000 + 35000, m2: 0 + 45000 },
      totalVnd: 140000,
    });
  });

  it('never adds p001’s 60,000 ticket price: a free ticket item costs 0', async () => {
    const free = { ...p001, items: [{ item: 'p001-m3', for: ['m2'] }] };
    expect(await resultOf(tool, { stops: [free] })).toEqual({
      perMemberVnd: { m1: 0, m2: 0 },
      totalVnd: 0,
    });
  });

  it('counts an item that is not the stop’s 0', async () => {
    const items = [
      { item: 'p001-m99', for: ['m1'] },
      { item: 'p128-m1', for: ['m1'] },
    ];
    expect(await resultOf(tool, { stops: [{ ...p001, items }] })).toEqual({
      perMemberVnd: { m1: 0, m2: 0 },
      totalVnd: 0,
    });
  });

  it('gives an entry without `for` to every member, `qty` times each', async () => {
    const items = [{ item: 'p128-m1', qty: 2 }];
    expect(await resultOf(tool, { stops: [{ ...p128, items }] })).toEqual({
      perMemberVnd: { m1: 70000, m2: 70000 },
      totalVnd: 140000,
    });
  });

  it('refuses a member that is not in the run, naming it', async () => {
    const items = [{ item: 'p001-m1', for: ['m3'] }];
    expect(await errorOf(tool, { stops: [{ ...p001, items }] })).toBe(
      'invalid arguments: stops.0.items.0.for: m3 is not a member of this run (m1, m2)',
    );
  });

  it('reads the members from the caller’s request', async () => {
    const one = runContext({ request: { ...REQUEST, members: REQUEST.members.slice(0, 1) } });
    const everyone = [
      { ...p001, items: [{ item: 'p001-m1' }] },
      { ...p128, items: [{ item: 'p128-m1' }] },
    ];
    expect(await resultOf(tool, { stops: everyone }, one)).toEqual({
      perMemberVnd: { m1: 95000 },
      totalVnd: 95000,
    });
  });

  it('refuses a money field from the model, naming it', async () => {
    const error = await errorOf(tool, { stops: [{ ...p001, costVnd: 1 }] });
    expect(error).toBe('invalid arguments: stops.0: Unrecognized key: "costVnd"');
    expect(await errorOf(tool, { stops: [p001], totalVnd: 0 })).toContain('"totalVnd"');
  });

  it('refuses a malformed time and one past 24:00, naming it, without ending the run', async () => {
    expect(await errorOf(tool, { stops: [{ ...p001, start: '9:00' }] })).toBe(
      'invalid arguments: stops.0.start: expected HH:MM from 00:00 to 24:00',
    );
    expect(await errorOf(tool, { stops: [{ ...p001, end: '25:00' }] })).toBe(
      'invalid arguments: stops.0.end: expected HH:MM from 00:00 to 24:00',
    );
  });

  it('costs an empty schedule 0', async () => {
    expect(await resultOf(tool, { stops: [] })).toEqual({
      perMemberVnd: { m1: 0, m2: 0 },
      totalVnd: 0,
    });
  });

  it('tells the model in stage 2 the cost code then gives the draft, an item chosen 3 times too', async () => {
    const schedule = { stops: [{ ...p001, items: [{ item: 'p001-m1', qty: 3, for: ['m1'] }] }] };
    const reply = (text: string | null, args?: unknown): ModelReply => ({
      text,
      toolCalls: args
        ? [{ id: 'call-1', name: 'compute_cost', arguments: JSON.stringify(args) }]
        : [],
      finishReason: args ? 'tool_calls' : 'stop',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    const model = new FakeModel([reply(null, schedule), reply(JSON.stringify(schedule))]);
    const service = new ModelAgentService({
      model,
      catalog,
      weather: weatherSource(),
      tools: [computeCostTool(catalog)],
      clock: new FakeClock(),
    });
    // Both repair rounds used in stage 1: the first answer is the draft, whatever its violations.
    const usage = { toolCalls: 0, repairRounds: 2, elapsedMs: 0, inputTokens: 0, outputTokens: 0 };

    const draft = await service.build(SESSION, {
      request: REQUEST,
      proposal: { candidates: [], frame: [], usage },
      pins: [],
      removals: [],
    });
    // m2 has no item: a violation, not a cost.

    const sent = model.requests[1]?.messages.find((m) => m.role === 'tool');
    const told: unknown = JSON.parse(sent?.role === 'tool' ? sent.content : 'null');
    expect(draft.cost).toEqual({ perMemberVnd: { m1: 180000, m2: 0 }, totalVnd: 180000 });
    expect(told).toEqual(draft.cost);
  });
});
