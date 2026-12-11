import type { PlaceCatalog } from '../catalog/place-catalog';
import { formatClock, parseClock } from './clock';
import { computeCost, stopItem } from './cost';
import { isOpenDuring, weekdayOf } from './opening-hours';
import {
  VIOLATION_RULES,
  WEEKDAYS,
  type HourlyWeather,
  type MemberLabel,
  type MenuItem,
  type Place,
  type PlanRequest,
  type Schedule,
  type StartPoint,
  type Stop,
  type Violation,
  type Weekday,
} from './types';

// The backend validator (A3): plain code, no model. The agent's validate_plan tool, PUT and Save
// all call validate(); the agent's drafts also go through checkPins() and checkRequest(), never
// PUT or Save (plan-runs.md §1).
// Its input has already passed parseSchedule: a parse failure is a 'schema' violation upstream.
// Details carry place ids, item ids and member labels only, never a name.

const DAY = 1440;
/** Rule 5: an outdoor stop is refused when the chance of rain for a covered hour is above this. */
export const RAIN_LIMIT_PCT = 60;

export interface ValidationContext {
  /** The run's memberMap labels: who may hold items, and who needs a ticket at a ticketed place. */
  labels: readonly MemberLabel[];
  /**
   * The caps of everyone in the group now, members who joined after the run included. `null` is a
   * member with no cap of their own, which does not count when the lowest cap is found.
   */
  capsVnd: readonly (number | null)[];
  groupTotalVnd: number;
  catalog: Pick<PlaceCatalog, 'get' | 'item' | 'menu' | 'travelMinutes' | 'isCandidate'>;
  /**
   * Chance of rain by hour, from the weather source (A7). Only hours with a row are checked, so the
   * rows given are the forecast window: Open-Meteo's 7 days live; in the CLI, the data folder's
   * file cut to the window of the request's `asOf` (T1.10).
   */
  weather: readonly HourlyWeather[];
  /**
   * Where each date starts, at `dayStart` (D8): the run's request. From a place id, rule 3 checks
   * the leg to the first stop of each date; from a point, the matrix has no time, so it does not.
   */
  start: StartPoint;
  dayStart: string;
}

/** Every violation of the eight rules and the label check, in a fixed order (see `byOrder`). */
export function validate(schedule: Schedule, ctx: ValidationContext): Violation[] {
  const labels = new Set<string>(ctx.labels);
  const places = schedule.stops.map((stop) => ctx.catalog.get(stop.placeId));
  const rain = rainByHour(ctx.weather);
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
    // Rule 8 (the eval's PLACE_NOT_CANDIDATE). The stop's other rules still run, as the eval still
    // checks CLOSED and RAIN there: p901 (no opening period) is closed too, p902 (no menu) no-item.
    if (!ctx.catalog.isCandidate(place)) {
      violations.push({
        rule: 'not-candidate',
        stopIndex,
        detail: `${place.id} is not a candidate: no opening period or no menu item`,
      });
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

    // Rule 5.
    if (place.indoorOutdoor === 'outdoor') {
      const worst = worstRainHour(stop, rain);
      if (worst && worst.pct > RAIN_LIMIT_PCT) {
        violations.push({
          rule: 'rain',
          stopIndex,
          detail: `${place.id} is outdoor; ${worst.date} ${formatClock(worst.hour * 60)} has ${worst.pct}% rain`,
        });
      }
    }

    // Rules 6 and 7, from each member's items that are the place's own (an unknown item counts for
    // neither). Rule 6 applies only at a ticketed place: entryNeeded alone says "any-item" at a free
    // place too, which is rule 7's ask, not rule 6's. A member with no item at a ticketed place
    // breaks both, one violation each.
    const need = entryNeeded(place, ctx.catalog.menu(place.id));
    for (const member of ctx.labels) {
      const items = (stop.items[member] ?? []).flatMap(
        (itemId) => stopItem(ctx.catalog, stop, itemId) ?? [],
      );
      const hasEntry = items.some((item) => need === 'any-item' || item.kind === 'ticket');
      if (place.ticketPriceVnd > 0 && !hasEntry) {
        violations.push({
          rule: 'missing-ticket',
          stopIndex,
          member,
          detail: `${member} has no ticket for ${place.id}`,
        });
      }
      if (items.length === 0) {
        violations.push({
          rule: 'no-item',
          stopIndex,
          member,
          detail: `${member} has no item at ${place.id}`,
        });
      }
    }
  });

  violations.push(...travelViolations(schedule, places, ctx));
  violations.push(...spendingViolations(schedule, ctx));
  return violations.sort(byOrder);
}

