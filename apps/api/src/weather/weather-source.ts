import type { HourlyWeather } from '../domain/types';

// Where the chance of rain comes from (A7): Open-Meteo for the deployment, a file for tests and
// the agent command. The agent reads it to validate stage 2's drafts (rule 5), and Save needs it
// too. Only hours with a row are checked, so the source's range is the forecast window.

export interface WeatherSource {
  /** Every hourly row the source has for these dates. `signal` is the agent's run deadline. */
  hourly(dates: readonly string[], signal: AbortSignal): Promise<HourlyWeather[]>;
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
