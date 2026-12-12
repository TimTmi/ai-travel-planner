import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from './clock';
import {
  checkPins,
  checkRequest,
  draftViolations,
  entryNeeded,
  validate,
  weatherDates,
  type ValidationContext,
} from './validate';
import type { HourlyWeather, MenuItem, Place, PlanRequest, Stop } from './types';

const catalog = fixtureCatalog();

// Vietnam calendar dates.
const MON = '2026-12-07';
const SAT = '2026-12-12';
const SUN = '2026-12-13';
const NEW_YEAR_EVE = '2026-12-31';
/** Friday, a public holiday, with 80% rain at hours 14–16 (14:00–17:00) in the fixture's weather. */
const NEW_YEAR = '2027-01-01';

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

/**
 * One member, no cap, a group total no test reaches, no weather, and a start on the map, whose leg
 * to the first stop is never checked (D8): each test adds its one fault.
 */
function ctx(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return {
    labels: ['m1'],
    capsVnd: [null],
    groupTotalVnd: 10_000_000,
    catalog,
    weather: [],
    start: { lat: 10.7769, lon: 106.7009 },
    dayStart: '08:00',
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
        stop('p128', SAT, '08:00', '09:00', {
          m10: ['p128-m1', 'p128-m8'],
          m2: ['p128-m1', 'p128-m7'],
        }),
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
        stop('p128', SAT, '10:00', '11:00', { m1: ['p128-m1', 'p128-m99'] }),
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
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m9: ['p128-m99'] })];
      expect(check(stops)).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
      ]);
    });

    it('reports m9 at an invented place too, schema before unknown-place', () => {
      expect(check([stop('p999', SAT, '09:00', '10:00', { m9: ['p999-m1'] })])).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
      ]);
    });

    it('reports m9 at every stop where it appears', () => {
      const stops = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m9: [] }),
        stop('p128', SAT, '10:00', '11:00', { m1: ['p128-m2'], m9: [] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'schema', stopIndex: 0, member: 'm9', detail: 'm9 is not a member of this run' },
        { rule: 'schema', stopIndex: 1, member: 'm9', detail: 'm9 is not a member of this run' },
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

    it('reports a visit at p002 that runs one minute into the midday break', () => {
      expect(check([stop('p002', SAT, '09:00', '11:31', { m1: ['p002-m1'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p002 is open 08:00–11:30, 13:00–17:00 on Sat; the visit is 09:00–11:31',
        },
      ]);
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

    it('names the day before’s period past 24:00 that the visit overlaps: p098 on Sunday 01:30–02:30', () => {
      expect(check([stop('p098', SUN, '01:30', '02:30', { m1: ['p098-m3'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p098 is open 14:00–26:00 on Sun, and Sat 14:00–26:00; the visit is 01:30–02:30',
        },
      ]);
    });

    it('names the day after’s period that the visit overlaps: p016 on Saturday 23:00–25:00', () => {
      expect(check([stop('p016', SAT, '23:00', '25:00', { m1: ['p016-m1'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p016 is open 00:00–24:00 on Sat, and Sun 00:00–24:00; the visit is 23:00–25:00',
        },
      ]);
    });

    it('leaves out a period that only touches the visit: p053 on Sunday 01:00–02:00 (Saturday’s closes at 25:00)', () => {
      expect(check([stop('p053', SUN, '01:00', '02:00', { m1: ['p053-m3'] })])).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p053 is open 09:30–25:00 on Sun; the visit is 01:00–02:00',
        },
      ]);
    });

    it('names the day before’s period on a day the place is closed', () => {
      // Built inline: closed all week except Sunday 22:00–26:00, visited Monday 01:00–03:00.
      const sundayNight: Place = {
        ...catalog.get('p128')!,
        id: 'p500',
        openingHours: {
          mon: [],
          tue: [],
          wed: [],
          thu: [],
          fri: [],
          sat: [],
          sun: [{ opens: 1320, closes: 1560 }],
        },
      };
      const tea: MenuItem = {
        id: 'p500-m1',
        placeId: 'p500',
        name: 'Tea',
        kind: 'drink',
        priceVnd: 20000,
      };
      const withPlace: ValidationContext['catalog'] = {
        get: (id) => (id === 'p500' ? sundayNight : catalog.get(id)),
        item: (id) => (id === tea.id ? tea : catalog.item(id)),
        menu: (id) => (id === 'p500' ? [tea] : catalog.menu(id)),
        travelMinutes: (from, to) => catalog.travelMinutes(from, to),
        isCandidate: (place) => place.id === 'p500' || catalog.isCandidate(place),
      };
      const stops = [stop('p500', MON, '01:00', '03:00', { m1: ['p500-m1'] })];
      expect(check(stops, { catalog: withPlace })).toEqual([
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p500 is closed on Mon, and open Sun 22:00–26:00; the visit is 01:00–03:00',
        },
      ]);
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

    it('keeps schedule order for two stops that start at the same time', () => {
      const stops = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
        stop('p001', SAT, '09:00', '09:30', { m1: ['p001-m1'] }),
      ];
      expect(check(stops)).toEqual([
        { rule: 'travel-time', stopIndex: 1, detail: 'p001 starts 60 min before p128 ends' },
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
        isCandidate: (place) => catalog.isCandidate(place),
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

    describe('the leg from a place-id start to the first stop of each date, from dayStart', () => {
      /** The day starts at p001 at 14:00: p001 → p098 takes 11 minutes, p098 → p001 takes 9. */
      const FROM_P001: Partial<ValidationContext> = {
        start: { placeId: 'p001' },
        dayStart: '14:00',
      };

      it('reports a first stop too soon after dayStart on each date of a two-day schedule', () => {
        const stops = [
          stop('p098', SAT, '14:10', '15:00', { m1: ['p098-m3'] }),
          stop('p098', SUN, '14:10', '15:00', { m1: ['p098-m3'] }),
        ];
        const detail = 'the start p001 to p098 takes 11 min, the gap from 14:00 is 10 min';
        expect(check(stops, FROM_P001)).toEqual([
          { rule: 'travel-time', stopIndex: 0, detail },
          { rule: 'travel-time', stopIndex: 1, detail },
        ]);
      });

      it('checks a first stop that starts exactly at dayStart: a gap of 0 minutes', () => {
        const stops = [stop('p098', SAT, '14:00', '15:00', { m1: ['p098-m3'] })];
        expect(check(stops, FROM_P001)).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 0,
            detail: 'the start p001 to p098 takes 11 min, the gap from 14:00 is 0 min',
          },
        ]);
      });

      it('accepts a first stop exactly the travel time after dayStart (11 minutes)', () => {
        const stops = [
          stop('p098', SAT, '14:11', '15:00', { m1: ['p098-m3'] }),
          stop('p098', SUN, '14:11', '15:00', { m1: ['p098-m3'] }),
        ];
        expect(check(stops, FROM_P001)).toEqual([]);
      });

      it('looks the leg up from the start to the stop: p098 → p001 takes 9 minutes, not 11', () => {
        const stops = [stop('p001', SAT, '09:10', '10:00', { m1: ['p001-m1'] })];
        expect(check(stops, { start: { placeId: 'p098' }, dayStart: '09:00' })).toEqual([]);
      });

      it('takes the earliest stop of the date as its first, whatever the schedule order', () => {
        const stops = [
          stop('p001', SAT, '16:00', '17:00', { m1: ['p001-m1'] }),
          stop('p098', SAT, '14:10', '15:00', { m1: ['p098-m3'] }),
        ];
        expect(check(stops, FROM_P001)).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'the start p001 to p098 takes 11 min, the gap from 14:00 is 10 min',
          },
        ]);
      });

      it('checks the morning after a stop past midnight from the start: p053 until 25:00 Saturday', () => {
        const stops = [
          stop('p053', SAT, '23:00', '25:00', { m1: ['p053-m3'] }),
          stop('p016', SUN, '08:05', '09:00', { m1: ['p016-m1'] }),
        ];
        expect(check(stops, { start: { placeId: 'p001' }, dayStart: '08:00' })).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'the start p001 to p016 takes 7 min, the gap from 08:00 is 5 min',
          },
        ]);
      });

      it('takes the first stop by its date, not by the clock: p053 from 24:00 Saturday is Saturday’s', () => {
        // p053 runs 00:00–01:00 Sunday by the clock, but belongs to Saturday: Sunday's first is p016.
        const stops = [
          stop('p053', SAT, '24:00', '25:00', { m1: ['p053-m3'] }),
          stop('p016', SUN, '08:05', '09:00', { m1: ['p016-m1'] }),
        ];
        expect(check(stops, { start: { placeId: 'p001' }, dayStart: '08:00' })).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'the start p001 to p016 takes 7 min, the gap from 08:00 is 5 min',
          },
        ]);
      });

      it('reports both legs into one stop when both are short: from the night before, and from the start', () => {
        const stops = [
          stop('p053', SAT, '23:00', '24:00', { m1: ['p053-m3'] }),
          stop('p016', SUN, '00:03', '01:00', { m1: ['p016-m1'] }),
        ];
        expect(check(stops, { start: { placeId: 'p001' }, dayStart: '00:00' })).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'p053 to p016 takes 8 min, the gap is 3 min',
          },
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'the start p001 to p016 takes 7 min, the gap from 00:00 is 3 min',
          },
        ]);
      });

      it('leaves a first stop before dayStart to outside-request, but still checks the leg from the night before', () => {
        // Sunday's first stop is at 01:05, before 08:00: no leg from the start. p053 → p016 is 8 min.
        const stops = [
          stop('p053', SAT, '23:00', '25:00', { m1: ['p053-m3'] }),
          stop('p016', SUN, '01:05', '02:00', { m1: ['p016-m1'] }),
        ];
        expect(check(stops, { start: { placeId: 'p001' }, dayStart: '08:00' })).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 1,
            detail: 'p053 to p016 takes 8 min, the gap is 5 min',
          },
        ]);
      });

      it('checks no leg from the start when the first stop is an invented place, nor to the stop after it', () => {
        // From 14:00, p098 at 14:06 would be 5 minutes short of the 11 it takes from p001.
        const stops = [
          stop('p999', SAT, '14:01', '14:05', {}),
          stop('p098', SAT, '14:06', '15:00', { m1: ['p098-m3'] }),
        ];
        expect(check(stops, FROM_P001)).toEqual([
          { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
        ]);
      });

      it('reports a start the matrix has no time from, rather than passing a leg it cannot check', () => {
        const noMatrix: ValidationContext['catalog'] = {
          get: (id) => catalog.get(id),
          item: (id) => catalog.item(id),
          menu: (id) => catalog.menu(id),
          travelMinutes: () => undefined,
          isCandidate: (place) => catalog.isCandidate(place),
        };
        const stops = [stop('p128', SAT, '15:00', '16:00', { m1: ['p128-m1'] })];
        expect(check(stops, { ...FROM_P001, catalog: noMatrix })).toEqual([
          {
            rule: 'travel-time',
            stopIndex: 0,
            detail: 'no travel time known from the start p001 to p128',
          },
        ]);
      });

      it('does not check the leg from a lat/lon start: the matrix has no time from a point (D8)', () => {
        const stops = [
          stop('p098', SAT, '14:00', '15:00', { m1: ['p098-m3'] }),
          stop('p098', SUN, '14:00', '15:00', { m1: ['p098-m3'] }),
        ];
        expect(check(stops, { start: { lat: 10.7769, lon: 106.7009 }, dayStart: '14:00' })).toEqual(
          [],
        );
      });
    });
  });

  describe('rule 4: each member within the lowest cap in the group, the group within its total', () => {
    // At p128: p128-m1 35,000, p128-m3 45,000, p128-m5 59,000.
    it('reports a member with no cap of their own who spends above the lowest cap another set', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m5'], m2: ['p128-m1'] })];
      expect(check(stops, { labels: ['m1', 'm2'], capsVnd: [null, 50000] })).toEqual([
        {
          rule: 'over-member-cap',
          member: 'm1',
          detail: 'm1 spends 59000 VND, above lowest cap 50000 VND',
        },
      ]);
    });

    it('counts the cap of a member who joined after the run: no label, but their cap is the lowest', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m5'] })];
      expect(check(stops, { labels: ['m1'], capsVnd: [100000, 50000] })).toEqual([
        {
          rule: 'over-member-cap',
          member: 'm1',
          detail: 'm1 spends 59000 VND, above lowest cap 50000 VND',
        },
      ]);
    });

    it('reports a member over both their own cap and the lowest cap once, against the lowest', () => {
      // m2's free student ticket (0 VND) is their item: m1 alone spends, 60,000 VND.
      const stops = [stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'], m2: ['p001-m3'] })];
      expect(check(stops, { labels: ['m1', 'm2'], capsVnd: [40000, 30000] })).toEqual([
        {
          rule: 'over-member-cap',
          member: 'm1',
          detail: 'm1 spends 60000 VND, above lowest cap 30000 VND',
        },
      ]);
    });

    it('accepts spending exactly at the lowest cap', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m5'] })];
      expect(check(stops, { capsVnd: [59000] })).toEqual([]);
    });

    it('accepts a cap of 0 when the member spends nothing, and reports any spending above it', () => {
      // Spending nothing is a 0 VND item: p016's free entry.
      expect(
        check([stop('p016', SAT, '09:00', '10:00', { m1: ['p016-m1'] })], { capsVnd: [0] }),
      ).toEqual([]);
      expect(
        check([stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] })], { capsVnd: [0] }),
      ).toEqual([
        {
          rule: 'over-member-cap',
          member: 'm1',
          detail: 'm1 spends 35000 VND, above lowest cap 0 VND',
        },
      ]);
    });

    it('holds an individual budget (a group of one) to its total, with no cap of its own', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m5'] })];
      expect(check(stops, { capsVnd: [null], groupTotalVnd: 50000 })).toEqual([
        {
          rule: 'over-group-total',
          detail: 'the group spends 59000 VND, above the group total 50000 VND',
        },
      ]);
    });

    it('checks only the group total when nobody set a cap', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m5'], m2: ['p128-m1'] })];
      const noCaps = (groupTotalVnd: number) =>
        check(stops, { labels: ['m1', 'm2'], capsVnd: [null, null, null], groupTotalVnd });
      expect(noCaps(94000)).toEqual([]);
      expect(noCaps(93999)).toEqual([
        {
          rule: 'over-group-total',
          detail: 'the group spends 94000 VND, above the group total 93999 VND',
        },
      ]);
    });

    it('reports members by member number, then the group total once, with no stop or member', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m10: ['p128-m1'], m2: ['p128-m3'] })];
      expect(
        check(stops, { labels: ['m10', 'm2'], capsVnd: [30000, null], groupTotalVnd: 60000 }),
      ).toEqual([
        {
          rule: 'over-member-cap',
          member: 'm2',
          detail: 'm2 spends 45000 VND, above lowest cap 30000 VND',
        },
        {
          rule: 'over-member-cap',
          member: 'm10',
          detail: 'm10 spends 35000 VND, above lowest cap 30000 VND',
        },
        {
          rule: 'over-group-total',
          detail: 'the group spends 80000 VND, above the group total 60000 VND',
        },
      ]);
    });

    it('prices spending with compute_cost: an invented item adds nothing, it is unknown-item', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1', 'p128-m99'] })];
      expect(check(stops, { capsVnd: [35000] })).toEqual([
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p128 has no item p128-m99' },
      ]);
    });
  });

  describe('rule 5: no outdoor stop in an hour with more than 60% chance of rain', () => {
    /**
     * The fixture's weather.json as rows, but 0% where the file has 10%: 40% at hours 13–17
     * (13:00–18:00), 80% at hours 14–16 (14:00–17:00) on New Year.
     */
    const FORECAST: HourlyWeather[] = [NEW_YEAR_EVE, NEW_YEAR, '2027-01-02'].flatMap((date) =>
      Array.from({ length: 24 }, (_, hour) => ({
        date,
        hour,
        rainChancePct:
          date === NEW_YEAR && hour >= 14 && hour <= 16 ? 80 : hour >= 13 && hour <= 17 ? 40 : 0,
      })),
    );

    afterEach(() => {
      vi.useRealTimers();
    });

    it('reports p016 (outdoor) from 14:00 to 16:00 on New Year, naming the hour and the chance', () => {
      expect(
        check([stop('p016', NEW_YEAR, '14:00', '16:00', { m1: ['p016-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2027-01-01 14:00 has 80% rain' },
      ]);
    });

    it('reports p037 from 14:30 to 15:10: the stop covers hours 14 and 15', () => {
      expect(
        check([stop('p037', NEW_YEAR, '14:30', '15:10', { m1: ['p037-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p037 is outdoor; 2027-01-01 14:00 has 80% rain' },
      ]);
    });

    it('reads the last, partly covered hour: 14:30–15:10 with rain only at 15:00', () => {
      const weather = [
        { date: SAT, hour: 14, rainChancePct: 40 },
        { date: SAT, hour: 15, rainChancePct: 80 },
      ];
      expect(
        check([stop('p016', SAT, '14:30', '15:10', { m1: ['p016-m1'] })], { weather }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2026-12-12 15:00 has 80% rain' },
      ]);
    });

    it('accepts p016 from 13:00 to 14:00 (40%) and reports p098 from 16:00 to 17:00 (hour 16 is 80%)', () => {
      expect(
        check([stop('p016', NEW_YEAR, '13:00', '14:00', { m1: ['p016-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([]);
      expect(
        check([stop('p098', NEW_YEAR, '16:00', '17:00', { m1: ['p098-m3'] })], {
          weather: FORECAST,
        }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p098 is outdoor; 2027-01-01 16:00 has 80% rain' },
      ]);
    });

    it('accepts an indoor stop in the rain: p001 from 14:00 to 16:00 on New Year', () => {
      expect(
        check([stop('p001', NEW_YEAR, '14:00', '16:00', { m1: ['p001-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([]);
    });

    it('accepts p016 on New Year’s Eve at the same hours (40%)', () => {
      expect(
        check([stop('p016', NEW_YEAR_EVE, '14:00', '16:00', { m1: ['p016-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([]);
    });

    it('reports above 60% only: 60% passes, 61% fails', () => {
      const at = (pct: number) => [{ date: SAT, hour: 10, rainChancePct: pct }];
      const stops = [stop('p016', SAT, '10:00', '11:00', { m1: ['p016-m1'] })];
      expect(check(stops, { weather: at(60) })).toEqual([]);
      expect(check(stops, { weather: at(61) })).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2026-12-12 10:00 has 61% rain' },
      ]);
    });

    it('does not read the hour the stop ends in: 14:00–16:00 covers 14 and 15, not 16', () => {
      const weather = [{ date: SAT, hour: 16, rainChancePct: 90 }];
      expect(
        check([stop('p016', SAT, '14:00', '16:00', { m1: ['p016-m1'] })], { weather }),
      ).toEqual([]);
    });

    it('names the worst covered hour when several are above 60%', () => {
      const weather = [
        { date: SAT, hour: 14, rainChancePct: 70 },
        { date: SAT, hour: 15, rainChancePct: 90 },
        { date: SAT, hour: 16, rainChancePct: 70 },
      ];
      expect(
        check([stop('p016', SAT, '13:00', '17:00', { m1: ['p016-m1'] })], { weather }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2026-12-12 15:00 has 90% rain' },
      ]);
    });

    it('keeps the highest chance when the weather has two rows for one hour', () => {
      const weather = [
        { date: SAT, hour: 10, rainChancePct: 80 },
        { date: SAT, hour: 10, rainChancePct: 20 },
      ];
      expect(
        check([stop('p016', SAT, '10:00', '11:00', { m1: ['p016-m1'] })], { weather }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2026-12-12 10:00 has 80% rain' },
      ]);
    });

    it('reads the next date’s hours for a stop past 24:00 on the evening’s date', () => {
      const weather = [
        { date: NEW_YEAR_EVE, hour: 1, rainChancePct: 0 },
        { date: NEW_YEAR, hour: 1, rainChancePct: 80 },
      ];
      expect(
        check([stop('p098', NEW_YEAR_EVE, '25:00', '26:00', { m1: ['p098-m3'] })], { weather }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p098 is outdoor; 2027-01-01 01:00 has 80% rain' },
      ]);
    });

    it('does not check an hour with no weather row: past the forecast, there is no check', () => {
      expect(
        check([stop('p016', '2027-01-10', '14:00', '16:00', { m1: ['p016-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([]);
    });

    it('checks a row for 2027-01-01 whatever today’s date is: the forecast source sets the window', () => {
      vi.useFakeTimers({ now: new Date('2027-03-01T05:00:00Z') });
      expect(
        check([stop('p016', NEW_YEAR, '14:00', '16:00', { m1: ['p016-m1'] })], {
          weather: FORECAST,
        }),
      ).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2027-01-01 14:00 has 80% rain' },
      ]);
    });
  });

  describe('rule 6 (missing-ticket): at a ticketed place, every member of the run has a ticket', () => {
    it('reports m2 with no item at p001 (ticketed 60,000), and no-item too', () => {
      const stops = [stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'] })];
      expect(check(stops, { labels: ['m1', 'm2'], capsVnd: [null, null] })).toEqual([
        { rule: 'missing-ticket', stopIndex: 0, member: 'm2', detail: 'm2 has no ticket for p001' },
        { rule: 'no-item', stopIndex: 0, member: 'm2', detail: 'm2 has no item at p001' },
      ]);
    });

    it('reports m2 with an empty list at p001 the same way', () => {
      const stops = [stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'], m2: [] })];
      expect(check(stops, { labels: ['m1', 'm2'], capsVnd: [null, null] })).toEqual([
        { rule: 'missing-ticket', stopIndex: 0, member: 'm2', detail: 'm2 has no ticket for p001' },
        { rule: 'no-item', stopIndex: 0, member: 'm2', detail: 'm2 has no item at p001' },
      ]);
    });

    it('reports p037 with only parking: p037 sells tickets, so an extra is not an entry', () => {
      expect(check([stop('p037', SAT, '09:00', '11:00', { m1: ['p037-m5'] })])).toEqual([
        { rule: 'missing-ticket', stopIndex: 0, member: 'm1', detail: 'm1 has no ticket for p037' },
      ]);
    });

    it('accepts p001’s free student ticket (0 VND): a ticket priced 0 counts', () => {
      expect(check([stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m3'] })])).toEqual([]);
    });

    it("does not count another place's ticket: p002's ticket at p001 is unknown-item, missing and no item", () => {
      expect(check([stop('p001', SAT, '09:00', '11:00', { m1: ['p002-m1'] })])).toEqual([
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p001 has no item p002-m1' },
        { rule: 'missing-ticket', stopIndex: 0, member: 'm1', detail: 'm1 has no ticket for p001' },
        { rule: 'no-item', stopIndex: 0, member: 'm1', detail: 'm1 has no item at p001' },
      ]);
    });

    it('asks no ticket at a place with no ticket price: p128 with no item is no-item only', () => {
      expect(check([stop('p128', SAT, '09:00', '10:00', { m1: [] })])).toEqual([
        { rule: 'no-item', stopIndex: 0, member: 'm1', detail: 'm1 has no item at p128' },
      ]);
    });

    it('asks no ticket at a free place that sells a 0 VND ticket item: p016, nothing for m2 is no-item only', () => {
      const stops = [stop('p016', SAT, '10:00', '11:00', { m1: ['p016-m1'] })];
      expect(check(stops, { labels: ['m1', 'm2'], capsVnd: [null, null] })).toEqual([
        { rule: 'no-item', stopIndex: 0, member: 'm2', detail: 'm2 has no item at p016' },
      ]);
    });

    it('does not check a member who joined after the run: they have no label', () => {
      const stops = [stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'] })];
      expect(check(stops, { labels: ['m1'], capsVnd: [null, 500000] })).toEqual([]);
    });

    describe('a pottery workshop that sells its session as service, not ticket (like p059–p062)', () => {
      // The fixture has no p059–p062, so the workshop is built inline from p128's shape.
      const workshop: Place = { ...catalog.get('p128')!, id: 'p059', ticketPriceVnd: 250000 };
      const items: MenuItem[] = [
        {
          id: 'p059-m1',
          placeId: 'p059',
          name: 'Pottery session',
          kind: 'service',
          priceVnd: 250000,
        },
        { id: 'p059-m2', placeId: 'p059', name: 'Tea', kind: 'drink', priceVnd: 20000 },
      ];
      const withWorkshop: ValidationContext['catalog'] = {
        get: (id) => (id === 'p059' ? workshop : catalog.get(id)),
        item: (id) => items.find((item) => item.id === id) ?? catalog.item(id),
        menu: (id) => (id === 'p059' ? items : catalog.menu(id)),
        travelMinutes: (from, to) => (from === to ? 0 : 10),
        isCandidate: (place) => place.id === 'p059' || catalog.isCandidate(place),
      };

      it('accepts the service session as the entry, and reports a member with no item under both rules', () => {
        const stops = [stop('p059', SAT, '09:00', '11:00', { m1: ['p059-m1'] })];
        expect(
          check(stops, { labels: ['m1', 'm2'], capsVnd: [null, null], catalog: withWorkshop }),
        ).toEqual([
          {
            rule: 'missing-ticket',
            stopIndex: 0,
            member: 'm2',
            detail: 'm2 has no ticket for p059',
          },
          { rule: 'no-item', stopIndex: 0, member: 'm2', detail: 'm2 has no item at p059' },
        ]);
      });

      it('accepts any item of the workshop, a drink included, when it sells no ticket item', () => {
        const stops = [stop('p059', SAT, '09:00', '11:00', { m1: ['p059-m2'] })];
        expect(check(stops, { catalog: withWorkshop })).toEqual([]);
      });
    });
  });

  describe('rule 7 (no-item): every member of the run has an item at every stop (eval NO_ITEM)', () => {
    const two: Partial<ValidationContext> = { labels: ['m1', 'm2'], capsVnd: [null, null] };
    const noItem = (stopIndex: number, member: 'm1' | 'm2' | 'm3', placeId: string) => ({
      rule: 'no-item',
      stopIndex,
      member,
      detail: `${member} has no item at ${placeId}`,
    });

    it('reports a member with no item at a free sight: p016, whose entry is free', () => {
      const stops = [stop('p016', SAT, '10:00', '11:00', { m1: ['p016-m1'] })];
      expect(check(stops, two)).toEqual([noItem(0, 'm2', 'p016')]);
    });

    it('accepts the free entry (0 VND) as the item: p016 for both', () => {
      const stops = [stop('p016', SAT, '10:00', '11:00', { m1: ['p016-m1'], m2: ['p016-m1'] })];
      expect(check(stops, two)).toEqual([]);
    });

    it('accepts a member with only a drink at a café: p128', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m2: ['p128-m3'] })];
      expect(check(stops, two)).toEqual([]);
    });

    it('reports an empty list the same as no list', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m2: [] })];
      expect(check(stops, two)).toEqual([noItem(0, 'm2', 'p128')]);
    });

    it('reports every member without an item, by member number, not only the first', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m2: ['p128-m1'] })];
      expect(check(stops, { labels: ['m1', 'm2', 'm3'], capsVnd: [null, null, null] })).toEqual([
        noItem(0, 'm1', 'p128'),
        noItem(0, 'm3', 'p128'),
      ]);
    });

    it('checks every stop: an item at the first does not cover the second', () => {
      const stops = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
        stop('p128', SAT, '10:00', '11:00', { m1: [] }),
      ];
      expect(check(stops)).toEqual([noItem(1, 'm1', 'p128')]);
    });

    it("does not count an invented item or another place's: unknown-item and no-item, at a free place too", () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m99', 'p001-m1'] })];
      expect(check(stops)).toEqual([
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p128 has no item p128-m99' },
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p128 has no item p001-m1' },
        noItem(0, 'm1', 'p128'),
      ]);
    });

    it('reports a member with no item at a ticketed place under both rules: missing-ticket, then no-item', () => {
      const stops = [stop('p001', SAT, '09:00', '11:00', { m1: ['p001-m1'] })];
      expect(check(stops, two)).toEqual([
        { rule: 'missing-ticket', stopIndex: 0, member: 'm2', detail: 'm2 has no ticket for p001' },
        noItem(0, 'm2', 'p001'),
      ]);
    });

    it('does not check a stop at an invented place: unknown-place is its only violation', () => {
      expect(check([stop('p999', SAT, '09:00', '10:00', { m1: [] })])).toEqual([
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
      ]);
    });

    it('checks a place that is not a candidate too (T1.9 refuses it): p902 sells nothing', () => {
      expect(check([stop('p902', SAT, '09:00', '10:00', { m1: [] })])).toEqual([
        {
          rule: 'not-candidate',
          stopIndex: 0,
          detail: 'p902 is not a candidate: no opening period or no menu item',
        },
        noItem(0, 'm1', 'p902'),
      ]);
    });

    // Guards: rules 6 and 7 run at every stop of a known place, whatever else is wrong with it.
    const noTicket = (stopIndex: number, member: 'm1' | 'm2', placeId: string) => ({
      rule: 'missing-ticket',
      stopIndex,
      member,
      detail: `${member} has no ticket for ${placeId}`,
    });

    it('reports every member of a stop whose items are {}, the likeliest empty answer', () => {
      expect(check([stop('p128', SAT, '09:00', '10:00', {})], two)).toEqual([
        noItem(0, 'm1', 'p128'),
        noItem(0, 'm2', 'p128'),
      ]);
    });

    it('reports a member with nothing at two stops once at each', () => {
      const stops = [
        stop('p128', SAT, '09:00', '10:00', {}),
        stop('p128', SAT, '10:00', '11:00', { m1: [] }),
      ];
      expect(check(stops)).toEqual([noItem(0, 'm1', 'p128'), noItem(1, 'm1', 'p128')]);
    });

    it('checks a closed stop too: p002 on a Monday with nothing is closed, missing-ticket and no-item', () => {
      expect(check([stop('p002', MON, '09:00', '10:00', {})])).toEqual([
        { rule: 'closed', stopIndex: 0, detail: 'p002 is closed on Mon' },
        noTicket(0, 'm1', 'p002'),
        noItem(0, 'm1', 'p002'),
      ]);
    });

    it('checks an outdoor stop in the rain too: p037 with nothing is rain, missing-ticket and no-item', () => {
      const weather: HourlyWeather[] = [{ date: NEW_YEAR, hour: 14, rainChancePct: 80 }];
      expect(check([stop('p037', NEW_YEAR, '14:30', '15:10', {})], { weather })).toEqual([
        { rule: 'rain', stopIndex: 0, detail: 'p037 is outdoor; 2027-01-01 14:00 has 80% rain' },
        noTicket(0, 'm1', 'p037'),
        noItem(0, 'm1', 'p037'),
      ]);
    });

    it('checks the stops after an invented place: p999, then p001 with nothing', () => {
      const stops = [
        stop('p999', SAT, '08:00', '09:00', {}),
        stop('p001', SAT, '10:00', '11:00', {}),
      ];
      expect(check(stops)).toEqual([
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
        noTicket(1, 'm1', 'p001'),
        noItem(1, 'm1', 'p001'),
      ]);
    });

    it('checks a stop past 24:00: p053 from 24:00 Saturday with nothing', () => {
      expect(check([stop('p053', SAT, '24:00', '24:30', { m1: [] })])).toEqual([
        noTicket(0, 'm1', 'p053'),
        noItem(0, 'm1', 'p053'),
      ]);
    });

    it('does not check a member who joined after the run, nor a label outside it', () => {
      const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] })];
      expect(check(stops, { labels: ['m1'], capsVnd: [null, 500000] })).toEqual([]);
      const outside = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'], m9: [] })];
      expect(check(outside).map((v) => v.rule)).toEqual(['schema']);
    });
  });

  describe('rule 8 (not-candidate): every stop is at a candidate, on Save too (eval PLACE_NOT_CANDIDATE)', () => {
    const notCandidate = (stopIndex: number, placeId: string) => ({
      rule: 'not-candidate',
      stopIndex,
      detail: `${placeId} is not a candidate: no opening period or no menu item`,
    });
    const noItem = (stopIndex: number, member: 'm1' | 'm2', placeId: string) => ({
      rule: 'no-item',
      stopIndex,
      member,
      detail: `${member} has no item at ${placeId}`,
    });
    /** The fixture's catalog with one more place, built inline: it has no menu item. */
    const withPlace = (extra: Place): ValidationContext['catalog'] => ({
      get: (id) => (id === extra.id ? extra : catalog.get(id)),
      item: (id) => catalog.item(id),
      menu: (id) => catalog.menu(id),
      travelMinutes: (from, to) => catalog.travelMinutes(from, to),
      isCandidate: (place) => catalog.isCandidate(place),
    });

    it('reports p901, which has no opening period, with its own item: not-candidate and closed', () => {
      expect(check([stop('p901', SAT, '09:00', '10:00', { m1: ['p901-m1'] })])).toEqual([
        notCandidate(0, 'p901'),
        { rule: 'closed', stopIndex: 0, detail: 'p901 is closed on Sat' },
      ]);
    });

    it('reports p902, which sells nothing, while it is open: not-candidate, unknown-item and no-item', () => {
      expect(check([stop('p902', SAT, '09:00', '10:00', { m1: ['p902-m1'] })])).toEqual([
        notCandidate(0, 'p902'),
        { rule: 'unknown-item', stopIndex: 0, member: 'm1', detail: 'p902 has no item p902-m1' },
        noItem(0, 'm1', 'p902'),
      ]);
    });

    it('reports every such stop, not only the first: p901, then p902', () => {
      const stops = [
        stop('p901', SAT, '09:00', '10:00', { m1: ['p901-m1'] }),
        stop('p902', SAT, '11:00', '12:00', { m1: [] }),
      ];
      expect(check(stops).filter((v) => v.rule === 'not-candidate')).toEqual([
        notCandidate(0, 'p901'),
        notCandidate(1, 'p902'),
      ]);
    });

    it('does not report a candidate: p128 next to p902', () => {
      const stops = [
        stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
        stop('p902', SAT, '11:00', '12:00', { m1: [] }),
      ];
      expect(check(stops).filter((v) => v.rule === 'not-candidate')).toEqual([
        notCandidate(1, 'p902'),
      ]);
    });

    // Guards: the rule fires whatever else is wrong with the stop, and the stop's other rules
    // still run, as the eval still checks CLOSED and RAIN at such a stop.
    it('reports a stop whose items are {}: not-candidate, and no-item for every member', () => {
      const two: Partial<ValidationContext> = { labels: ['m1', 'm2'], capsVnd: [null, null] };
      expect(check([stop('p902', SAT, '09:00', '10:00', {})], two)).toEqual([
        notCandidate(0, 'p902'),
        noItem(0, 'm1', 'p902'),
        noItem(0, 'm2', 'p902'),
      ]);
    });

    it('reports a closed stop too: p902 from 24:00 Saturday, past its 23:00 closing', () => {
      expect(check([stop('p902', SAT, '24:00', '24:30', { m1: [] })])).toEqual([
        notCandidate(0, 'p902'),
        {
          rule: 'closed',
          stopIndex: 0,
          detail: 'p902 is open 07:00–23:00 on Sat; the visit is 24:00–24:30',
        },
        noItem(0, 'm1', 'p902'),
      ]);
    });

    it('reports an outdoor stop in the rain too: p903, outdoor with no menu, is rain as well', () => {
      // Built inline: the fixture's two non-candidates are indoor. p016's hours, no menu item.
      const withOutdoor = withPlace({ ...catalog.get('p016')!, id: 'p903' });
      const weather: HourlyWeather[] = [{ date: NEW_YEAR, hour: 14, rainChancePct: 80 }];
      expect(
        check([stop('p903', NEW_YEAR, '14:30', '15:10', {})], { catalog: withOutdoor, weather }),
      ).toEqual([
        notCandidate(0, 'p903'),
        { rule: 'rain', stopIndex: 0, detail: 'p903 is outdoor; 2027-01-01 14:00 has 80% rain' },
        noItem(0, 'm1', 'p903'),
      ]);
    });

    it('reports a ticketed stop with no ticket too: p904, p902 with a ticket price, is missing-ticket', () => {
      // Built inline: the fixture's two non-candidates are free.
      const ticketed = withPlace({ ...catalog.get('p902')!, id: 'p904', ticketPriceVnd: 50_000 });
      expect(
        check([stop('p904', SAT, '09:00', '10:00', { m1: [] })], { catalog: ticketed }),
      ).toEqual([
        notCandidate(0, 'p904'),
        { rule: 'missing-ticket', stopIndex: 0, member: 'm1', detail: 'm1 has no ticket for p904' },
        noItem(0, 'm1', 'p904'),
      ]);
    });

    it('checks the travel time to and from such a stop, from the start too: p902 between p128s', () => {
      // p128 to p902 and p902 to p128 both take 10 min; each gap is 5.
      const stops = [
        stop('p902', SAT, '08:05', '09:00', { m1: [] }),
        stop('p128', SAT, '09:05', '10:00', { m1: ['p128-m1'] }),
      ];
      expect(check(stops, { start: { placeId: 'p128' } })).toEqual([
        notCandidate(0, 'p902'),
        {
          rule: 'travel-time',
          stopIndex: 0,
          detail: 'the start p128 to p902 takes 10 min, the gap from 08:00 is 5 min',
        },
        {
          rule: 'travel-time',
          stopIndex: 1,
          detail: 'p902 to p128 takes 10 min, the gap is 5 min',
        },
        noItem(0, 'm1', 'p902'),
      ]);
    });

    it('counts the spending at such a stop: p901’s 30,000 item is over a 20,000 cap', () => {
      expect(
        check([stop('p901', SAT, '09:00', '10:00', { m1: ['p901-m1'] })], { capsVnd: [20_000] }),
      ).toEqual([
        notCandidate(0, 'p901'),
        { rule: 'closed', stopIndex: 0, detail: 'p901 is closed on Sat' },
        {
          rule: 'over-member-cap',
          member: 'm1',
          detail: 'm1 spends 30000 VND, above lowest cap 20000 VND',
        },
      ]);
    });

    it('reports the stop after an invented place: p999, then p902', () => {
      const stops = [
        stop('p999', SAT, '08:00', '09:00', {}),
        stop('p902', SAT, '10:00', '11:00', {}),
      ];
      expect(check(stops)).toEqual([
        { rule: 'unknown-place', stopIndex: 0, detail: 'no place p999' },
        notCandidate(1, 'p902'),
        noItem(1, 'm1', 'p902'),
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
      stops[1] = { ...stops[1]!, items: { m1: ['p128-m1', 'p128-m42'], m2: ['p128-m3'] } };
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

    it('refuses a member over the lowest cap: over-member-cap (m1, with no cap of their own)', () => {
      const stops = day();
      stops[2] = { ...stops[2]!, items: { m1: ['p098-m3', 'p098-m1'], m2: ['p098-m4'] } };
      expect(rules(stops)).toEqual(['over-member-cap']);
    });
  });
});

describe('checkPins (agent drafts only)', () => {
  const schedule = {
    stops: [
      stop('p001', SAT, '09:00', '11:00', {}),
      stop('p128', SAT, '11:15', '12:00', {}),
      stop('p001', SAT, '15:00', '16:00', {}),
    ],
  };

  it('accepts a draft with every pinned place and no removed one', () => {
    expect(checkPins(schedule, ['p001', 'p128'], ['p037'])).toEqual([]);
  });

  it('reports a pinned place missing from the draft, with no stop', () => {
    expect(checkPins(schedule, ['p001', 'p037', 'p016'], [])).toEqual([
      { rule: 'pin-missing', detail: 'pinned p037 is not in the schedule' },
      { rule: 'pin-missing', detail: 'pinned p016 is not in the schedule' },
    ]);
  });

  it('reports a removed place at every stop where it appears', () => {
    expect(checkPins(schedule, [], ['p001'])).toEqual([
      { rule: 'removed-present', stopIndex: 0, detail: 'removed p001 is in the schedule' },
      { rule: 'removed-present', stopIndex: 2, detail: 'removed p001 is in the schedule' },
    ]);
  });

  it('reports missing pins before removed places', () => {
    expect(checkPins(schedule, ['p037'], ['p128'])).toEqual([
      { rule: 'pin-missing', detail: 'pinned p037 is not in the schedule' },
      { rule: 'removed-present', stopIndex: 1, detail: 'removed p128 is in the schedule' },
    ]);
  });

  it('is not part of validate: a draft missing a pin has no violation there', () => {
    expect(validate(schedule, ctx({ labels: [] }))).toEqual([]);
  });
});

describe('checkRequest (agent drafts only)', () => {
  const request = { dates: [SAT, SUN], dayStart: '08:00', dayEnd: '25:00' };

  it('accepts stops on the dates asked for, within the day, up to the edges', () => {
    const stops = [
      stop('p001', SAT, '08:00', '10:00', {}),
      stop('p098', SAT, '23:00', '25:00', {}),
      stop('p128', SUN, '09:00', '10:00', {}),
    ];
    expect(checkRequest({ stops }, request)).toEqual([]);
  });

  it('reports a schedule with no stop as no-stops for every date, which validate accepts', () => {
    // Never fewer than a draft that fills some of the dates: the loop keeps the fewest.
    expect(checkRequest({ stops: [] }, request)).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` },
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
    expect(validate({ stops: [] }, ctx())).toEqual([]);
  });

  it('checks a request of one date too: empty, or with its only stop from 24:00', () => {
    const one = { dates: [SAT], dayStart: '20:00', dayEnd: '26:00' };
    const noStop = [{ rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` }];
    expect(checkRequest({ stops: [] }, one)).toEqual(noStop);
    expect(checkRequest({ stops: [stop('p053', SAT, '24:00', '24:30', {})] }, one)).toEqual(noStop);
  });

  it('reports a requested date with no stop as no-stops, naming the date, which validate accepts', () => {
    const stops = [stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] })];
    expect(checkRequest({ stops }, request)).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
    expect(validate({ stops }, ctx())).toEqual([]);
  });

  it('reports every empty date, in the order of the request, the first included', () => {
    const MON_AFTER = '2026-12-14';
    const stops = [stop('p128', SUN, '09:00', '10:00', {})];
    expect(checkRequest({ stops }, { ...request, dates: [SAT, SUN, MON_AFTER] })).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` },
      { rule: 'no-stops', detail: `no stop on ${MON_AFTER} before 24:00` },
    ]);
  });

  it('counts a stop for its date only when it starts before 24:00: from 24:00 it fills neither date', () => {
    // 23:59 Saturday fills Saturday. 24:00 Saturday is the eval's 00:00 Sunday: it does not fill
    // Saturday (the eval reads it on Sunday), nor Sunday (it is Saturday evening's stop here).
    const late = [stop('p098', SAT, '23:59', '25:00', {}), stop('p053', SAT, '24:00', '25:00', {})];
    expect(checkRequest({ stops: late }, request)).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
    const afterMidnight = [stop('p053', SAT, '24:00', '25:00', {})];
    expect(checkRequest({ stops: afterMidnight }, request)).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` },
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
  });

  it('counts a stop before dayStart for its date: it is outside-request only', () => {
    const stops = [
      stop('p001', SAT, '07:00', '07:30', {}),
      stop('p128', SUN, '09:00', '10:00', {}),
    ];
    expect(checkRequest({ stops }, request)).toEqual([
      {
        rule: 'outside-request',
        stopIndex: 0,
        detail: 'p001 is 07:00–07:30, outside the day 08:00–25:00',
      },
    ]);
  });

  it('does not count a stop on a date the request does not have', () => {
    const stops = [stop('p128', MON, '09:00', '10:00', {})];
    expect(checkRequest({ stops }, request)).toEqual([
      { rule: 'no-stops', detail: `no stop on ${SAT} before 24:00` },
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
      {
        rule: 'outside-request',
        stopIndex: 0,
        detail: `p128 is on ${MON}, not a date of the request`,
      },
    ]);
  });

  it('reports a stop on a date the request does not have, once, even outside the hours too', () => {
    const stops = [
      stop('p001', SAT, '09:00', '10:00', {}),
      stop('p128', MON, '06:00', '07:00', {}),
      stop('p128', SUN, '09:00', '10:00', {}),
    ];
    expect(checkRequest({ stops }, request)).toEqual([
      {
        rule: 'outside-request',
        stopIndex: 1,
        detail: `p128 is on ${MON}, not a date of the request`,
      },
    ]);
  });

  it('reports a stop that starts before dayStart or ends after dayEnd', () => {
    const stops = [
      stop('p001', SAT, '07:59', '10:00', {}),
      stop('p128', SAT, '11:00', '12:00', {}),
      stop('p098', SUN, '23:00', '25:01', {}),
    ];
    expect(checkRequest({ stops }, request)).toEqual([
      {
        rule: 'outside-request',
        stopIndex: 0,
        detail: 'p001 is 07:59–10:00, outside the day 08:00–25:00',
      },
      {
        rule: 'outside-request',
        stopIndex: 2,
        detail: 'p098 is 23:00–25:01, outside the day 08:00–25:00',
      },
    ]);
  });

  it('is not part of validate: a stop outside the request has no violation there', () => {
    const stops = [
      stop('p128', SAT, '09:00', '10:00', { m1: ['p128-m1'] }),
      stop('p128', SUN, '09:00', '10:00', { m1: ['p128-m1'] }),
      stop('p128', MON, '09:00', '10:00', { m1: ['p128-m1'] }),
    ];
    expect(checkRequest({ stops }, request)).toHaveLength(1);
    expect(validate({ stops }, ctx())).toEqual([]);
  });
});

describe('draftViolations (agent drafts: the loop’s check and validate_plan)', () => {
  it('checks the draft against every part of the run: labels, caps, total, weather, pins, request', () => {
    const request: PlanRequest = {
      dates: [SAT],
      dayStart: '08:00',
      dayEnd: '12:00',
      start: { placeId: 'p128' },
      groupTotalVnd: 100_000,
      members: [
        { label: 'm1', capVnd: 50_000, interests: [] },
        { label: 'm2', capVnd: null, interests: [] },
      ],
    };
    const stops = [
      // 60,000 each: both over m1's 50,000, which m2 is held to; 120,000 over the 100,000 total.
      stop('p001', SAT, '09:00', '10:00', {
        m1: ['p001-m1'],
        m2: ['p001-m1'],
        m3: ['p001-m3'],
      }),
      // Outdoor, 80% rain at 11:00, and ends after dayEnd.
      stop('p016', SAT, '11:00', '13:00', { m1: ['p016-m1'], m2: ['p016-m1'] }),
    ];
    const weather: HourlyWeather[] = [{ date: SAT, hour: 11, rainChancePct: 80 }];

    const violations = draftViolations(
      { stops },
      { request, pins: ['p128'], removals: ['p001'] },
      catalog,
      weather,
    );

    expect(violations.map(({ rule, stopIndex, member }) => ({ rule, stopIndex, member }))).toEqual([
      { rule: 'schema', stopIndex: 0, member: 'm3' },
      { rule: 'over-member-cap', stopIndex: undefined, member: 'm1' },
      { rule: 'over-member-cap', stopIndex: undefined, member: 'm2' },
      { rule: 'over-group-total', stopIndex: undefined, member: undefined },
      { rule: 'rain', stopIndex: 1, member: undefined },
      { rule: 'pin-missing', stopIndex: undefined, member: undefined },
      { rule: 'removed-present', stopIndex: 0, member: undefined },
      { rule: 'outside-request', stopIndex: 1, member: undefined },
    ]);
  });

  it('checks the leg from the start with the request’s start and dayStart', () => {
    const request: PlanRequest = {
      dates: [SAT],
      dayStart: '14:00',
      dayEnd: '22:00',
      start: { placeId: 'p001' },
      groupTotalVnd: 10_000_000,
      members: [{ label: 'm1', capVnd: null, interests: [] }],
    };
    const stops = [stop('p098', SAT, '14:10', '15:00', { m1: ['p098-m3'] })];
    expect(draftViolations({ stops }, { request, pins: [], removals: [] }, catalog, [])).toEqual([
      {
        rule: 'travel-time',
        stopIndex: 0,
        detail: 'the start p001 to p098 takes 11 min, the gap from 14:00 is 10 min',
      },
    ]);
  });

  it('checks every stop’s place and every date of the request: p902 on Saturday, nothing on Sunday', () => {
    const request: PlanRequest = {
      dates: [SAT, SUN],
      dayStart: '08:00',
      dayEnd: '22:00',
      start: { lat: 10.7769, lon: 106.7009 },
      groupTotalVnd: 10_000_000,
      members: [{ label: 'm1', capVnd: null, interests: [] }],
    };
    const stops = [stop('p902', SAT, '09:00', '10:00', { m1: [] })];
    expect(draftViolations({ stops }, { request, pins: [], removals: [] }, catalog, [])).toEqual([
      {
        rule: 'not-candidate',
        stopIndex: 0,
        detail: 'p902 is not a candidate: no opening period or no menu item',
      },
      { rule: 'no-item', stopIndex: 0, member: 'm1', detail: 'm1 has no item at p902' },
      { rule: 'no-stops', detail: `no stop on ${SUN} before 24:00` },
    ]);
  });
});

describe('weatherDates (the rows rule 5 reads for a draft)', () => {
  it('adds the day after each date, not only the last, when the dates are not consecutive', () => {
    // Saturday and Monday: Sunday's early hours belong to Saturday's evening, Tuesday's to Monday's.
    expect(weatherDates({ dates: [SAT, '2026-12-14'], dayEnd: '25:00' })).toEqual([
      SAT,
      SUN,
      '2026-12-14',
      '2026-12-15',
    ]);
  });

  it('is the request’s dates, in order and each once, when the day ends by 24:00', () => {
    expect(weatherDates({ dates: [SUN, SAT], dayEnd: '24:00' })).toEqual([SAT, SUN]);
  });

  it('adds the day after each date when the day ends past 24:00', () => {
    expect(weatherDates({ dates: [SUN, SAT], dayEnd: '24:01' })).toEqual([SAT, SUN, '2026-12-14']);
    expect(weatherDates({ dates: [NEW_YEAR_EVE], dayEnd: '47:59' })).toEqual([
      NEW_YEAR_EVE,
      NEW_YEAR,
    ]);
  });
});

describe('entryNeeded (rules 6 and 7, and get_menu’s entry)', () => {
  it('asks for a ticket item at a ticketed place that sells one', () => {
    expect(entryNeeded({ ticketPriceVnd: 60000 }, [{ kind: 'food' }, { kind: 'ticket' }])).toBe(
      'ticket',
    );
  });

  it('asks for any item at a ticketed place that sells no ticket item', () => {
    expect(entryNeeded({ ticketPriceVnd: 250000 }, [{ kind: 'service' }])).toBe('any-item');
  });

  it('asks for any item at a free place, even one that sells ticket items (rule 7)', () => {
    expect(entryNeeded({ ticketPriceVnd: 0 }, [{ kind: 'ticket' }])).toBe('any-item');
    expect(entryNeeded({ ticketPriceVnd: 0 }, [])).toBe('any-item');
  });
});
