import { z } from 'zod';
import type { HourlyWeather } from '../domain/types';
import type { Fetch } from '../model/fireworks';
import { WeatherError, type WeatherSource } from './weather-source';

// Open-Meteo's hourly answer (https://open-meteo.com/en/docs), read by both weather sources: the
// live one reads the service's reply, the file one a file in the same shape. Only the fields used
// here are checked; anything else in the answer is ignored.

/**
 * Hourly chance of rain for Ho Chi Minh City (the fixture's point), in Vietnam time, from 00:00
 * today for 7 days (168 hours). No `past_days`, and no key: Open-Meteo's free API needs none.
 */
export const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=10.78&longitude=106.7' +
  '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7';

/** Vietnam's offset from UTC, in seconds. Vietnam has no daylight saving time. */
const VIETNAM_OFFSET_SECONDS = 7 * 3600;

/**
 * Wall-clock time on the hour, as Open-Meteo writes it with `timeformat=iso8601` (the default): no
 * seconds and no offset, since the answer gives the offset once, in `utc_offset_seconds`.
 */
const HOUR_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):00$/;

const wireAnswer = z
  .object({
    utc_offset_seconds: z.number().optional(),
    timezone: z.string().optional(),
    hourly: z
      .object({
        time: z.array(z.string().regex(HOUR_TIME)),
        // null is an hour with no forecast: unknown, never 0%.
        precipitation_probability: z.array(z.number().min(0).max(100).nullable()),
      })
      .refine((h) => h.time.length === h.precipitation_probability.length, {
        path: ['precipitation_probability'],
        message: 'must have one value per time',
      }),
  })
  .superRefine((answer, ctx) => {
    // Provisional until the kit's weather format is known (T1.6). The docs call `timezone` the
    // "resolved" zone, so the offset decides when the answer has one; a file without it (our
    // fixture) must name Vietnam's zone.
    if (answer.utc_offset_seconds !== undefined) {
      if (answer.utc_offset_seconds !== VIETNAM_OFFSET_SECONDS) {
        ctx.addIssue({ code: 'custom', path: ['utc_offset_seconds'], message: 'not UTC+7' });
      }
    } else if (answer.timezone !== 'Asia/Ho_Chi_Minh') {
      ctx.addIssue({ code: 'custom', path: ['timezone'], message: 'not Asia/Ho_Chi_Minh' });
    }
  });

/**
 * The rows of an Open-Meteo hourly answer, in its order, one per hour with a forecast. Times are
 * split as text, never read as a Date, so the server's own zone cannot shift an hour. Throws, naming
 * only where the answer is wrong: an error never quotes the answer.
 */
export function parseOpenMeteoHourly(json: unknown): HourlyWeather[] {
  const parsed = wireAnswer.safeParse(json);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join('.') || '(root)';
    throw new Error(`The weather answer has an unexpected shape at "${path}"`);
  }
  const { time, precipitation_probability: pct } = parsed.data.hourly;
  const rows: HourlyWeather[] = [];
  time.forEach((t, i) => {
    const rainChancePct = pct[i];
    if (rainChancePct === null || rainChancePct === undefined) return;
    // HOUR_TIME matched above.
    const [, date, hour] = HOUR_TIME.exec(t)!;
    rows.push({ date: date!, hour: Number(hour), rainChancePct });
  });
  return rows;
}

/** The live forecast, for the deployment. Tests pass a fake fetch, so no test reaches Open-Meteo. */
export class OpenMeteoWeatherSource implements WeatherSource {
  readonly #fetch: Fetch;

  constructor(options: { fetch: Fetch }) {
    this.#fetch = options.fetch;
  }

  async hourly(dates: readonly string[], signal: AbortSignal): Promise<HourlyWeather[]> {
    const wanted = new Set(dates);
    return (await this.forecast(signal)).filter((row) => wanted.has(row.date));
  }

  /** Every row of the 7-day answer. A cut by `signal` fails with its abort, as it is. */
  private async forecast(signal: AbortSignal): Promise<HourlyWeather[]> {
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(OPEN_METEO_URL, { signal });
      // Reading the body is part of the call: the signal can cut it too.
      text = await response.text();
    } catch (error) {
      signal.throwIfAborted();
      throw new WeatherError('The weather service did not answer', true, { cause: error });
    }
    if (!response.ok) {
      const { status } = response;
      throw new WeatherError(
        `The weather service answered HTTP ${status}`,
        status === 408 || status === 429 || status >= 500,
      );
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // Not the SyntaxError's message: it can quote the text.
      throw new WeatherError('The weather service answered with something that is not JSON', true);
    }
    try {
      return parseOpenMeteoHourly(json);
    } catch (error) {
      // The parser's message names the field only.
      throw new WeatherError((error as Error).message, true);
    }
  }
}
