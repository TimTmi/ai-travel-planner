import { describe, expect, it } from 'vitest';
import { parsePlanStops, planStopsSchema } from './plan-stops.schema';
import { parseSchedule, toScheduleJson } from './schedule.schema';
import type { PlanRequest } from './types';

// The stops in the eval's plan format (eval/README.md, "Plans (output)"; eval.mjs `stopProblems`),
// as the model writes them for compute_cost, validate_plan and stage 2's answer, mapped to our
// Schedule. The shape is the eval's or stricter, never looser.

const SAT = '2026-12-12';
const SUN = '2026-12-13';
const MON = '2026-12-14';

const REQUEST: PlanRequest = {
  dates: [SAT],
  dayStart: '08:00',
  dayEnd: '21:00',
  start: { placeId: 'p001' },
  groupTotalVnd: 1_000_000,
  members: [
    { label: 'm1', capVnd: null, interests: [] },
    { label: 'm2', capVnd: null, interests: [] },
  ],
};

const stop = (over: Record<string, unknown> = {}) => ({
  date: SAT,
  place: 'p001',
  start: '09:00',
  end: '11:00',
  items: [{ item: 'p001-m1' }],
  ...over,
});

function schedule(stops: unknown[], request: PlanRequest = REQUEST) {
  const parsed = parsePlanStops({ stops }, request);
  if (!parsed.ok) throw new Error(parsed.issues.join('; '));
  return parsed.schedule;
}

function issues(stops: unknown, request: PlanRequest = REQUEST) {
  const parsed = parsePlanStops({ stops }, request);
  if (parsed.ok) throw new Error('expected the stops to be refused');
  return parsed.issues;
}

describe('parsePlanStops: the mapping to our schedule', () => {
  it('maps the place, the date and the times, in the order given', () => {
    expect(
      schedule([stop(), stop({ place: 'p128', start: '11:15', end: '12:00', items: [] })]),
    ).toEqual({
      stops: [
        {
          placeId: 'p001',
          date: SAT,
          start: 540,
          end: 660,
          items: { m1: ['p001-m1'], m2: ['p001-m1'] },
        },
        { placeId: 'p128', date: SAT, start: 675, end: 720, items: {} },
      ],
    });
  });

  it('gives an entry without `for` to every member, and one with `for` to those it lists', () => {
    const items = [
      { item: 'p001-m1', for: ['m1'] },
      { item: 'p001-m3', for: ['m2'] },
      { item: 'x' },
    ];
    expect(schedule([stop({ items })]).stops[0]?.items).toEqual({
      m1: ['p001-m1', 'x'],
      m2: ['p001-m3', 'x'],
    });
  });

  it('gives the item `qty` times to each member it is for, once without `qty`', () => {
    const items = [
      { item: 'p128-m1', qty: 2, for: ['m1'] },
      { item: 'p128-m3', for: ['m1', 'm2'] },
      { item: 'p128-m1', qty: 1, for: ['m1'] },
    ];
    expect(schedule([stop({ place: 'p128', items })]).stops[0]?.items).toEqual({
      m1: ['p128-m1', 'p128-m1', 'p128-m3', 'p128-m1'],
      m2: ['p128-m3'],
    });
  });

  it('refuses a member that is not in the run, `me` and another run’s label included, naming it', () => {
    const items = [
      { item: 'p001-m1', for: ['m1', 'm3'] },
      { item: 'p001-m1', for: ['me'] },
    ];
    expect(issues([stop(), stop({ items })])).toEqual([
      'stops.1.items.0.for: m3 is not a member of this run (m1, m2)',
      'stops.1.items.1.for: me is not a member of this run (m1, m2)',
    ]);
  });

  it('accepts an empty list of stops', () => {
    expect(schedule([])).toEqual({ stops: [] });
  });
});

