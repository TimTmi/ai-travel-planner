import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from '../domain/clock';
import type { HourlyWeather } from '../domain/types';
import { validate, weatherDates } from '../domain/validate';
import { fileWeatherSource } from './file-weather-source';
import { forecastWindowSource, inForecastWindow, missingForecastHours } from './forecast-window';
import type { WeatherSource } from './weather-source';

// The forecast window of a request's `asOf` (T1.10, eval/README.md "The forecast window"): 7 days,
// `asOf` as day 1, so `asOf` + 6 is the last. The agent command keeps only those rows, so rule 5
// never refuses rain past them, and refuses a request whose window misses an hour it asks for, as
// eval.mjs's loadRequests does (exit code 2). eval.mjs's `inForecast`: 0 <= offset < 7.
const AS_OF = '2026-12-14';
const DAY_6 = '2026-12-20';
const DAY_7 = '2026-12-21';
const BEFORE = '2026-12-13';
const live = () => new AbortController().signal;
const REPO = join(__dirname, '../../../..');

/** 24 hourly rows for a date, 10% except the hours given. */
function day(date: string, pct: Record<number, number> = {}): HourlyWeather[] {
  return Array.from({ length: 24 }, (_, hour) => ({ date, hour, rainChancePct: pct[hour] ?? 10 }));
}

/** A source answering these rows for the dates asked, and these holidays. */
function rowsSource(rows: HourlyWeather[], holidays = [{ date: DAY_7, name: 'A holiday' }]) {
  return {
    hourly: (dates: readonly string[]) =>
      Promise.resolve(rows.filter((row) => dates.includes(row.date))),
    holidays: (dates: readonly string[]) => holidays.filter((h) => dates.includes(h.date)),
  } satisfies WeatherSource;
}

/** Rows with these hours of a date taken out. */
function without(rows: HourlyWeather[], date: string, hours: number[]): HourlyWeather[] {
  return rows.filter((row) => row.date !== date || !hours.includes(row.hour));
}

const request = (dates: string[], from: string, to: string) => ({
  asOf: AS_OF,
  dates,
  fromMin: parseClock(from),
  toMin: parseClock(to),
});

describe('inForecastWindow', () => {
  it('holds from asOf, day 1, to asOf + 6', () => {
    expect(inForecastWindow(AS_OF, AS_OF)).toBe(true);
    expect(inForecastWindow(AS_OF, '2026-12-17')).toBe(true);
    expect(inForecastWindow(AS_OF, DAY_6)).toBe(true);
  });

  it('does not hold on asOf + 7, later, or before asOf', () => {
    expect(inForecastWindow(AS_OF, DAY_7)).toBe(false);
    expect(inForecastWindow(AS_OF, '2026-12-24')).toBe(false);
    expect(inForecastWindow(AS_OF, BEFORE)).toBe(false);
  });

  it('counts days across a month and a year', () => {
    expect(inForecastWindow('2026-12-28', '2027-01-03')).toBe(true);
    expect(inForecastWindow('2026-12-28', '2027-01-04')).toBe(false);
    expect(inForecastWindow('2027-02-25', '2027-03-03')).toBe(true);
    expect(inForecastWindow('2027-02-25', '2027-03-04')).toBe(false);
  });

  it('reads the years 0000–0099 as written, as eval.mjs does', () => {
    expect(inForecastWindow('0099-12-31', '0100-01-06')).toBe(true);
    expect(inForecastWindow('0099-12-31', '1999-12-31')).toBe(false);
  });
});

describe('inForecastWindow, whatever the server’s zone', () => {
  const saved = process.env.TZ;
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  // New York moves its clocks on 2027-03-14: through its zone, asOf + 7 would be 6.958 days away.
  for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
    it(`ends on asOf + 6 across a clock change (TZ=${zone})`, () => {
      process.env.TZ = zone;
      expect(inForecastWindow('2027-03-08', '2027-03-14')).toBe(true);
      expect(inForecastWindow('2027-03-08', '2027-03-15')).toBe(false);
    });
  }
});

