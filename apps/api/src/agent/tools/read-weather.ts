import type { HourlyWeather } from '../../domain/types';
import { WeatherError, type WeatherSource } from '../../weather/weather-source';
import { ToolError } from '../tool';

/** What the model is told when the weather service fails during a tool call. */
export const WEATHER_UNAVAILABLE = 'weather unavailable: the forecast could not be read';

/**
 * The tools' weather read. A WeatherError is a ToolError, so the call is logged as failed and the
 * model is told; the stage's own read (build) is what fails a run. Any other error propagates.
 */
export async function readWeather(
  source: WeatherSource,
  dates: readonly string[],
  signal: AbortSignal,
): Promise<HourlyWeather[]> {
  try {
    return await source.hourly(dates, signal);
  } catch (error) {
    if (error instanceof WeatherError) throw new ToolError(WEATHER_UNAVAILABLE, { cause: error });
    throw error;
  }
}
