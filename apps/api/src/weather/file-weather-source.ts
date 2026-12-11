import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { PublicHoliday } from '../domain/holidays';
import type { HourlyWeather } from '../domain/types';
import type { WeatherSource } from './weather-source';

/**
 * The eval kit's weather.json (eval/README.md, "weather.json"), the one in the data folder:
 * `{"days": {"2026-12-14": {"holiday": null, "rain": [24 values]}}}`, the chance of rain in percent
 * for each hour from 00:00, Vietnam time. null is an hour with no forecast. Other fields (the kit's
 * `source`, `timezone`, `downloadedOn`) are ignored, as the eval ignores them.
 */
const kitWeather = z.object({
  days: z.record(
    z.iso.date(),
    z.object({
      holiday: z.string().min(1).nullable(),
      rain: z.array(z.number().min(0).max(100).nullable()).length(24),
    }),
  ),
});

/**
 * Weather from the data folder's weather.json, for tests and the agent command (CLI), which must
 * never read the live forecast, nor the committed holiday list. The file is read and checked when the source is built, so a missing
 * or malformed file stops the command at once, naming the file and where it is wrong.
 */
export function fileWeatherSource(path: string): WeatherSource {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read the weather file ${path}`, { cause: error });
  }
  const parsed = kitWeather.safeParse(json);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.') || '(root)';
    throw new Error(`The weather file ${path} is not usable: unexpected shape at "${where}"`);
  }
  // An hour with no forecast (null) has no row: unknown, never 0%.
  const rows: HourlyWeather[] = Object.entries(parsed.data.days).flatMap(([date, day]) =>
    day.rain.flatMap((pct, hour) => (pct === null ? [] : [{ date, hour, rainChancePct: pct }])),
  );
  // The file's own holiday names: the eval kit's data, not the committed list of the deployment.
  const holidays: PublicHoliday[] = Object.entries(parsed.data.days)
    .flatMap(([date, day]) => (day.holiday === null ? [] : [{ date, name: day.holiday }]))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    hourly: (dates) => {
      const wanted = new Set(dates);
      return Promise.resolve(rows.filter((row) => wanted.has(row.date)));
    },
    holidays: (dates) => {
      const wanted = new Set(dates);
      return holidays.filter((holiday) => wanted.has(holiday.date));
    },
  };
}
