import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { PublicHoliday } from '../domain/holidays';
import type { HourlyWeather } from '../domain/types';
import type { WeatherSource } from './weather-source';

/**
 * The eval kit's weather.json (eval/README.md, "weather.json"), the one in the data folder:
 * `{"days": {"2026-12-14": {"holiday": null, "rain": [24 values]}}}`, the chance of rain in percent
 * for each hour from 00:00, Vietnam time. null is an hour with no forecast. Other fields (the
 * kit's `source`, `timezone`, `downloadedOn`) are ignored, as the eval ignores them. The eval never
 * reads `holiday` either, so a file it accepts is never refused for it: anything but a name is no
 * holiday.
 */
const kitWeather = z.object({
  days: z.record(
    z.iso.date(),
    z.object({
      holiday: z.unknown().optional(),
      rain: z.array(z.number().min(0).max(100).nullable()).length(24),
    }),
  ),
});

/**
 * Weather from the data folder's weather.json, for tests and the agent command (CLI), which must
 * never read the live forecast, nor the committed holiday list. The file is read and checked when
 * the source is built, so a missing or malformed file stops the command at once, naming the file
 * and where it is wrong. It answers every date it has: the agent command (T2.1, not built yet) is
 * to wrap it in `forecastWindowSource`, keeping rule 5 inside the window of a request's `asOf`
 * (T1.10). The smoke run reads it unwrapped: its requests have no `asOf`.
 */
export function fileWeatherSource(path: string): WeatherSource {
  let json: unknown;
  try {
    // A leading BOM, as a Windows editor saves it, is not an error: eval.mjs strips it too.
    json = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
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
    .flatMap(([date, { holiday }]) =>
      typeof holiday === 'string' && holiday.trim() !== '' ? [{ date, name: holiday }] : [],
    )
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
