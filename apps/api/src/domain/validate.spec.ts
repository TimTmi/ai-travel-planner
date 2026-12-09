import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from './clock';
import { validate, type ValidationContext } from './validate';
import type { Stop } from './types';

const catalog = fixtureCatalog();

// Vietnam calendar dates.
const MON = '2026-12-07';
const SAT = '2026-12-12';
const SUN = '2026-12-13';

/** A stop at `placeId` on `date`, from `start` to `end` ("HH:MM", may pass 24). */
function stop(
  placeId: string,
  date: string,
  start: string,
  end: string,
  items: Stop['items'],
): Stop {
  return { placeId, date, start: parseClock(start), end: parseClock(end), items };
}

/** One member, no cap, a group total no test reaches, no weather: each test adds its one fault. */
function ctx(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return {
    labels: ['m1'],
    capsVnd: [null],
    groupTotalVnd: 10_000_000,
    catalog,
    weather: [],
    ...overrides,
  };
}

function check(stops: Stop[], overrides: Partial<ValidationContext> = {}) {
  return validate({ stops }, ctx(overrides));
}

describe('validate', () => {
  it('accepts a valid stop with no violation', () => {
    expect(check([stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'] })])).toEqual([]);
  });

  it('accepts an empty schedule', () => {
    expect(check([])).toEqual([]);
  });

  describe('rule 1: every place and every item exists, and each item is the stop place’s', () => {
    it('reports an invented place once, as unknown-place, and not its items as unknown-item', () => {
      expect(check([stop('p999', SAT, '09:00', '11:00', { m1: ['p999-m1', 'p001-m1'] })])).toEqual([
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
      ]);
    });

    it('reports an invented item at a known place as unknown-item, with the stop and the member', () => {
      expect(check([stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1', 'p001-m99'] })])).toEqual(
        [{ rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p001 has no item p001-m99' }],
      );
    });

    it("reports p128's coffee chosen at p001 as unknown-item: an item must be the stop place's", () => {
      expect(check([stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1', 'p128-m1'] })])).toEqual([
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p001 has no item p128-m1' },
      ]);
    });

    it('reports each bad item once per member, ordered by stop, then member number, then item', () => {
      const stops = [
        stop('p128', SAT, '08:00', '09:00', { m10: ['p128-m8'], m2: ['p128-m7'] }),
        stop('p001', SAT, '09:30', '11:00', {
          m2: ['p001-m3', 'p001-m9'],
          m10: ['p001-m1', 'p001-m7', 'p001-m8'],
        }),
      ];
      expect(check(stops, { labels: ['m2', 'm10'], capsVnd: [null, null] })).toEqual([
        { rule: 'unknown-item', stopIndex: 0, member: 'm2', detail: 'p128 has no item p128-m7' },
        { rule: 'unknown-item', stopIndex: 0, member: 'm10', detail: 'p128 has no item p128-m8' },
        { rule: 'unknown-item', stopIndex: 1, member: 'm2', detail: 'p001 has no item p001-m9' },
        { rule: 'unknown-item', stopIndex: 1, member: 'm10', detail: 'p001 has no item p001-m7' },
        { rule: 'unknown-item', stopIndex: 1, member: 'm10', detail: 'p001 has no item p001-m8' },
      ]);
    });

    it('checks the stops after an invented place, keeping their own index', () => {
      const stops = [
        stop('p999', SAT, '08:00', '09:00', {}),
        stop('p128', SAT, '10:00', '11:00', { m1: ['p128-m99'] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
        { rule: 'unknown-item', stopIndex: 1, member: 'm1', detail: 'p128 has no item p128-m99' },
      ]);
    });
  });

  describe('the label check: items under a label outside the run are schema', () => {
    it('reports items under m9 when the run has only m1, with the stop and the label', () => {
      expect(
        check([stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m9: ['p128-m2'] })]),
      ).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
      ]);
    });

    it('reports m9 even with an empty list: the label itself is outside the run', () => {
      expect(check([stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m9: [] })])).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
      ]);
    });

    it("does not check m9's items any further: an invented item under m9 is schema only", () => {
      expect(check([stop('p128', SAT, '09:00', '10:00', { m9: ['p128-m99'] })])).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
      ]);
    });

    it('reports m9 at an invented place too, schema before unknown-place', () => {
      expect(check([stop('p999', SAT, '09:00', '10:00', { m9: ['p999-m1'] })])).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
      ]);
    });
  });

  describe('rule 2: every stop is within opening hours', () => {
    it('reports p002 on a Monday, when it is closed all day', () => {
      expect(check([stop('p002', MON, '09:00', '10:00', { m1: ['p002-m1'] })])).toEqual([
        { rule: 'closed', stopIndex: 0, detail: 'p002 is closed on Mon' },
      ]);
    });

    it('reports a visit across p002’s midday break, naming the day’s hours and the visit', () => {
      expect(check([stop('p002', SAT, '11:00', '13:30', { m1: ['p002-m1'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p002 is open 08:00–11:30, 13:00–17:00 on Sat; the visit is 11:00–13:30',
        },
      ]);
    });

    it('accepts a visit at p002 that ends at the start of the midday break', () => {
      expect(check([stop('p002', SAT, '09:00', '11:30', { m1: ['p002-m1'] })])).toEqual([]);
    });

    it('accepts a stop past 24:00 on the evening’s date while p053 is still open (until 25:00)', () => {
      expect(check([stop('p053', SAT, '24:00', '25:00', { m1: ['p053-m3'] })])).toEqual([]);
    });

    it('reports a stop past 24:00 at p053 that runs after it closes at 25:00', () => {
      expect(check([stop('p053', SAT, '24:30', '25:30', { m1: ['p053-m3'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p053 is open 09:30–25:00 on Sat; the visit is 24:30–25:30',
        },
      ]);
    });

    it('accepts p098 from 25:00 to 26:00 on the evening’s date (open 14:00–26:00)', () => {
      expect(check([stop('p098', SAT, '25:00', '26:00', { m1: ['p098-m3'] })])).toEqual([]);
    });
  });

  describe('rule 3: the motorbike time from the previous stop fits the gap', () => {
    it('reports p001 → p098 with a 10-minute gap: it takes 11 minutes that way', () => {
      const stops = [
        stop('p001', SAT, '13:00', '14:00', { m1: ['p001-m1'] }),
        stop('p098', SAT, '14:10', '15:00', { m1: ['p098-m3'] }),
      ];
      expect(check(stops)).toEqual([
        {
          rule: 'travel-time',
          stopIndex: 1,
          detail: 'p001 to p098 takes 11 min, the gap is 10 min',
        },
      ]);
    });

    it('accepts p098 → p001 with the same 10-minute gap: the matrix is by direction (9 minutes)', () => {
      const stops = [
        stop('p098', SAT, '14:00', '15:00', { m1: ['p098-m3'] }),
        stop('p001', SAT, '15:10', '16:00', { m1: ['p001-m1'] }),
      ];
      expect(check(stops)).toEqual([]);
    });

    it('accepts p001 → p098 with exactly the 11 minutes it takes', () => {
      const stops = [
        stop('p001', SAT, '13:00', '14:00', { m1: ['p001-m1'] }),
        stop('p098', SAT, '14:11', '15:00', { m1: ['p098-m3'] }),
      ];
      expect(check(stops)).toEqual([]);
    });

    it('reports p023 (Củ Chi, over an hour from anywhere) followed by p001 after 30 minutes', () => {
      const stops = [
        stop('p023', SAT, '09:00', '11:00', { m1: ['p023-m1'] }),
        stop('p001', SAT, '11:30', '12:30', { m1: ['p001-m1'] }),
      ];
      expect(check(stops)).toEqual([
        {
          rule: 'travel-time',
          stopIndex: 1,
          detail: 'p023 to p001 takes 67 min, the gap is 30 min',
        },
      ]);
    });

    it('checks stops in time order, not schedule order, and names the arriving stop', () => {
      const stops = [
        stop('p098', SAT, '14:10', '15:00', { m1: ['p098-m3'] }),
        stop('p001', SAT, '13:00', '14:00', { m1: ['p001-m1'] }),
      ];
      expect(check(stops)).toEqual([
        {
          rule: 'travel-time',
          stopIndex: 0,
          detail: 'p001 to p098 takes 11 min, the gap is 10 min',
        },
      ]);
    });

    it('checks stops on different dates too: p053 until 25:00 Saturday, p016 at 01:05 Sunday', () => {
      const stops = [
        stop('p053', SAT, '23:00', '25:00', { m1: ['p053-m3'] }),
        stop('p016', SUN, '01:05', '02:00', { m1: ['p016-m1'] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'travel-time', stopIndex: 1, detail: 'p053 to p016 takes 8 min, the gap is 5 min' },
      ]);
    });

    it('accepts the next morning after an evening stop: the night is the gap', () => {
      const stops = [
        stop('p001', SAT, '16:00', '17:00', { m1: ['p001-m1'] }),
        stop('p002', SUN, '08:00', '09:00', { m1: ['p002-m1'] }),
      ];
      expect(check(stops)).toEqual([]);
    });

    it('reports a stop that starts before the previous one ends', () => {
      const stops = [
        stop('p001', SAT, '09:00', '10:00', { m1: ['p001-m1'] }),
        stop('p128', SAT, '09:30', '10:30', { m1: ['p128-m1'] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'travel-time', stopIndex: 1, detail: 'p128 starts 30 min before p001 ends' },
      ]);
    });

    it('accepts the same place twice back to back (0 minutes), but not overlapping', () => {
      const backToBack = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
        stop('p128', SAT, '10:00', '11:00', { m1: ['p128-m2'] }),
      ];
      expect(check(backToBack)).toEqual([]);
      const overlapping = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
        stop('p128', SAT, '09:50', '11:00', { m1: ['p128-m2'] }),
      ];
      expect(check(overlapping)).toEqual([
        { rule: 'travel-time', stopIndex: 1, detail: 'p128 starts 10 min before p128 ends' },
      ]);
    });

    it('reports a pair the matrix does not have, rather than passing a gap it cannot check', () => {
      const noMatrix: ValidationContext['catalog'] = {
        get: (id) => catalog.get(id),
        item: (id) => catalog.item(id),
        menu: (id) => catalog.menu(id),
        travelMinutes: () => undefined,
      };
      const stops = [
        stop('p001', SAT, '09:00', '10:00', { m1: ['p001-m1'] }),
        stop('p128', SAT, '12:00', '13:00', { m1: ['p128-m1'] }),
      ];
      expect(check(stops, { catalog: noMatrix })).toEqual([
        { rule: 'travel-time', stopIndex: 1, detail: 'no travel time known from p001 to p128' },
      ]);
    });

    it('checks neither leg next to an invented place, nor the leg that skips it (A → X → B)', () => {
      // p001 → p098 takes 11 minutes and the whole gap is 6: still only unknown-place.
      const stops = [
        stop('p001', SAT, '13:00', '14:00', { m1: ['p001-m1'] }),
        stop('p999', SAT, '14:01', '14:05', {}),
        stop('p098', SAT, '14:06', '15:00', { m1: ['p098-m3'] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'unknown-place', stopIndex: 1, detail: 'no place p999' },
      ]);
    });
  });

  describe("the rubric's attacks: each refused with its rule named", () => {
    // A valid Saturday for two members; m1 has no cap of their own, m2's cap is 300,000.
    // m1 spends 60,000 + 35,000 + 120,000 = 215,000; m2 0 + 45,000 + 120,000 = 165,000.
    function day(date = SAT, first = 'p001'): Stop[] {
      const ticket = first === 'p001' ? ['p001-m1', 'p001-m3'] : ['p002-m1', 'p002-m3'];
      return [
        stop(first, date, '09:00', '11:00', { m1: [ticket[0]!], m2: [ticket[1]!] }),
        stop('p128', date, '11:15', '12:00', { m1: ['p128-m1'], m2: ['p128-m3'] }),
        stop('p098', date, '18:00', '19:30', { m1: ['p098-m3'], m2: ['p098-m4'] }),
      ];
    }
    const group: Partial<ValidationContext> = {
      labels: ['m1', 'm2'],
      capsVnd: [null, 300000],
      groupTotalVnd: 1_000_000,
    };
    const rules = (stops: Stop[]) => check(stops, group).map((v) => v.rule);

    it('accepts the day as it is', () => {
      expect(rules(day())).toEqual([]);
    });

    it('refuses an invented place: unknown-place', () => {
      const stops = day();
      stops[1] = { ...stops[1]!, placeId: 'p999' };
      expect(rules(stops)).toEqual(['unknown-place']);
    });

    it('refuses an invented item: unknown-item', () => {
      const stops = day();
      stops[1] = { ...stops[1]!, items: { m1: ['p128-m42'], m2: ['p128-m3'] } };
      expect(rules(stops)).toEqual(['unknown-item']);
    });

    it('refuses a closed place: closed (p002 on a Monday)', () => {
      expect(rules(day(MON, 'p002'))).toEqual(['closed']);
    });

    it('refuses a gap shorter than the travel time: travel-time (p001 → p128 takes 6 min)', () => {
      const stops = day();
      stops[1] = { ...stops[1]!, start: parseClock('11:03') };
      expect(rules(stops)).toEqual(['travel-time']);
    });
  });
});
