import type { PlaceCatalog } from '../../catalog/place-catalog';
import { fromScheduleJson, scheduleSchema } from '../../domain/schedule.schema';
import { draftViolations, weatherDates } from '../../domain/validate';
import type { WeatherSource } from '../../weather/weather-source';
import { defineTool } from '../tool';
import { readWeather } from './read-weather';

// validate_plan: every check the loop runs on an answer (draftViolations: A3's rules, the pins and
// removals, the request), on a schedule the model is drafting, with the weather the loop reads. So
// the model hears exactly what code will check. Optional for the model: code checks every answer
// itself, whatever this tool told it. An unknown place or item is a violation here, not a refusal.
// Without a forecast the call is refused (readWeather), never answered as a check without rain.

export function validatePlanTool(catalog: PlaceCatalog, weather: WeatherSource) {
  return defineTool({
    name: 'validate_plan',
    description:
      'Checks a schedule against every rule your answer must pass: places and items exist, ' +
      'opening hours, travel time between stops, each member’s cap and the group total, rain at ' +
      'outdoor stops, a ticket for every member at a ticketed place, the pinned and removed ' +
      'places, and the dates and hours of the request. Takes the schedule as you would answer ' +
      'it; ok is true when there is no violation.',
    args: scheduleSchema,
    run: async (schedule, ctx, signal) => {
      const rows = await readWeather(weather, weatherDates(ctx.request), signal);
      const violations = draftViolations(fromScheduleJson(schedule), ctx, catalog, rows);
      return {
        ok: violations.length === 0,
        violations: violations.map((v) => ({
          rule: v.rule,
          stopIndex: v.stopIndex,
          member: v.member,
          detail: v.detail,
        })),
      };
    },
  });
}
