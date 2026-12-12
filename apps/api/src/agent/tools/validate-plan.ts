import type { PlaceCatalog } from '../../catalog/place-catalog';
import { fromPlanStops, planStopsSchema } from '../../domain/plan-stops.schema';
import { draftViolations, weatherDates } from '../../domain/validate';
import type { WeatherSource } from '../../weather/weather-source';
import { ToolError, defineTool } from '../tool';
import { readWeather } from './read-weather';

// validate_plan: every check the loop runs on an answer (draftViolations: A3's rules, the pins and
// removals, the request), on the stops the model is drafting, in the eval's plan format (T1.11),
// with the weather the loop reads. So the model hears exactly what code will check. Code checks
// every answer itself, whatever this tool told it. An unknown place or item is a violation here,
// not a refusal; a member not in the run is a refusal, as the answer's schema check refuses it.
// Without a forecast the call is refused (readWeather), never answered as a check without rain.

export function validatePlanTool(catalog: PlaceCatalog, weather: WeatherSource) {
  return defineTool({
    name: 'validate_plan',
    description:
      'Checks the stops against every rule your answer must pass: places and items exist, ' +
      'opening hours, travel time from the start and between stops, each member’s cap and the ' +
      'group total, rain at outdoor stops, an item for every member at every stop (a ticket at a ' +
      'ticketed place), the pinned and removed places, and the dates and hours of the request. ' +
      'Takes the stops as you would answer them; ok is true when there is no violation.',
    args: planStopsSchema,
    run: async (json, ctx, signal) => {
      const parsed = fromPlanStops(json, ctx.request);
      if (!parsed.ok) throw new ToolError(`invalid arguments: ${parsed.issues.join('; ')}`);
      const rows = await readWeather(weather, weatherDates(ctx.request), signal);
      const violations = draftViolations(parsed.schedule, ctx, catalog, rows);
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
