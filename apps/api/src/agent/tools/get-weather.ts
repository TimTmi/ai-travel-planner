import { z } from 'zod';
import { holidaysOn } from '../../domain/holidays';
import { RAIN_LIMIT_PCT, weatherDates } from '../../domain/validate';
import type { WeatherSource } from '../../weather/weather-source';
import { defineTool } from '../tool';
import { readWeather } from './read-weather';

// get_weather: the chance of rain the validator's rain rule will read, for the run's own dates (and
// the next date's early hours when the day ends past 24:00): no arguments, so the model cannot ask
// for dates it made up. One row of 24 numbers per date keeps 7 days short. It also names the public
// holidays among those dates (D9), which the agent may mention but which change no hours.

export function getWeatherTool(weather: WeatherSource) {
  return defineTool({
    name: 'get_weather',
    description:
      'The chance of rain in percent for each hour (index 0 to 23) of each date of this run, ' +
      'and of the next date when the day ends past 24:00. null means no forecast for that hour. ' +
      `An outdoor stop is refused when any hour it covers is above ${RAIN_LIMIT_PCT}%. ` +
      'holidays lists the public holidays among these dates. A public holiday does not change ' +
      'opening hours: the hours search_places gives are the ones checked. ' +
      'Takes no arguments.',
    args: z.strictObject({}),
    run: async (_args, { request }, signal) => {
      const dates = weatherDates(request);
      const rows = await readWeather(weather, dates, signal);
      const days = dates.map((date) => ({
        date,
        rainChancePct: Array.from({ length: 24 }, (): number | null => null),
      }));
      for (const row of rows) {
        const day = days.find((d) => d.date === row.date);
        if (!day || row.hour < 0 || row.hour > 23) continue;
        // Two rows for one hour keep the higher, as the rain rule does.
        day.rainChancePct[row.hour] = Math.max(day.rainChancePct[row.hour] ?? 0, row.rainChancePct);
      }
      return { days, outdoorLimitPct: RAIN_LIMIT_PCT, holidays: holidaysOn(dates) };
    },
  });
}
