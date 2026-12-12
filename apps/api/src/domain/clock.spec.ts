import { afterEach, describe, expect, it } from 'vitest';
import { addDays, dayNumber, vietnamDate } from './clock';

describe('vietnamDate: Vietnam’s calendar date at an instant (UTC+7, no daylight saving)', () => {
  const saved = process.env.TZ;
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
    it(`turns at 17:00 UTC, whatever the server’s zone (TZ=${zone})`, () => {
      process.env.TZ = zone;
      expect(vietnamDate(Date.UTC(2026, 11, 25, 16, 59, 59, 999))).toBe('2026-12-25');
      expect(vietnamDate(Date.UTC(2026, 11, 25, 17, 0, 0, 0))).toBe('2026-12-26');
      expect(vietnamDate(Date.UTC(2026, 11, 31, 17, 30))).toBe('2027-01-01');
    });
  }
});

describe('dayNumber and addDays: calendar days, never through the server’s zone', () => {
  const saved = process.env.TZ;
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  // New York moves its clocks on 2027-03-14 and 2027-11-07: a day there is 23 or 25 hours.
  for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
    it(`counts whole days across a clock change (TZ=${zone})`, () => {
      process.env.TZ = zone;
      expect(dayNumber('1970-01-02')).toBe(1);
      expect(dayNumber('2027-03-15') - dayNumber('2027-03-08')).toBe(7);
      expect(dayNumber('2027-11-08') - dayNumber('2027-11-01')).toBe(7);
      expect(addDays('2027-03-08', 7)).toBe('2027-03-15');
      expect(addDays('2027-11-01', 7)).toBe('2027-11-08');
    });
  }

  it('crosses a month, a year end and a leap day', () => {
    expect(addDays('2026-12-28', 6)).toBe('2027-01-03');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-14', 0)).toBe('2026-12-14');
  });

  // eval.mjs counts days with Date.parse(`${date}T00:00:00Z`), which reads 0050 as the year 50;
  // Date.UTC would read it as 1950.
  it('reads the years 0000–0099 as written, as eval.mjs does', () => {
    expect(dayNumber('0050-01-01')).toBe(Date.parse('0050-01-01T00:00:00Z') / 86_400_000);
    expect(dayNumber('0000-01-01')).toBe(Date.parse('0000-01-01T00:00:00Z') / 86_400_000);
    expect(dayNumber('0050-01-01')).toBeLessThan(dayNumber('1949-06-01'));
    expect(addDays('0050-01-01', 1)).toBe('0050-01-02');
    expect(addDays('0099-12-31', 1)).toBe('0100-01-01');
  });
});
