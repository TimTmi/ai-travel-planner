import type { PlaceCatalog } from '../../catalog/place-catalog';
import type { WeatherSource } from '../../weather/weather-source';
import type { AgentTool } from '../tool';
import { computeCostTool } from './compute-cost';
import { getMenuTool } from './get-menu';
import { getProfileTool } from './get-profile';
import { getTravelTimeTool } from './get-travel-time';
import { getWeatherTool } from './get-weather';
import { searchPlacesTool } from './search-places';
import { validatePlanTool } from './validate-plan';

/** The seven tools' names, in agentTools' order: the metrics start a series for each (A1b). */
export const AGENT_TOOL_NAMES = [
  'get_profile',
  'search_places',
  'get_menu',
  'get_travel_time',
  'get_weather',
  'compute_cost',
  'validate_plan',
] as const;

/**
 * The agent's seven tools (A6), the only way the model reaches data: built once, over the one
 * catalog and weather source the API also reads. The eval reads these names.
 */
export function agentTools(deps: { catalog: PlaceCatalog; weather: WeatherSource }): AgentTool[] {
  const { catalog, weather } = deps;
  return [
    getProfileTool,
    searchPlacesTool(catalog),
    getMenuTool(catalog),
    getTravelTimeTool(catalog),
    getWeatherTool(weather),
    computeCostTool(catalog),
    validatePlanTool(catalog, weather),
  ];
}