/**
 * What each member needs at a stop of this place, rules 6 and 7 together. `ticket`: one ticket
 * item, which meets both (the place has a ticket price and sells ticket items). `any-item`: any one
 * item of the place, a 0 VND free entry included: rule 7 at every place, and rule 6 too at a
 * ticketed place that sells no ticket item, like the workshops p059–p062. A free place is
 * `any-item` even if it sells ticket items, so this alone does not say whether rule 6 applies:
 * rule 6 checks the ticket price itself. get_menu tells the model the same, so the tool and the
 * rules cannot disagree.
 */
export type EntryNeed = 'ticket' | 'any-item';

export function entryNeeded(
  place: Pick<Place, 'ticketPriceVnd'>,
  menu: readonly Pick<MenuItem, 'kind'>[],
): EntryNeed {
  if (place.ticketPriceVnd <= 0) return 'any-item';
  return menu.some((item) => item.kind === 'ticket') ? 'ticket' : 'any-item';
}

/** What an agent draft is checked against: the run's request, the user's pins and removals. */
export interface DraftContext {
  request: PlanRequest;
  pins: readonly string[];
  removals: readonly string[];
}

/**
 * Every check an agent draft goes through, in one place: the loop's check of each answer and the
 * validate_plan tool both call it, so the tool tells the model exactly what code will check.
 */
export function draftViolations(
  schedule: Schedule,
  draft: DraftContext,
  catalog: ValidationContext['catalog'],
  weather: readonly HourlyWeather[],
): Violation[] {
  const { request, pins, removals } = draft;
  return [
    ...validate(schedule, {
      labels: request.members.map((m) => m.label),
      capsVnd: request.members.map((m) => m.capVnd),
      groupTotalVnd: request.groupTotalVnd,
      catalog,
      weather,
      start: request.start,
      dayStart: request.dayStart,
    }),
    ...checkPins(schedule, pins, removals),
    ...checkRequest(schedule, request),
  ];
}

/**
 * The pin/removal check, on agent drafts only (never PUT or Save: the user may remove a pinned
 * place by hand). A violation sends the agent into a repair round.
 */
export function checkPins(
  schedule: Schedule,
  pins: readonly string[],
  removals: readonly string[],
): Violation[] {
  const present = new Set(schedule.stops.map((stop) => stop.placeId));
  const removed = new Set(removals);
  const violations: Violation[] = pins
    .filter((placeId) => !present.has(placeId))
    .map((placeId) => ({
      rule: 'pin-missing',
      detail: `pinned ${placeId} is not in the schedule`,
    }));
  schedule.stops.forEach((stop, stopIndex) => {
    if (removed.has(stop.placeId)) {
      violations.push({
        rule: 'removed-present',
        stopIndex,
        detail: `removed ${stop.placeId} is in the schedule`,
      });
    }
  });
  return violations;
}

/**
 * The request check, on agent drafts only (never PUT or Save: the user may edit by hand). A date
 * of the request with no stop (the eval's EMPTY_DAY), or a stop outside the dates and hours asked
 * for, sends the agent into a repair round: validate() alone accepts both. A draft with no stop at
 * all is one no-stops, whatever the number of dates. A stop past midnight is written on the day it
 * belongs to ("25:00"), so every stop is compared with the same dayStart–dayEnd.
 *
 * A date has a stop when a stop on it starts before 24:00. A stop from 24:00 is the evening's
 * here, but the eval reads it on the next date (the CLI moves it there), so it fills neither:
 * never looser than the eval, and one evening's late stop never stands in for the next day.
 */
export function checkRequest(
  schedule: Schedule,
  request: Pick<PlanRequest, 'dates' | 'dayStart' | 'dayEnd'>,
): Violation[] {
  if (schedule.stops.length === 0) {
    return [{ rule: 'no-stops', detail: 'the schedule has no stop' }];
  }
  const filled = new Set(
    schedule.stops.filter((stop) => stop.start < DAY).map((stop) => stop.date),
  );
  const violations: Violation[] = request.dates
    .filter((date) => !filled.has(date))
    .map((date) => ({ rule: 'no-stops', detail: `no stop on ${date} before 24:00` }));
  const dates = new Set(request.dates);
  const dayStart = parseClock(request.dayStart);
  const dayEnd = parseClock(request.dayEnd);
  schedule.stops.forEach((stop, stopIndex) => {
    let detail: string | undefined;
    if (!dates.has(stop.date)) {
      detail = `${stop.placeId} is on ${stop.date}, not a date of the request`;
    } else if (stop.start < dayStart || stop.end > dayEnd) {
      detail = `${stop.placeId} is ${span(stop.start, stop.end)}, outside the day ${span(dayStart, dayEnd)}`;
    }
    if (detail) violations.push({ rule: 'outside-request', stopIndex, detail });
  });
  return violations;
}