describe('forecastWindowSource', () => {
  const rows = [BEFORE, AS_OF, DAY_6, DAY_7].flatMap((date) => day(date));

  it('answers only the rows from asOf to asOf + 6', async () => {
    const source = forecastWindowSource(rowsSource(rows), AS_OF);
    const answered = await source.hourly([BEFORE, AS_OF, DAY_6, DAY_7], live());
    expect(answered).toHaveLength(48);
    expect(new Set(answered.map((r) => r.date))).toEqual(new Set([AS_OF, DAY_6]));
  });

  it('answers nothing for a date outside the window', async () => {
    const source = forecastWindowSource(rowsSource(rows), AS_OF);
    expect(await source.hourly([DAY_7], live())).toEqual([]);
    expect(await source.hourly([BEFORE], live())).toEqual([]);
  });

  it('keeps every holiday: they are not forecast, and never change opening hours', () => {
    const source = forecastWindowSource(rowsSource(rows), AS_OF);
    expect(source.holidays([AS_OF, DAY_7])).toEqual([{ date: DAY_7, name: 'A holiday' }]);
  });

  it('passes the run’s deadline signal to the source it wraps', async () => {
    const seen: AbortSignal[] = [];
    const inner = rowsSource(rows);
    const source = forecastWindowSource(
      {
        hourly: (dates, signal) => {
          seen.push(signal);
          return inner.hourly(dates);
        },
        holidays: inner.holidays,
      },
      AS_OF,
    );
    const signal = live();
    await source.hourly([AS_OF], signal);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(signal);
  });

  describe('rule 5 through the window', () => {
    const rainy = forecastWindowSource(
      rowsSource([...day(DAY_6, { 14: 61 }), ...day(DAY_7, { 14: 61 })]),
      AS_OF,
    );
    /** Rule 5 alone on an outdoor stop at p016, 14:00–15:00, on this date. */
    async function rain(date: string) {
      const weather = await rainy.hourly(weatherDates({ dates: [date], dayEnd: '22:00' }), live());
      return validate(
        {
          stops: [
            {
              placeId: 'p016',
              date,
              start: parseClock('14:00'),
              end: parseClock('15:00'),
              items: { m1: ['p016-m1'] },
            },
          ],
        },
        {
          labels: ['m1'],
          capsVnd: [null],
          groupTotalVnd: 10_000_000,
          catalog: fixtureCatalog(),
          weather,
          // A start on the map: its leg is not checked (D8), so only the rain rule is in play.
          start: { lat: 10.7769, lon: 106.7009 },
          dayStart: '08:00',
        },
      );
    }

    it('refuses 61% at 14:00 on asOf + 6', async () => {
      expect(await rain(DAY_6)).toEqual([
        { rule: 'rain', stopIndex: 0, detail: `p016 is outdoor; ${DAY_6} 14:00 has 61% rain` },
      ]);
    });

    it('refuses nothing for 61% at 14:00 on asOf + 7', async () => {
      expect(await rain(DAY_7)).toEqual([]);
    });
  });

  it('cuts the data folder’s weather.json to the dev set’s window, Dec 14–20', async () => {
    const source = forecastWindowSource(fileWeatherSource(join(REPO, 'data/weather.json')), AS_OF);
    const answered = await source.hourly(['2026-12-14', '2026-12-20', '2026-12-21'], live());
    expect(answered).toHaveLength(48);
    expect(answered.some((r) => r.date === '2026-12-21')).toBe(false);
  });
});

