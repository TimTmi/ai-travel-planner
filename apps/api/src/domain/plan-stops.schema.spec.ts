import { describe, expect, it } from 'vitest';
import { parsePlanStops, planStopsSchema, toPlanStops } from './plan-stops.schema';
import { parseSchedule, toScheduleJson } from './schedule.schema';
import type { MemberLabel, PlanRequest, Schedule, Stop } from './types';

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

describe('toPlanStops: our schedule back in the plan format (T2.1)', () => {
  const LABELS: MemberLabel[] = ['m1', 'm2'];
  const ours = (over: Partial<Stop> = {}): Stop => ({
    placeId: 'p001',
    date: SAT,
    start: 540,
    end: 660,
    items: { m1: ['p001-m1'], m2: ['p001-m1'] },
    ...over,
  });
  const write = (stops: Stop[], labels: readonly MemberLabel[] = LABELS) =>
    toPlanStops({ stops }, labels);

  /** Each member's items, sorted: the plan format does not keep the order within a stop. */
  const byMember = (s: Schedule) =>
    s.stops.map(({ items, ...rest }) => ({
      ...rest,
      items: Object.fromEntries(
        Object.entries(items)
          .filter(([, ids]) => (ids ?? []).length > 0)
          .map(([m, ids]) => [m, [...(ids ?? [])].sort()]),
      ),
    }));

  it('writes the date, the place and the times as HH:MM', () => {
    expect(write([ours()])).toEqual([
      {
        date: SAT,
        place: 'p001',
        start: '09:00',
        end: '11:00',
        items: [{ item: 'p001-m1', qty: 1 }],
      },
    ]);
  });

  it('writes one entry with no `for` when every member has the item the same number of times', () => {
    const [stop] = write([
      ours({ items: { m1: ['p128-m1', 'p128-m1'], m2: ['p128-m1', 'p128-m1'] } }),
    ]);
    expect(stop?.items).toEqual([{ item: 'p128-m1', qty: 2 }]);
  });

  it('writes one entry per member, with its count, when the members have it a different number of times', () => {
    // One entry with no `for` would cost 35,000 each to the eval and 70,000 for m1 to us.
    const [stop] = write([ours({ items: { m1: ['p128-m1', 'p128-m1'], m2: ['p128-m1'] } })]);
    expect(stop?.items).toEqual([
      { item: 'p128-m1', qty: 2, for: ['m1'] },
      { item: 'p128-m1', qty: 1, for: ['m2'] },
    ]);
  });

  it('gives an item only the members who have it, and a member with nothing no entry', () => {
    expect(write([ours({ items: { m1: ['p001-m1', 'p001-m2'] } })])[0]?.items).toEqual([
      { item: 'p001-m1', qty: 1, for: ['m1'] },
      { item: 'p001-m2', qty: 1, for: ['m1'] },
    ]);
    expect(write([ours({ items: { m1: [], m2: ['p001-m2'] } })])[0]?.items).toEqual([
      { item: 'p001-m2', qty: 1, for: ['m2'] },
    ]);
    expect(write([ours({ items: {} })])[0]?.items).toEqual([]);
  });

  it('reads only the members given: a label outside them is left out, as computeCost leaves it out', () => {
    const [stop] = write([ours({ items: { m1: ['p001-m1'], m2: ['p001-m1'], m3: ['p001-m2'] } })]);
    expect(stop?.items).toEqual([{ item: 'p001-m1', qty: 1 }]);
  });

  it('round-trips through fromPlanStops, item counts included', () => {
    const schedule: Schedule = {
      stops: [
        ours({ items: { m1: ['p001-m1'], m2: ['p001-m2'] } }),
        ours({
          placeId: 'p128',
          start: 675,
          end: 720,
          items: { m1: ['p128-m1', 'p128-m2', 'p128-m1'], m2: ['p128-m1', 'p128-m2'] },
        }),
        ours({ placeId: 'p016', date: SUN, start: 480, end: 1440, items: { m1: ['p016-m1'] } }),
      ],
    };
    const request = { ...REQUEST, dates: [SAT, SUN] };
    const back = parsePlanStops({ stops: write(schedule.stops) }, request);
    if (!back.ok) throw new Error(back.issues.join('; '));
    expect(byMember(back.schedule)).toEqual(byMember(schedule));
  });

  it('writes a stop from 24:00 on the next date, 24 hours earlier, and round-trips it', () => {
    const late = ours({
      placeId: 'p053',
      start: 1440,
      end: 1500,
      items: { m1: ['p053-m1'], m2: ['p053-m1'] },
    });
    const stops = write([ours({ start: 1200, end: 1440 }), late]);
    expect(stops.map((s) => [s.date, s.start, s.end])).toEqual([
      [SAT, '20:00', '24:00'],
      [SUN, '00:00', '01:00'],
    ]);
    const request = { ...REQUEST, dayStart: '08:00', dayEnd: '26:00' };
    const back = parsePlanStops({ stops }, request);
    if (!back.ok) throw new Error(back.issues.join('; '));
    expect(back.schedule.stops[1]).toMatchObject({ date: SAT, start: 1440, end: 1500 });
  });

  it('refuses a stop that crosses 24:00: the plan format cannot hold it, and parsePlanStops never gives one', () => {
    expect(() => write([ours({ start: 1410, end: 1470 })])).toThrow(/crosses 24:00/);
  });
});