describe('parsePlanStops: a stop after midnight is on the next date, never past 24:00', () => {
  it('keeps the next date as written when the day ends by 24:00, as in the agent command', () => {
    const request = { ...REQUEST, dayEnd: '24:00' };
    expect(
      schedule([stop({ date: SUN, start: '00:30', end: '01:00' })], request).stops[0],
    ).toMatchObject({ date: SUN, start: 30, end: 60 });
  });

  it('moves a stop before dayStart on the date after a requested date ending past 24:00 to that evening', () => {
    const request = { ...REQUEST, dayEnd: '25:00' };
    expect(
      schedule([stop({ date: SUN, start: '00:30', end: '01:00' })], request).stops[0],
    ).toMatchObject({ date: SAT, start: 1470, end: 1500 });
  });

  it('moves it when the next date is requested too: before dayStart it is still the evening before', () => {
    const request = { ...REQUEST, dates: [SAT, SUN], dayEnd: '25:00' };
    const stops = schedule(
      [stop({ date: SUN, start: '00:00', end: '00:45' }), stop({ date: SUN })],
      request,
    ).stops;
    expect(stops.map((s) => [s.date, s.start, s.end])).toEqual([
      [SAT, 1440, 1485],
      [SUN, 540, 660],
    ]);
  });

  it('does not move a stop when the date before is not requested: it stays outside the request', () => {
    const request = { ...REQUEST, dayEnd: '25:00' };
    expect(
      schedule([stop({ date: MON, start: '00:30', end: '01:00' })], request).stops[0],
    ).toMatchObject({ date: MON, start: 30, end: 60 });
  });

  it('does not move a stop that starts at dayStart', () => {
    const request = { ...REQUEST, dates: [SAT, SUN], dayStart: '08:00', dayEnd: '25:00' };
    expect(
      schedule([stop({ date: SUN, start: '08:00', end: '09:00' })], request).stops[0],
    ).toMatchObject({ date: SUN, start: 480, end: 540 });
  });

  it('moves a stop that ends at dayStart', () => {
    const request = { ...REQUEST, dayEnd: '26:00' };
    expect(
      schedule([stop({ date: SUN, start: '07:00', end: '08:00' })], request).stops[0],
    ).toMatchObject({ date: SAT, start: 1860, end: 1920 });
  });

  it('does not move a stop that crosses dayStart, so none ends at 48:00, which our format refuses', () => {
    const request = { ...REQUEST, dayEnd: '26:00' };
    const stops = schedule(
      [
        stop({ date: SUN, start: '07:00', end: '09:00' }),
        stop({ date: SUN, start: '07:00', end: '24:00' }),
      ],
      request,
    ).stops;
    expect(stops.map((s) => [s.date, s.start, s.end])).toEqual([
      [SUN, 420, 540],
      [SUN, 420, 1440],
    ]);
    expect(parseSchedule(toScheduleJson({ stops })).ok).toBe(true);
  });

  it('does not move a stop from dayStart on', () => {
    const request = { ...REQUEST, dates: [SAT, SUN], dayStart: '00:00', dayEnd: '25:00' };
    expect(
      schedule([stop({ date: SUN, start: '00:30', end: '01:00' })], request).stops[0],
    ).toMatchObject({ date: SUN, start: 30, end: 60 });
  });
});

describe('planStopsSchema: the eval’s shape of a stop (eval.mjs stopProblems), or stricter', () => {
  const ok = (stops: unknown[]) => planStopsSchema.safeParse({ stops }).success;

  it('accepts what the eval accepts: 00:00 to 24:00, `qty` and `for` optional', () => {
    expect(ok([stop({ start: '00:00', end: '24:00' })])).toBe(true);
    expect(ok([stop({ start: '23:00', end: '23:59' })])).toBe(true);
    expect(ok([stop({ items: [{ item: 'p001-m1', qty: 3, for: ['m1', 'm2'] }] })])).toBe(true);
    expect(ok([stop({ items: [] })])).toBe(true);
  });

  it.each([
    ['a date that is not real', { date: '2026-02-31' }, 'stops.0.date'],
    ['a date not YYYY-MM-DD', { date: '12/12/2026' }, 'stops.0.date'],
    ['a time past 24:00', { start: '23:30', end: '25:00' }, 'stops.0.end'],
    ['24:30', { start: '23:30', end: '24:30' }, 'stops.0.end'],
    ['a time not HH:MM', { start: '9:00' }, 'stops.0.start'],
    ['an end not after the start', { start: '11:00', end: '11:00' }, 'stops.0.end'],
    ['no place', { place: undefined }, 'stops.0.place'],
    ['items that are not a list', { items: { m1: ['p001-m1'] } }, 'stops.0.items'],
    ['an entry with no item', { items: [{ qty: 1 }] }, 'stops.0.items.0.item'],
    ['qty 0', { items: [{ item: 'p001-m1', qty: 0 }] }, 'stops.0.items.0.qty'],
    ['qty 1.5', { items: [{ item: 'p001-m1', qty: 1.5 }] }, 'stops.0.items.0.qty'],
    ['an empty `for`', { items: [{ item: 'p001-m1', for: [] }] }, 'stops.0.items.0.for'],
    [
      'a member twice in `for`',
      { items: [{ item: 'p001-m1', for: ['m1', 'm1'] }] },
      'stops.0.items.0.for',
    ],
    ['a field of our own format', { placeId: 'p001' }, 'stops.0'],
    ['a money field', { costVnd: 1 }, 'stops.0'],
  ])('refuses %s, naming the field', (_, over, path) => {
    const found = issues([stop(over)]);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((issue) => issue.startsWith(`${path}: `))).toBe(true);
  });

  it('refuses more than 30 stops and a field next to `stops`', () => {
    expect(ok(Array.from({ length: 30 }, () => stop()))).toBe(true);
    expect(ok(Array.from({ length: 31 }, () => stop()))).toBe(false);
    expect(planStopsSchema.safeParse({ stops: [], totalVnd: 0 }).success).toBe(false);
  });
});
