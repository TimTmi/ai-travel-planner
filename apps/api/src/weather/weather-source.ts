import type { PublicHoliday } from '../domain/holidays';
import type { HourlyWeather } from '../domain/types';

// Where the chance of rain and the public holidays come from (A7, T1.6): Open-Meteo and the
// committed holiday list (D9) for the deployment, the data folder's weather.json for tests and the
// agent command. The agent reads the rain to validate stage 2's drafts (rule 5), and Save needs it
// too. Only hours with a row are checked, so the rows given are the forecast window: Open-Meteo
// gives 7 days; the data folder's file may hold more, and the agent command (T2.1, not built yet)
// is to keep only the window of each request's `asOf` through `forecastWindowSource` (T1.10).

export interface WeatherSource {
  /** Every hourly row the source has for these dates. `signal` is the agent's run deadline. */
  hourly(dates: readonly string[], signal: AbortSignal): Promise<HourlyWeather[]>;
  /** The public holidays among these dates, in date order. They never change opening hours. */
  holidays(dates: readonly string[]): PublicHoliday[];
}

export const WEATHER_SOURCE = Symbol('WeatherSource');

/**
 * The weather service did not answer usably. `retryable` says whether trying later may work: no
 * answer, an answer we could not read, or an HTTP 408, 429 or 5xx. Any other status means our own
 * request is wrong. The message never quotes the service's answer.
 */
export class WeatherError extends Error {
  override readonly name = 'WeatherError';

  constructor(
    message: string,
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
