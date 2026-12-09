import type { PlaceCatalog } from '../catalog/place-catalog';
import { formatClock } from './clock';
import { stopItem } from './cost';
import { isOpenDuring, weekdayOf } from './opening-hours';
import {
  VIOLATION_RULES,
  type HourlyWeather,
  type MemberLabel,
  type Place,
  type Schedule,
  type Stop,
  type Violation,
} from './types';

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

/** Every violation of the six rules and the label check, in a fixed order (see `byOrder`). */
export function validate(schedule: Schedule, ctx: ValidationContext): Violation[] {
  const labels = new Set<string>(ctx.labels);
  const places = schedule.stops.map((stop) => ctx.catalog.get(stop.placeId));
  const violations: Violation[] = [];

  schedule.stops.forEach((stop, stopIndex) => {
    // The label check: only the run's labels may hold items. Their items are checked by no rule.
    for (const label of Object.keys(stop.items) as MemberLabel[]) {
      if (!labels.has(label)) {
        violations.push({
          rule: 'schema',
          stopIndex,
          member: label,
          detail: `${label} is not a member of this run`,
        });
      }
    }

    // Rule 1. An unknown place is the stop's only violation: no other rule can read it.
    const place = places[stopIndex];
    if (!place) {
      violations.push({ rule: 'unknown-place', stopIndex, detail: `no place ${stop.placeId}` });
      return;
    }
    for (const member of ctx.labels) {
      for (const itemId of stop.items[member] ?? []) {
        if (!stopItem(ctx.catalog, stop, itemId)) {
          violations.push({
            rule: 'unknown-item',
            stopIndex,
            member,
            detail: `${place.id} has no item ${itemId}`,
          });
        }
      }
    }

    // Rule 2.
    if (!isOpenDuring(place, stop.date, stop.start, stop.end)) {
      violations.push({ rule: 'closed', stopIndex, detail: closedDetail(place, stop) });
    }
  });

  return violations.sort(byOrder);
}

/** Rule 2's detail: the hours of the stop's weekday, or the contract's "closed on Mon". */
function closedDetail(place: Place, stop: Stop): string {
  const weekday = weekdayOf(stop.date);
  const day = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  const periods = place.openingHours[weekday];
  if (periods.length === 0) return `${place.id} is closed on ${day}`;
  const hours = periods.map((p) => `${formatClock(p.opens)}–${formatClock(p.closes)}`).join(', ');
  return `${place.id} is open ${hours} on ${day}; the visit is ${formatClock(stop.start)}–${formatClock(stop.end)}`;
}

/** By rule (VIOLATION_RULES order), then stop (none first), then member number; else as found. */
function byOrder(a: Violation, b: Violation): number {
  return (
    VIOLATION_RULES.indexOf(a.rule) - VIOLATION_RULES.indexOf(b.rule) ||
    (a.stopIndex ?? -1) - (b.stopIndex ?? -1) ||
    memberNumber(a.member) - memberNumber(b.member)
  );
}

function memberNumber(member: MemberLabel | undefined): number {
  return member ? Number(member.slice(1)) : 0;
}
