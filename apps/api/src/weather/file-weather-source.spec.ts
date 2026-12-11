import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from '../domain/clock';
import { validate, weatherDates } from '../domain/validate';
import { fileWeatherSource } from './file-weather-source';

// The file source: tests and the agent command (CLI) read weather from the data folder's
// weather.json in the eval kit's format (eval/README.md), never from the live forecast.
const FIXTURE_WEATHER = join(FIXTURE_DATA_DIR, 'weather.json');
const NEW_YEAR_EVE = '2026-12-31';
/** A public holiday with 80% rain at hours 14–16 (14:00–17:00) in the fixture's weather. */
const NEW_YEAR = '2027-01-01';
const live = () => new AbortController().signal;

/** A file in a fresh folder outside the repository. */
function tempFile(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'weather-')), 'weather.json');
  writeFileSync(path, content);
  return path;
}

describe('fileWeatherSource', () => {
  it('answers the fixture’s 24 hours of New Year, 80% at hours 14–16', async () => {
    const rows = await fileWeatherSource(FIXTURE_WEATHER).hourly([NEW_YEAR], live());
    expect(rows).toHaveLength(24);
    expect(rows.every((r) => r.date === NEW_YEAR)).toBe(true);
    expect(rows.filter((r) => r.rainChancePct > 60).map((r) => r.hour)).toEqual([14, 15, 16]);
    expect(rows.find((r) => r.hour === 13)).toEqual({
      date: NEW_YEAR,
      hour: 13,
      rainChancePct: 40,
    });
  });

  it('has no hour above 60% on the fixture’s other two dates', async () => {
    const rows = await fileWeatherSource(FIXTURE_WEATHER).hourly(
      [NEW_YEAR_EVE, '2027-01-02'],
      live(),
    );
    expect(rows).toHaveLength(48);
    expect(rows.filter((r) => r.rainChancePct > 60)).toEqual([]);
  });

  it('answers only the dates asked, and nothing for a date the file does not have', async () => {
    const source = fileWeatherSource(FIXTURE_WEATHER);
    const rows = await source.hourly([NEW_YEAR_EVE, '2027-01-02'], live());
    expect(rows).toHaveLength(48);
    expect(new Set(rows.map((r) => r.date))).toEqual(new Set([NEW_YEAR_EVE, '2027-01-02']));
    expect(await source.hourly(['2027-01-08'], live())).toEqual([]);
  });

  it('lets rule 5 refuse an outdoor stop in the fixture’s rainy New Year afternoon', async () => {
    const request = { dates: [NEW_YEAR], dayEnd: '22:00' };
    const weather = await fileWeatherSource(FIXTURE_WEATHER).hourly(weatherDates(request), live());
    const ctx = {
      labels: ['m1'] as const,
      capsVnd: [null],
      groupTotalVnd: 10_000_000,
      catalog: fixtureCatalog(),
      weather,
      // A start on the map: its leg is not checked (D8), so only the rain rule is in play.
      start: { lat: 10.7769, lon: 106.7009 },
      dayStart: '08:00',
    };
    const p016 = (start: string, end: string) => ({
      stops: [
        {
          placeId: 'p016',
          date: NEW_YEAR,
          start: parseClock(start),
          end: parseClock(end),
          items: { m1: ['p016-m1'] },
        },
      ],
    });
    expect(validate(p016('14:00', '16:00'), ctx)).toEqual([
      { rule: 'rain', stopIndex: 0, detail: 'p016 is outdoor; 2027-01-01 14:00 has 80% rain' },
    ]);
    expect(validate(p016('12:00', '14:00'), ctx)).toEqual([]);
  });

  describe('refuses a file it cannot use when it is built, naming the file', () => {
    it('a missing file', () => {
      const path = join(mkdtempSync(join(tmpdir(), 'weather-')), 'none.json');
      expect(() => fileWeatherSource(path)).toThrow(path);
    });

    it('a file that is not JSON', () => {
      const path = tempFile('{ "hourly": ');
      expect(() => fileWeatherSource(path)).toThrow(path);
    });

    it('a file in Open-Meteo’s hourly shape, naming the field', () => {
      const path = tempFile(
        JSON.stringify({
          utc_offset_seconds: 25200,
          hourly: { time: ['2027-01-01T14:00'], precipitation_probability: [80] },
        }),
      );
      expect(() => fileWeatherSource(path)).toThrow(path);
      expect(() => fileWeatherSource(path)).toThrow('"days"');
    });

    const day =
      (rain: unknown, holiday: unknown = null) =>
      () =>
        tempFile(JSON.stringify({ days: { [NEW_YEAR]: { holiday, rain } } }));
    const cases: [string, () => string, string][] = [
      ['23 hours', day(Array<number>(23).fill(10)), `days.${NEW_YEAR}.rain`],
      [
        '25 hours, which the eval refuses',
        day(Array<number>(25).fill(10)),
        `days.${NEW_YEAR}.rain`,
      ],
      ['a chance above 100', day([...Array<number>(23).fill(10), 101]), `days.${NEW_YEAR}.rain.23`],
      ['a negative chance', day([-5, ...Array<number>(23).fill(10)]), `days.${NEW_YEAR}.rain.0`],
      ['a chance as text', day(['80', ...Array<number>(23).fill(10)]), `days.${NEW_YEAR}.rain.0`],
      [
        'a date that does not exist',
        () => tempFile(JSON.stringify({ days: { '2027-02-30': { holiday: null, rain: [] } } })),
        'days.2027-02-30',
      ],
    ];
    for (const [name, file, where] of cases) {
      it(name, () => {
        const path = file();
        expect(() => fileWeatherSource(path)).toThrow(path);
        expect(() => fileWeatherSource(path)).toThrow(`"${where}"`);
      });
    }
  });

  it('names the file’s own holidays among the dates asked, not the committed list', () => {
    const source = fileWeatherSource(FIXTURE_WEATHER);
    expect(source.holidays([NEW_YEAR_EVE, NEW_YEAR, '2027-01-02'])).toEqual([
      { date: NEW_YEAR, name: 'Tết Dương lịch (New Year’s Day)' },
    ]);
    expect(source.holidays([NEW_YEAR_EVE])).toEqual([]);

    const rain = Array<number>(24).fill(0);
    const path = tempFile(
      JSON.stringify({
        days: {
          [NEW_YEAR]: { holiday: null, rain },
          '2026-12-24': { holiday: 'A holiday only this file has', rain },
        },
      }),
    );
    expect(fileWeatherSource(path).holidays([NEW_YEAR, '2026-12-24'])).toEqual([
      { date: '2026-12-24', name: 'A holiday only this file has' },
    ]);
  });

  it('names every holiday among the dates asked, in date order whatever the file’s order', () => {
    const rain = Array<number>(24).fill(0);
    const path = tempFile(
      JSON.stringify({
        days: {
          '2027-01-03': { holiday: 'The later holiday', rain },
          '2027-01-02': { holiday: null, rain },
          [NEW_YEAR]: { holiday: 'The earlier holiday', rain },
        },
      }),
    );
    const source = fileWeatherSource(path);
    expect(source.holidays(['2027-01-03', '2027-01-02', NEW_YEAR])).toEqual([
      { date: NEW_YEAR, name: 'The earlier holiday' },
      { date: '2027-01-03', name: 'The later holiday' },
    ]);
    expect(source.holidays(['2027-01-03'])).toEqual([
      { date: '2027-01-03', name: 'The later holiday' },
    ]);
  });

  describe('reads a file the eval accepts, as eval.mjs reads it', () => {
    const rain = Array.from({ length: 24 }, (_, hour) => hour);
    for (const [name, day] of [
      ['no holiday key', { rain }],
      ['an empty holiday', { holiday: '', rain }],
      ['a holiday of spaces', { holiday: '  ', rain }],
      ['a holiday that is a number', { holiday: 1, rain }],
      ['a holiday that is an object', { holiday: { name: 'x' }, rain }],
    ] as const) {
      it(`${name}: the rain is read, and the day has no holiday`, async () => {
        const source = fileWeatherSource(tempFile(JSON.stringify({ days: { [NEW_YEAR]: day } })));
        expect(await source.hourly([NEW_YEAR], live())).toHaveLength(24);
        expect(source.holidays([NEW_YEAR])).toEqual([]);
      });
    }

    it('a leading BOM, as a Windows editor saves the file', async () => {
      const day = { holiday: 'A holiday', rain };
      const source = fileWeatherSource(
        tempFile(`\uFEFF${JSON.stringify({ days: { [NEW_YEAR]: day } })}`),
      );
      expect(await source.hourly([NEW_YEAR], live())).toHaveLength(24);
      expect(source.holidays([NEW_YEAR])).toEqual([{ date: NEW_YEAR, name: 'A holiday' }]);
    });
  });

  it('leaves out an hour with no forecast (null): unknown, never 0%', async () => {
    const rain = Array.from({ length: 24 }, (_, hour) => (hour === 14 ? null : 70));
    const path = tempFile(JSON.stringify({ days: { [NEW_YEAR]: { holiday: null, rain } } }));
    const rows = await fileWeatherSource(path).hourly([NEW_YEAR], live());
    expect(rows).toHaveLength(23);
    expect(rows.find((r) => r.hour === 14)).toBeUndefined();
  });

  it('reads the data folder’s weather.json, as published with the dev set', async () => {
    const path = join(__dirname, '../../../../data/weather.json');
    const rows = await fileWeatherSource(path).hourly(['2026-12-14', '2026-12-22'], live());
    expect(rows).toHaveLength(48);
    expect(rows.find((r) => r.date === '2026-12-14' && r.hour === 16)?.rainChancePct).toBe(59);
  });
});
