import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { systemClock, type RunClock } from '../agent/run-clock';
import { CUT, untilAborted } from '../agent/tool';
import { vietnamDate } from '../domain/clock';
import { holidaysOn, type PublicHoliday } from '../domain/holidays';
import type { HourlyWeather } from '../domain/types';
import type { Fetch } from '../model/fireworks';
import { WeatherError, type WeatherSource } from './weather-source';

// Open-Meteo's hourly answer (https://open-meteo.com/en/docs), read by the live weather source of
// the deployment. Only the fields used here are checked; anything else in the answer is ignored.
// The data folder's weather.json is in the eval kit's format instead (file-weather-source.ts).

/**
 * Hourly chance of rain for central Ho Chi Minh City (10.78, 106.7), in Vietnam time, from 00:00
 * today for 7 days (168 hours). No `past_days`, and no key: Open-Meteo's free API needs none.
 */
export const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=10.78&longitude=106.7' +
  '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7';

/**
 * The URL the live source fetches: OPEN_METEO_URL when set, else Open-Meteo's own. Set it to a
 * relay that answers with Open-Meteo's answer to OPEN_METEO_URL unchanged, for a host whose shared
 * address Open-Meteo rate limits (Render's free plan: HTTP 429). Throws, without quoting the value,
 * unless it is an absolute https: URL, so a wrong value stops the API from starting.
 */
export function resolveOpenMeteoUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['OPEN_METEO_URL']?.trim();
  if (!configured) return OPEN_METEO_URL;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('OPEN_METEO_URL is not an absolute URL. See .env.example.');
  }
  if (url.protocol !== 'https:') {
    throw new Error('OPEN_METEO_URL must be an https: URL. See .env.example.');
  }
  return url.href;
}

/** How long one answer is used: the agent's reads, the tools' and Save's in that hour share it. */
const FORECAST_TTL_MS = 60 * 60 * 1000;

/** A fetch is cut after this long. It is shared, so no caller's own signal can cut it. */
const FETCH_TIMEOUT_MS = 10 * 1000;

/** Vietnam's offset from UTC, in seconds. Vietnam has no daylight saving time. */
const VIETNAM_OFFSET_SECONDS = 7 * 3600;

/**
 * Wall-clock time on the hour, as Open-Meteo writes it with `timeformat=iso8601` (the default): no
 * seconds and no offset, since the answer gives the offset once, in `utc_offset_seconds`.
 */
const HOUR_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):00$/;

