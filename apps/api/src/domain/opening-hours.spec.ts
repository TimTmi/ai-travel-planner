import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from './clock';
import { isOpenAt, isOpenDuring, openingPeriods } from './opening-hours';
import { WEEKDAYS, type Place, type Weekday, type WeeklyHours } from './types';

const catalog = fixtureCatalog();

function place(id: string): Place {
  const found = catalog.get(id);
  if (!found) throw new Error(`fixture has no ${id}`);
  return found;
}

// Vietnam calendar dates; the weekday comes from the date itself, never the server's zone.
const MON = '2026-12-07';
const TUE = '2026-12-08';
const FRI = '2026-12-11';
const SAT = '2026-12-12';
const SUN = '2026-12-13';

// Run in UTC−11, where midnight UTC is still the previous day: code that took the weekday from
// the server's zone would fail here, whatever zone CI runs in.
const serverZone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Pacific/Pago_Pago';
});
afterAll(() => {
  if (serverZone === undefined) delete process.env.TZ;
  else process.env.TZ = serverZone;
});

/** Closed all week except Sunday 22:00–26:00. */
const SUNDAY_NIGHT: WeeklyHours = {
  ...(Object.fromEntries(WEEKDAYS.map((day) => [day, []])) as unknown as WeeklyHours),
  sun: [{ opens: 1320, closes: 1560 }],
};

/** A visit on `date` from `from` to `to`, both "HH:MM" from midnight of `date` (may pass 24). */
function openDuring(id: string, date: string, from: string, to: string): boolean {
  return isOpenDuring(place(id), date, parseClock(from), parseClock(to));
}

describe('isOpenDuring', () => {
  describe('p001, 07:30–17:30 every day', () => {
    it('is open for a visit inside the period', () => {
      expect(openDuring('p001', SAT, '09:00', '11:00')).toBe(true);
    });

    it('is closed for a visit that runs past closing', () => {
      expect(openDuring('p001', SAT, '17:00', '18:00')).toBe(false);
    });

    it('is closed for a visit that starts before opening', () => {
      expect(openDuring('p001', SAT, '07:00', '08:00')).toBe(false);
    });

    it('is closed for a visit that does not last (from must be before to)', () => {
      expect(openDuring('p001', SAT, '10:00', '10:00')).toBe(false);
      expect(openDuring('p001', SAT, '11:00', '10:00')).toBe(false);
    });
  });

  describe('p002, closed Monday; 08:00–11:30 and 13:00–17:00 otherwise', () => {
    it('is closed for any visit on a Monday', () => {
      expect(openDuring('p002', MON, '09:00', '11:00')).toBe(false);
      expect(openDuring('p002', MON, '13:00', '17:00')).toBe(false);
    });

    it('is open for a visit inside the morning period', () => {
      expect(openDuring('p002', SAT, '09:00', '11:00')).toBe(true);
    });

    it('is closed across the midday break, even though both ends are inside a period', () => {
      expect(openDuring('p002', SAT, '11:00', '13:30')).toBe(false);
    });

    it('is open for a visit on the exact bounds of a period', () => {
      expect(openDuring('p002', SAT, '13:00', '17:00')).toBe(true);
    });

    it('checks a stop written past 24:00 against the next day’s hours: Sunday morning open, Monday closed', () => {
      expect(openDuring('p002', SAT, '32:00', '33:00')).toBe(true);
      expect(openDuring('p002', SUN, '32:00', '33:00')).toBe(false);
    });
  });

  describe('p016, 00:00–24:00 every day', () => {
    it('is open for the whole day', () => {
      expect(openDuring('p016', SAT, '00:00', '24:00')).toBe(true);
    });

    it('is closed overnight: the day ends at 24:00 and the next day’s 00:00 period never combines with it', () => {
      expect(openDuring('p016', SAT, '23:00', '25:00')).toBe(false);
    });

    it('is open for a stop written after midnight on the evening’s date, through the next day’s period', () => {
      expect(openDuring('p016', SAT, '24:30', '25:30')).toBe(true);
    });
  });

  describe('p098, 14:00–26:00 every day', () => {
    it('is open for a Saturday-night visit past midnight', () => {
      expect(openDuring('p098', SAT, '22:00', '25:00')).toBe(true);
    });

    it('is open at 00:30–01:30 on Sunday through Saturday’s period', () => {
      expect(openDuring('p098', SUN, '00:30', '01:30')).toBe(true);
    });

    it('is closed at 02:00–03:00 on Sunday, after Saturday’s period ends', () => {
      expect(openDuring('p098', SUN, '02:00', '03:00')).toBe(false);
    });

    it('is closed for a visit that ends at opening', () => {
      expect(openDuring('p098', SAT, '12:00', '14:00')).toBe(false);
    });
  });

  describe('p053, Sat/Sun 09:30–25:00, weekdays 10:00–25:00', () => {
    it('uses the weekday of the date: open at 09:30 on Saturday, closed on Friday', () => {
      expect(openDuring('p053', SAT, '09:30', '10:00')).toBe(true);
      expect(openDuring('p053', FRI, '09:30', '10:00')).toBe(false);
    });

    it('keeps its usual hours on a public holiday (D9): Friday 2027-01-01', () => {
      expect(openDuring('p053', '2027-01-01', '10:00', '11:00')).toBe(true);
    });
  });

  describe('a period past 24:00 on Sunday only (hours built inline)', () => {
    // The fixture's late places have the same hours every day, so only hours like these tell
    // the previous weekday apart from the same or the next one, across the Sunday→Monday wrap.
    const lateOnSunday: Place = { ...place('p098'), openingHours: SUNDAY_NIGHT };
    const visit = (date: string) => isOpenDuring(lateOnSunday, date, 30, 90);

    it('is open at 00:30–01:30 on Monday through Sunday’s period, and on no other day', () => {
      expect(visit(MON)).toBe(true);
      expect(visit(SUN)).toBe(false);
      expect(visit(TUE)).toBe(false);
    });
  });

  describe('p901, no opening hours', () => {
    it('is closed on every day', () => {
      for (const date of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', FRI, SAT, SUN]) {
        expect(openDuring('p901', date, '00:00', '24:00')).toBe(false);
        expect(openDuring('p901', date, '09:00', '10:00')).toBe(false);
      }
    });
  });
});