/**
 * Rule 2's detail: the hours of the stop's weekday, or the contract's "closed on Mon". A period of
 * the day before or after that overlaps the visit is named too (`and Sat 14:00–26:00`), since
 * isOpenDuring checks those: a visit at 01:30 is closed by Saturday's 02:00, not Sunday's 14:00.
 */
function closedDetail(place: Place, stop: Stop): string {
  const weekday = weekdayOf(stop.date);
  const index = WEEKDAYS.indexOf(weekday);
  const nearby = [-1, 1].flatMap((offset) => {
    const day = WEEKDAYS[(index + offset + 7) % 7]!;
    const shift = offset * DAY;
    return place.openingHours[day]
      .filter((p) => p.opens + shift < stop.end && stop.start < p.closes + shift)
      .map((p) => `${dayName(day)} ${span(p.opens, p.closes)}`);
  });
  const periods = place.openingHours[weekday];
  const visit = `the visit is ${span(stop.start, stop.end)}`;
  if (periods.length === 0) {
    const closed = `${place.id} is closed on ${dayName(weekday)}`;
    return nearby.length === 0 ? closed : `${closed}, and open ${nearby.join(', ')}; ${visit}`;
  }
  const hours = periods.map((p) => span(p.opens, p.closes)).join(', ');
  const also = nearby.length === 0 ? '' : `, and ${nearby.join(', ')}`;
  return `${place.id} is open ${hours} on ${dayName(weekday)}${also}; ${visit}`;
}

function dayName(day: Weekday): string {
  return day.charAt(0).toUpperCase() + day.slice(1);
}

function span(from: number, to: number): string {
  return `${formatClock(from)}–${formatClock(to)}`;
}

/**
 * Rule 3. Stops in time order (date and start, ties in schedule order), each against the one
 * before: the gap must fit the motorbike time, by direction. A leg that touches an unknown place
 * is not checked (rule 1 reports it).
 *
 * Each date also starts at a place-id start at dayStart, as the eval's TRAVEL_TIME: the first stop
 * of each date (its earliest) is checked from the start, unless it starts before dayStart
 * (outside-request) or its place is unknown. A lat/lon start has no matrix time: not checked (D8).
 * The chain above also links one date's last stop to the next date's first, which the eval does
 * not; after a stop past 24:00, that is the leg the eval checks once the CLI moves the stop to the
 * next date.
 */
function travelViolations(
  schedule: Schedule,
  places: readonly (Place | undefined)[],
  ctx: Pick<ValidationContext, 'catalog' | 'start' | 'dayStart'>,
): Violation[] {
  const { catalog } = ctx;
  const timed = schedule.stops
    .map((stop, stopIndex) => {
      const day = dayNumber(stop.date) * DAY;
      return { stop, stopIndex, from: day + stop.start, to: day + stop.end };
    })
    .sort((a, b) => a.from - b.from || a.stopIndex - b.stopIndex);

  const violations: Violation[] = [];
  for (let k = 1; k < timed.length; k++) {
    const prev = timed[k - 1]!;
    const next = timed[k]!;
    if (!places[prev.stopIndex] || !places[next.stopIndex]) continue;
    const a = prev.stop.placeId;
    const b = next.stop.placeId;
    const gap = next.from - prev.to;
    const needed = catalog.travelMinutes(a, b);
    let detail: string | undefined;
    if (needed === undefined) detail = `no travel time known from ${a} to ${b}`;
    else if (gap < 0) detail = `${b} starts ${-gap} min before ${a} ends`;
    else if (gap < needed) detail = `${a} to ${b} takes ${needed} min, the gap is ${gap} min`;
    if (detail) violations.push({ rule: 'travel-time', stopIndex: next.stopIndex, detail });
  }

  if ('placeId' in ctx.start) {
    const from = ctx.start.placeId;
    const dayStart = parseClock(ctx.dayStart);
    const firsts = new Map<string, (typeof timed)[number]>();
    for (const t of timed) if (!firsts.has(t.stop.date)) firsts.set(t.stop.date, t);
    for (const { stop, stopIndex } of firsts.values()) {
      if (!places[stopIndex] || stop.start < dayStart) continue;
      const gap = stop.start - dayStart;
      const needed = catalog.travelMinutes(from, stop.placeId);
      let detail: string | undefined;
      if (needed === undefined) {
        detail = `no travel time known from the start ${from} to ${stop.placeId}`;
      } else if (gap < needed) {
        detail = `the start ${from} to ${stop.placeId} takes ${needed} min, the gap from ${formatClock(dayStart)} is ${gap} min`;
      }
      if (detail) violations.push({ rule: 'travel-time', stopIndex, detail });
    }
  }
  return violations;
}