const wireAnswer = z.object({
  // The docs call `timezone` the "resolved" zone, so the offset is what decides the hours' zone.
  utc_offset_seconds: z.literal(VIETNAM_OFFSET_SECONDS, { error: 'not UTC+7' }),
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

/** A system error code such as ENOTFOUND: capitals, digits and underscores only, never a message. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * What a failed fetch is logged as: the WeatherError's message, which never quotes the answer, and
 * the first error code in its causes (fetch's TypeError wraps the socket's error), if any.
 */
function describeFailure(error: WeatherError): string {
  let cause: unknown = error.cause;
  for (let depth = 0; depth < 5 && cause instanceof Error; depth++) {
    const { code } = cause as { code?: unknown };
    if (typeof code === 'string' && ERROR_CODE.test(code)) return `${error.message} (${code})`;
    cause = cause.cause;
  }
  return error.message;
}

/**
 * The live forecast, for the deployment. One answer serves every read for an hour, across runs,
 * and only on the Vietnam date it came; a fetch on its way is shared, and a failed one is never
 * kept, so the next read fetches again. An old answer is never used once its hour or its day is
 * over, even if a new fetch fails. Each failed fetch is warned once, to the server's log only: the
 * 503 a caller gets does not say why. Tests pass a fake fetch, a FakeClock, a fixed date and their
 * own warn, so no test reaches Open-Meteo.
 */
export class OpenMeteoWeatherSource implements WeatherSource {
  readonly #url: string;
  readonly #fetch: Fetch;
  readonly #clock: RunClock;
  readonly #today: () => string;
  readonly #warn: (message: string) => void;
  #cached: { at: number; day: string; rows: HourlyWeather[] } | undefined;
  #pending: Promise<HourlyWeather[]> | undefined;

  /**
   * `url` is where the forecast is fetched from (resolveOpenMeteoUrl). `clock` times the hour and the fetch's timeout (monotonic); `today` is Vietnam's date now, since
   * an answer starts at 00:00 of the day it came and lacks today + 6 once that day is over.
   * `warn` logs why a fetch failed.
   */
  constructor(options: {
    url: string;
    fetch: Fetch;
    clock: RunClock;
    today: () => string;
    warn: (message: string) => void;
  }) {
    this.#url = options.url;
    this.#fetch = options.fetch;
    this.#clock = options.clock;
    this.#today = options.today;
    this.#warn = options.warn;
  }

  /** `signal` ends only this caller's wait: the shared fetch goes on, and its answer is kept. */
  async hourly(dates: readonly string[], signal: AbortSignal): Promise<HourlyWeather[]> {
    signal.throwIfAborted();
    const rows = await untilAborted(this.forecast(), signal);
    if (rows === CUT) {
      // CUT comes only once the signal is aborted: this throws its abort.
      signal.throwIfAborted();
      return [];
    }
    const wanted = new Set(dates);
    return rows.filter((row) => wanted.has(row.date));
  }

  /** The committed list (D9): Open-Meteo knows no holidays. */
  holidays(dates: readonly string[]): PublicHoliday[] {
    return holidaysOn(dates);
  }

  /** Today's answer of the last hour, the fetch on its way, or a new fetch. */
  private forecast(): Promise<HourlyWeather[]> {
    const cached = this.#cached;
    if (cached && this.#clock.now() - cached.at < FORECAST_TTL_MS && cached.day === this.#today()) {
      return Promise.resolve(cached.rows);
    }
    if (!this.#pending) {
      const controller = new AbortController();
      const cancelTimer = this.#clock.setTimer(() => controller.abort(), FETCH_TIMEOUT_MS);
      // The timeout settles the fetch even if fetch or its body ignores the signal; a late
      // failure of the fetch is handled by untilAborted.
      this.#pending = untilAborted(this.fetchForecast(controller.signal), controller.signal)
        .then((rows) => {
          if (rows === CUT) {
            throw new WeatherError(
              `The weather service did not answer within ${FETCH_TIMEOUT_MS / 1000} s`,
              true,
            );
          }
          this.#cached = { at: this.#clock.now(), day: this.#today(), rows };
          return rows;
        })
        .catch((error: unknown) => {
          // Once per fetch, however many reads share it.
          if (error instanceof WeatherError) this.#warn(describeFailure(error));
          throw error;
        })
        .finally(() => {
          cancelTimer();
          this.#pending = undefined;
        });
    }
    return this.#pending;
  }

  /** Every row of the 7-day answer. `signal` is the fetch's own timeout (forecast() reports it). */
  private async fetchForecast(signal: AbortSignal): Promise<HourlyWeather[]> {
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(this.#url, { signal });
      // Reading the body is part of the call: the timeout can cut it too.
      text = await response.text();
    } catch (error) {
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

/**
 * The source the app uses: the URL from the environment, the global fetch, looked up on each call,
 * the system clock, Vietnam's date from the wall clock, and Nest's logger.
 */
export function openMeteoWeatherSource(): OpenMeteoWeatherSource {
  const logger = new Logger(OpenMeteoWeatherSource.name);
  return new OpenMeteoWeatherSource({
    url: resolveOpenMeteoUrl(),
    fetch: (url, init) => fetch(url, init),
    clock: systemClock,
    today: () => vietnamDate(Date.now()),
    warn: (message) => logger.warn(message),
  });
}