describe('missingForecastHours (loadRequests: hours floor(from/60) to ceil(to/60) − 1)', () => {
  const full = [AS_OF, '2026-12-15', DAY_6, DAY_7].flatMap((date) => day(date));

  it('names nothing when every hour asked inside the window has a row', () => {
    expect(missingForecastHours(full, request([AS_OF, DAY_6], '08:00', '18:00'))).toEqual([]);
  });

  it('names a missing hour inside the window, by date and hour', () => {
    const rows = without(full, AS_OF, [12]);
    expect(missingForecastHours(rows, request([AS_OF], '08:00', '18:00'))).toEqual([
      { date: AS_OF, hour: 12 },
    ]);
  });

  it('names a missing hour on asOf + 6, the last day of the window', () => {
    const rows = without(full, DAY_6, [12]);
    expect(missingForecastHours(rows, request([DAY_6], '08:00', '18:00'))).toEqual([
      { date: DAY_6, hour: 12 },
    ]);
  });

  it('names nothing for a missing hour on asOf + 7, outside the window', () => {
    const rows = without(full, DAY_7, [12]);
    expect(missingForecastHours(rows, request([DAY_7], '08:00', '18:00'))).toEqual([]);
  });

  it('names nothing for a date outside the window that has no row at all', () => {
    expect(missingForecastHours(full, request(['2026-12-24'], '08:00', '18:00'))).toEqual([]);
  });

  it('checks every date asked, not only the first', () => {
    const rows = without(full, '2026-12-15', [9]);
    expect(missingForecastHours(rows, request([AS_OF, '2026-12-15'], '08:00', '18:00'))).toEqual([
      { date: '2026-12-15', hour: 9 },
    ]);
  });

  it('names every hour asked of a date inside the window that has no row at all', () => {
    const rows = full.filter((row) => row.date !== '2026-12-15');
    expect(missingForecastHours(rows, request(['2026-12-15'], '08:00', '11:00'))).toEqual([
      { date: '2026-12-15', hour: 8 },
      { date: '2026-12-15', hour: 9 },
      { date: '2026-12-15', hour: 10 },
    ]);
  });

  it('names every missing hour, in the request’s date order, then by hour', () => {
    const rows = without(without(full, AS_OF, [15, 9]), '2026-12-15', [10]);
    expect(missingForecastHours(rows, request(['2026-12-15', AS_OF], '08:00', '18:00'))).toEqual([
      { date: '2026-12-15', hour: 10 },
      { date: AS_OF, hour: 9 },
      { date: AS_OF, hour: 15 },
    ]);
  });

  describe('the hours asked', () => {
    const missing = (hours: number[], from: string, to: string) =>
      missingForecastHours(without(full, AS_OF, hours), request([AS_OF], from, to));

    it('includes the hour holding `from`: 09:30 asks for hour 9', () => {
      expect(missing([9], '09:30', '17:00')).toEqual([{ date: AS_OF, hour: 9 }]);
    });

    it('starts at `from`’s hour: 09:00 does not ask for hour 8', () => {
      expect(missing([8], '09:00', '17:00')).toEqual([]);
    });

    it('includes the hour holding a minute before `to`: 17:01 and 17:30 ask for hour 17', () => {
      expect(missing([17], '09:00', '17:01')).toEqual([{ date: AS_OF, hour: 17 }]);
      expect(missing([17], '09:00', '17:30')).toEqual([{ date: AS_OF, hour: 17 }]);
    });

    it('ends before `to`’s hour: 17:00 does not ask for hour 17', () => {
      expect(missing([17], '09:00', '17:00')).toEqual([]);
    });

    it('asks for hour 23 when `to` is 23:30 or 24:00', () => {
      expect(missing([23], '17:00', '23:30')).toEqual([{ date: AS_OF, hour: 23 }]);
      expect(missing([23], '17:00', '24:00')).toEqual([{ date: AS_OF, hour: 23 }]);
    });

    it('asks for hour 0 when `from` is 00:00', () => {
      expect(missing([0], '00:00', '08:00')).toEqual([{ date: AS_OF, hour: 0 }]);
    });
  });

  it('finds no missing hour in the dev set over the data folder’s weather.json', async () => {
    const source = fileWeatherSource(join(REPO, 'data/weather.json'));
    const requests = readFileSync(join(REPO, 'eval/dev-set/requests.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map(
        (line) =>
          JSON.parse(line) as {
            id: string;
            asOf: string;
            dates: string[];
            hours: { from: string; to: string };
          },
      );
    expect(requests.length).toBeGreaterThan(0);
    for (const r of requests) {
      const rows = await source.hourly(r.dates, live());
      expect(
        missingForecastHours(rows, {
          asOf: r.asOf,
          dates: r.dates,
          fromMin: parseClock(r.hours.from),
          toMin: parseClock(r.hours.to),
        }),
        r.id,
      ).toEqual([]);
    }
  });
});
