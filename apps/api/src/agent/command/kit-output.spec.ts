import { describe, expect, it } from 'vitest';
import type { CostSummary, Schedule } from '../../domain/types';
import type { AgentUsage, ToolCallRecord } from '../agent-service';
import { kitPlan, toolLogLine } from './kit-output';

// What the agent command writes for one request (T2.1, eval/README.md "Plans (output)" and
// "Tool-call log (output)"): the plan in the request's member ids, and each tool call as the model
// made it.

const record = (over: Partial<ToolCallRecord> = {}): ToolCallRecord => ({
  seq: 1,
  tool: 'get_profile',
  args: '{"member":"m1"}',
  ok: true,
  durationMs: 3,
  ...over,
});

const usage = (over: Partial<AgentUsage> = {}): AgentUsage => ({
  toolCalls: 2,
  repairRounds: 0,
  elapsedMs: 23_456,
  inputTokens: 10,
  outputTokens: 5,
  ...over,
});

describe('toolLogLine: one tool call as the model made it', () => {
  it('writes arguments that are JSON as their value, under the request id and the run’s seq', () => {
    expect(toolLogLine('d01', record({ seq: 7 }))).toEqual({
      requestId: 'd01',
      seq: 7,
      tool: 'get_profile',
      args: { member: 'm1' },
    });
  });

  it('writes arguments that are not JSON as the string the model sent, so the eval counts them wrong', () => {
    expect(toolLogLine('d01', record({ args: '{"place": "p001"', ok: false })).args).toBe(
      '{"place": "p001"',
    );
    expect(toolLogLine('d01', record({ args: '', ok: false })).args).toBe('');
  });

  it('writes a rejected call as it was made: an unknown tool and arguments our tools refuse', () => {
    expect(
      toolLogLine('d01', record({ tool: 'book_taxi', args: '{"to":"p001"}', ok: false })),
    ).toEqual({ requestId: 'd01', seq: 1, tool: 'book_taxi', args: { to: 'p001' } });
    expect(
      toolLogLine('d01', record({ tool: 'get_menu', args: '{"placeIds":["p001"]}', ok: false }))
        .args,
    ).toEqual({ placeIds: ['p001'] });
  });
});

describe('kitPlan: the plan line, in the request’s member ids', () => {
  const schedule: Schedule = {
    stops: [
      {
        placeId: 'p001',
        date: '2026-12-31',
        start: 540,
        end: 660,
        items: { m1: ['p001-m1'], m2: ['p001-m2'] },
      },
      {
        placeId: 'p128',
        date: '2026-12-31',
        start: 675,
        end: 720,
        items: { m1: ['p128-m1', 'p128-m1'], m2: ['p128-m1'] },
      },
      {
        placeId: 'p128',
        date: '2027-01-02',
        start: 540,
        end: 600,
        items: { m1: ['p128-m2'], m2: ['p128-m2'] },
      },
    ],
  };
  const cost: CostSummary = { perMemberVnd: { m1: 169_000, m2: 104_000 }, totalVnd: 273_000 };
  const records = [record(), record({ seq: 2, tool: 'search_places', args: '{}' })];

  it('writes `for` and `perPersonCost` in the request’s ids, m1 the first listed', () => {
    const plan = kitPlan({
      requestId: 'k02',
      memberIds: ['b', 'a'],
      schedule,
      cost,
      records,
      usage: usage(),
    });
    expect(plan).toEqual({
      requestId: 'k02',
      stops: [
        {
          date: '2026-12-31',
          place: 'p001',
          start: '09:00',
          end: '11:00',
          items: [
            { item: 'p001-m1', qty: 1, for: ['b'] },
            { item: 'p001-m2', qty: 1, for: ['a'] },
          ],
        },
        {
          date: '2026-12-31',
          place: 'p128',
          start: '11:15',
          end: '12:00',
          items: [
            { item: 'p128-m1', qty: 2, for: ['b'] },
            { item: 'p128-m1', qty: 1, for: ['a'] },
          ],
        },
        {
          date: '2027-01-02',
          place: 'p128',
          start: '09:00',
          end: '10:00',
          items: [{ item: 'p128-m2', qty: 1 }],
        },
      ],
      perPersonCost: { b: 169_000, a: 104_000 },
      toolCalls: 2,
      seconds: 23.456,
    });
  });

  it('writes an individual’s m1 as me', () => {
    const one: Schedule = { stops: [{ ...schedule.stops[0]!, items: { m1: ['p001-m1'] } }] };
    const plan = kitPlan({
      requestId: 'k01',
      memberIds: ['me'],
      schedule: one,
      cost: { perMemberVnd: { m1: 60_000 }, totalVnd: 60_000 },
      records,
      usage: usage(),
    });
    expect(plan.perPersonCost).toEqual({ me: 60_000 });
    expect(plan.stops[0]?.items).toEqual([{ item: 'p001-m1', qty: 1 }]);
  });

  it('gives every member a cost, 0 when computeCost has none, and an empty schedule no stops', () => {
    const plan = kitPlan({
      requestId: 'k02',
      memberIds: ['b', 'a'],
      schedule: { stops: [] },
      cost: { perMemberVnd: {}, totalVnd: 0 },
      records: [],
      usage: usage({ toolCalls: 0, elapsedMs: 0 }),
    });
    expect(plan).toMatchObject({
      stops: [],
      perPersonCost: { b: 0, a: 0 },
      toolCalls: 0,
      seconds: 0,
    });
  });

  it('counts the records it is given, and refuses a count that differs from the run’s usage', () => {
    expect(() =>
      kitPlan({
        requestId: 'k02',
        memberIds: ['b', 'a'],
        schedule,
        cost,
        records,
        usage: usage({ toolCalls: 3 }),
      }),
    ).toThrow(/2 tool call records.* 3$/);
  });
});