describe('isOpenAt (the openAt search filter)', () => {
  function openAt(id: string, weekday: Weekday, time: string): boolean {
    return isOpenAt(place(id).openingHours, weekday, parseClock(time));
  }

  it('matches a time inside a period: sat-14:30 at p002', () => {
    expect(openAt('p002', 'sat', '14:30')).toBe(true);
  });

  it('does not match a midday break: sat-12:00 at p002', () => {
    expect(openAt('p002', 'sat', '12:00')).toBe(false);
  });

  it('matches the previous weekday’s period past 24:00: sat-01:00 at p098 (Friday 14:00–26:00)', () => {
    expect(openAt('p098', 'sat', '01:00')).toBe(true);
  });

  it('wraps the week: mon-01:00 matches only Sunday’s period past 24:00', () => {
    expect(isOpenAt(SUNDAY_NIGHT, 'mon', 60)).toBe(true);
    expect(isOpenAt(SUNDAY_NIGHT, 'sun', 60)).toBe(false);
    expect(isOpenAt(SUNDAY_NIGHT, 'tue', 60)).toBe(false);
  });

  it('does not match the closing minute itself: sat-17:30 at p001', () => {
    expect(openAt('p001', 'sat', '17:29')).toBe(true);
    expect(openAt('p001', 'sat', '17:30')).toBe(false);
  });
});

describe('openingPeriods: the periods a visit on a day can fall in, in that day’s minutes', () => {
  const span = (opens: string, closes: string) => ({
    opens: parseClock(opens),
    closes: parseClock(closes),
  });

  it('adds the previous day’s period past 24:00 from 00:00, and the next day’s up to 48:00', () => {
    // p098 opens 14:00–26:00 every day.
    expect(openingPeriods(place('p098').openingHours, 'sat')).toEqual([
      span('00:00', '02:00'),
      span('14:00', '26:00'),
      { opens: parseClock('38:00'), closes: 2880 },
    ]);
  });

  it('keeps two all-day periods apart: a visit cannot run from one into the other', () => {
    expect(openingPeriods(place('p016').openingHours, 'sat')).toEqual([
      { opens: 0, closes: 1440 },
      { opens: 1440, closes: 2880 },
    ]);
  });

  it('keeps a midday break, and gives only the next day’s periods on a closed day', () => {
    // p002 is closed on Mondays; on Tuesdays it opens 08:00–11:30 and 13:00–17:00.
    expect(openingPeriods(place('p002').openingHours, 'mon')).toEqual([
      span('32:00', '35:30'),
      span('37:00', '41:00'),
    ]);
    expect(openingPeriods(place('p002').openingHours, 'tue').slice(0, 2)).toEqual([
      span('08:00', '11:30'),
      span('13:00', '17:00'),
    ]);
  });

  it('lists the periods by opening even when the data lists them otherwise', () => {
    const hours: WeeklyHours = {
      ...Object.fromEntries(WEEKDAYS.map((d) => [d, []])),
      sat: [span('13:00', '17:00'), span('08:00', '11:30')],
    } as WeeklyHours;
    expect(openingPeriods(hours, 'sat')).toEqual([span('08:00', '11:30'), span('13:00', '17:00')]);
  });
});
