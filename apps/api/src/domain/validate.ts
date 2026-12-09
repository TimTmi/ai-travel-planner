/* eslint-disable @typescript-eslint/no-unused-vars -- a stub for the red commit; the code replaces it */
import type { PlaceCatalog } from '../catalog/place-catalog';
import type { HourlyWeather, MemberLabel, Schedule, Violation } from './types';

// The backend validator (A3): plain code, no model. The agent's validate_plan tool, PUT and Save
// all call validate(). Its input has already passed parseSchedule: a parse failure is a 'schema'
// violation upstream. Details carry place ids, item ids and member labels only, never a name.

export interface ValidationContext {
  /** The run's memberMap labels: who may hold items, and who needs a ticket at a ticketed place. */
  labels: readonly MemberLabel[];
  /**
   * The caps of everyone in the group now, members who joined after the run included. `null` is a
   * member with no cap of their own, which does not count when the lowest cap is found.
   */
  capsVnd: readonly (number | null)[];
  groupTotalVnd: number;
  catalog: Pick<PlaceCatalog, 'get' | 'item' | 'menu' | 'travelMinutes'>;
  /**
   * Chance of rain by hour, from the weather source (A7). Only hours with a row are checked, so the
   * source's range is the forecast window: Open-Meteo's 7 days live, the data folder's file in the CLI.
   */
  weather: readonly HourlyWeather[];
}

/** Every violation of the six rules and the label check, in a fixed order. */
export function validate(schedule: Schedule, ctx: ValidationContext): Violation[] {
  throw new Error('not implemented');
}
