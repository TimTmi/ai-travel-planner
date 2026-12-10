import { readFileSync } from 'node:fs';
import type { HourlyWeather } from '../domain/types';
import { parseOpenMeteoHourly } from './open-meteo';
import type { WeatherSource } from './weather-source';

/**
 * Weather from a file in Open-Meteo's hourly shape, for tests and the agent command (CLI), which
 * must never read the live forecast. The file is read and checked when the source is built, so a
 * missing or malformed file stops the command at once, naming the file.
 */
export function fileWeatherSource(path: string): WeatherSource {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read the weather file ${path}`, { cause: error });
  }
  let rows: readonly HourlyWeather[];
  try {
    rows = parseOpenMeteoHourly(json);
  } catch (error) {
    throw new Error(`The weather file ${path} is not usable: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return {
    hourly: (dates) => {
      const wanted = new Set(dates);
      return Promise.resolve(rows.filter((row) => wanted.has(row.date)));
    },
  };
}
