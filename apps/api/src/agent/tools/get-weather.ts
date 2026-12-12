import { z } from 'zod';
import { RAIN_LIMIT_PCT, weatherDates } from '../../domain/validate';
import type { WeatherSource } from '../../weather/weather-source';
import { ToolError, defineTool } from '../tool';
import { readWeather } from './read-weather';

// get_weather: the chance of rain the validator's rain rule will read, for one date (the eval's
// `date`, and `hour` for one hour): a date of the run, or the next date's early hours when the day
// ends past 24:00 (weatherDates), so the model cannot ask for a date it made up. It reads only the
// source it was built with: the agent command builds the tools per request over the request's
// forecast window (T2.1), and this tool must not read around it. It also names the date's public
// holiday, as the weather source has it (D9, T1.6), which the agent may mention but which changes
// no hours.

export function getWeatherTool(weather: WeatherSource) {
  return defineTool({
    name: 'get_weather',
    description:
      'The chance of rain in percent for each hour (index 0 to 23) of one date of this run, or ' +
      'for one hour when `hour` is given; the next date’s hours too when the day ends past 24:00. ' +
      'null means no forecast for that hour. ' +
      `An outdoor stop is refused when any hour it covers is above ${RAIN_LIMIT_PCT}%. ` +
      '`holiday` names the date’s public holiday, if any. A public holiday does not change ' +
      'opening hours: the hours search_places gives are the ones checked.',
    args: z.strictObject({
      date: z.iso.date(),
      hour: z.int().min(0).max(23).optional(),
    }),
    run: async ({ date, hour }, { request }, signal) => {
      const dates = weatherDates(request);
      if (!dates.includes(date)) {
        throw new ToolError(`${date} is not a date of this run: ${dates.join(', ')}`);
      }
      const rows = await readWeather(weather, [date], signal);
      const rainChancePct = Array.from({ length: 24 }, (): number | null => null);
      for (const row of rows) {
        if (row.date !== date || row.hour < 0 || row.hour > 23) continue;
        // Two rows for one hour keep the higher, as the rain rule does.
        rainChancePct[row.hour] = Math.max(rainChancePct[row.hour] ?? 0, row.rainChancePct);
      }
      const holiday = weather.holidays([date]).find((h) => h.date === date)?.name ?? null;
      return hour === undefined
        ? { date, rainChancePct, outdoorLimitPct: RAIN_LIMIT_PCT, holiday }
        : {
            date,
            hour,
            rainChancePct: rainChancePct[hour],
            outdoorLimitPct: RAIN_LIMIT_PCT,
            holiday,
          };
    },
  });
}
