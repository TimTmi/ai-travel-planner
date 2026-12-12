import { dayNumber } from '../domain/clock';
import type { HourlyWeather } from '../domain/types';
import type { WeatherSource } from './weather-source';

/**
 * The forecast window of a request's `asOf` (T1.10, eval/README.md "The forecast window"): 7 days,
 * `asOf` as day 1, so `asOf` + 6 is the last. Past it nobody has a forecast, and the rain rule does
 * not apply. The validator has no clock (A7), so the agent command (T2.1) is to keep rule 5 inside
 * the window by giving it only the window's rows. The deployment needs neither: Open-Meteo's
 * `forecast_days=7` is this window.
 */
const FORECAST_DAYS = 7;

/** Whether `date` is inside the window of `asOf`: eval.mjs's `inForecast`, 0 <= offset < 7. */
export function inForecastWindow(asOf: string, date: string): boolean {
  const offset = dayNumber(date) - dayNumber(asOf);
  return offset >= 0 && offset < FORECAST_DAYS;
}

/**
 * The agent command's weather for one request: `source`'s rows inside the window of `asOf` only,
 * so rule 5 never refuses rain past it. Holidays pass through: they are not forecast, and never
 * change opening hours. Every reader of the run's weather needs this same source: the agent's
 * stage-2 check reads its `weather`, and `validate_plan` and `get_weather` the one their tools
 * were built with (`agentTools`, built once), so the command builds both per request from it.
 */
export function forecastWindowSource(source: WeatherSource, asOf: string): WeatherSource {
  return {
    hourly: async (dates, signal) =>
      (await source.hourly(dates, signal)).filter((row) => inForecastWindow(asOf, row.date)),
    holidays: (dates) => source.holidays(dates),
  };
}

/**
 * A request's hours, as eval.mjs's loadRequests keeps them once checked: `asOf` and each date are
 * real YYYY-MM-DD dates, the dates are different and none is before `asOf`, and `fromMin` and
 * `toMin` are minutes from 00:00 with 0 <= fromMin < toMin <= 1440. The agent command's parser
 * checks that (T2.1); this does not check it again. Given anything else it can answer nothing
 * without an error: `dayNumber` of a date that is not real is NaN, or the date rolls over.
 */
export interface ForecastRequest {
  asOf: string;
  dates: readonly string[];
  fromMin: number;
  toMin: number;
}

/**
 * Every hour the request asks for inside its window that has no row, in the request's date order,
 * then by hour. eval.mjs's loadRequests refuses such a request as invalid data (exit code 2), so
 * the agent command stops on any, before a model call (T2.1). The hours asked are the eval's:
 * `floor(fromMin / 60)` to `ceil(toMin / 60) - 1`. A date with no row at all misses every hour.
 * `rows` is the source's answer for the dates: a null hour in the data folder's file has no row.
 */
export function missingForecastHours(
  rows: readonly HourlyWeather[],
  request: ForecastRequest,
): { date: string; hour: number }[] {
  const have = new Set(rows.map((row) => `${row.date} ${row.hour}`));
  const first = Math.floor(request.fromMin / 60);
  const end = Math.ceil(request.toMin / 60);
  return request.dates
    .filter((date) => inForecastWindow(request.asOf, date))
    .flatMap((date) =>
      Array.from({ length: end - first }, (_, i) => ({ date, hour: first + i })).filter(
        ({ hour }) => !have.has(`${date} ${hour}`),
      ),
    );
}