/**
 * Rule 4, priced by computeCost (A2). The lowest cap is the smallest cap anyone in the group set,
 * so a member within it is within their own cap too: one violation per member at most. With no
 * cap at all, only the group total applies (spending-cap.md §4).
 */
function spendingViolations(schedule: Schedule, ctx: ValidationContext): Violation[] {
  const cost = computeCost(schedule, ctx.labels, ctx.catalog);
  const caps = ctx.capsVnd.filter((cap): cap is number => cap !== null);
  const violations: Violation[] = [];
  if (caps.length > 0) {
    const lowest = Math.min(...caps);
    for (const member of ctx.labels) {
      const spent = cost.perMemberVnd[member] ?? 0;
      if (spent > lowest) {
        violations.push({
          rule: 'over-member-cap',
          member,
          detail: `${member} spends ${spent} VND, above lowest cap ${lowest} VND`,
        });
      }
    }
  }
  if (cost.totalVnd > ctx.groupTotalVnd) {
    violations.push({
      rule: 'over-group-total',
      detail: `the group spends ${cost.totalVnd} VND, above the group total ${ctx.groupTotalVnd} VND`,
    });
  }
  return violations;
}

/**
 * The dates whose weather rule 5 reads for a draft of this request: each date, and the next one too
 * when the day ends past 24:00, since a minute past 24:00 reads the next date's hours. In order,
 * each once. The agent reads these rows, and get_weather shows the model the same ones.
 */
export function weatherDates(request: Pick<PlanRequest, 'dates' | 'dayEnd'>): string[] {
  const spills = parseClock(request.dayEnd) > DAY;
  const dates = request.dates.flatMap((date) => (spills ? [date, addDays(date, 1)] : [date]));
  return [...new Set(dates)].sort();
}

/**
 * Rule 5's worst covered hour that has a weather row. A stop covers the hours holding its minutes
 * `start` to `end - 1`: 14:30–15:10 covers 14 and 15, 14:00–16:00 covers 14 and 15. A minute past
 * 24:00 reads the next date's hours.
 */
function worstRainHour(
  stop: Stop,
  rain: ReadonlyMap<string, number>,
): { date: string; hour: number; pct: number } | undefined {
  let worst: { date: string; hour: number; pct: number } | undefined;
  for (let h = Math.floor(stop.start / 60); h <= Math.floor((stop.end - 1) / 60); h++) {
    const date = addDays(stop.date, Math.floor(h / 24));
    const hour = h % 24;
    const pct = rain.get(hourKey(date, hour));
    if (pct !== undefined && (!worst || pct > worst.pct)) worst = { date, hour, pct };
  }
  return worst;
}

/** Chance of rain by hour. Two rows for one hour keep the higher, so a duplicate never hides rain. */
function rainByHour(weather: readonly HourlyWeather[]): Map<string, number> {
  const rain = new Map<string, number>();
  for (const w of weather) {
    const key = hourKey(w.date, w.hour);
    rain.set(key, Math.max(rain.get(key) ?? 0, w.rainChancePct));
  }
  return rain;
}

function hourKey(date: string, hour: number): string {
  return `${date} ${hour}`;
}

/** Days since 1970-01-01 of a YYYY-MM-DD calendar date, never through the server's zone. */
function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / (DAY * 60_000);
}

function addDays(date: string, days: number): string {
  if (days === 0) return date;
  return new Date((dayNumber(date) + days) * DAY * 60_000).toISOString().slice(0, 10);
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
