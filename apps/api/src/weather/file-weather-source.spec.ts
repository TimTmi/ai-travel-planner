import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from '../domain/clock';
import { validate, weatherDates } from '../domain/validate';
import { fileWeatherSource } from './file-weather-source';

// The file source: tests and the agent command (CLI) read weather from a file in Open-Meteo's
// hourly shape, never from the live forecast. Where the CLI's file lives is T1.6's choice.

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

    it('a file in another shape, naming the field', () => {
      const path = tempFile(
        JSON.stringify({
          utc_offset_seconds: 25200,
          hourly: { time: ['2027-01-01T14:30'], precipitation_probability: [80] },
        }),
      );
      expect(() => fileWeatherSource(path)).toThrow(path);
      expect(() => fileWeatherSource(path)).toThrow('hourly.time.0');
    });
  });
});
