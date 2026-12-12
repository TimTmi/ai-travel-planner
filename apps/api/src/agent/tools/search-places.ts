import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { searchPlaces } from '../../catalog/search';
import { formatClock, parseClock } from '../../domain/clock';
import { isOpenAt, openingPeriods, weekdayOf } from '../../domain/opening-hours';
import { planClockSchema } from '../../domain/plan-stops.schema';
import { CATEGORIES, type Place, type PlanRequest } from '../../domain/types';
import { ToolError, defineTool, type ToolContext } from '../tool';
import { menuOf } from './get-menu';

// search_places: the places endpoint's search (searchPlaces), with the eval's arguments (T1.11):
// `type` is our category, `setting` indoor or outdoor, `date` a date of the run, `time` a minute
// the place is open at. On top of it what the agent needs: candidates only, ranked by the members'
// interests, short records, at most MAX_RESULTS, so 150 places never land in one prompt. No
// description, no sources, nothing promotional: only the checked fields a schedule needs.
// get_menu takes one place and get_travel_time one leg, so each record also carries its menu, the
// minutes from the start and the minutes to the other places listed: with the 12-call limit, one
// search gives a stage every menu and every leg it needs. In stage 2 the candidates the user kept
// come first and a removed place never appears.

export const MAX_RESULTS = 20;

/**
 * The districts of the catalog's candidates, as the data writes them ("Quận 1"). The model sees
 * them in the JSON Schema and a district it guesses ("District 1") is refused naming them: a free
 * string matched exactly gave the smoke runs a search with no place.
 */
export function candidateDistricts(catalog: PlaceCatalog): string[] {
  const districts = catalog
    .places()
    .filter((p) => catalog.isCandidate(p))
    .map((p) => p.district);
  return [...new Set(districts)].sort();
}

const argsFor = (districts: string[]) =>
  z.strictObject({
    type: z.enum(CATEGORIES).optional(),
    district: z.enum(districts).optional(),
    setting: z.enum(['indoor', 'outdoor']).optional(),
    date: z.iso.date().optional(),
    time: planClockSchema.optional(),
    priceLevel: z.literal([1, 2, 3, 4]).optional(),
  });

export function searchPlacesTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'search_places',
    description:
      'Places that can be scheduled, filtered by type, district, setting (indoor or outdoor), ' +
      'price level (1 to 4), date (one of the run’s dates: open at some time inside that day’s ' +
      'hours) and time (HH:MM, 00:00 to 24:00: open at that minute, on `date`, or on any date of ' +
      `the run without it). At most ${MAX_RESULTS} places, those sharing the most of the ` +
      'members’ interests first (in stage 2, the candidates kept first); `more` counts the ' +
      'places left out. `hours` gives, for each date of the run, the periods a visit that day ' +
      'can fall in, within the day’s start and end, in that date’s times: past 24:00 is after ' +
      'midnight, and a period from 00:00 can be the evening before continuing. A visit must fit ' +
      'inside one period; two periods that touch do not join. Each place also has its menu ' +
      '(`entry` and `items`, as get_menu gives them), `minutesFromStart` (null when the start is ' +
      'not a place or no route is known) and `minutesTo`, the minutes from it to each other ' +
      'place listed.',
    args: argsFor(candidateDistricts(catalog)),
    run: ({ type, district, setting, date, time, priceLevel }, ctx) => {
      const { request } = ctx;
      if (date !== undefined && !request.dates.includes(date)) {
        throw new ToolError(`date ${date} is not a date of this run: ${request.dates.join(', ')}`);
      }
      const removed = new Set(ctx.removals);
      const found = searchPlaces(catalog, { category: type, district, priceLevel }).filter(
        (place) =>
          catalog.isCandidate(place) &&
          !removed.has(place.id) &&
          (setting === undefined || place.indoorOutdoor === setting) &&
          (date === undefined || hoursOn(place, date, request).length > 0) &&
          (time === undefined ||
            (date === undefined ? request.dates : [date]).some((d) =>
              isOpenAt(place.openingHours, weekdayOf(d), parseClock(time)),
            )),
      );
      const ranked = found.sort(byRank(ctx));
      const listed = ranked.slice(0, MAX_RESULTS);
      return {
        places: listed.map((place) => record(place, listed, catalog, request)),
        more: Math.max(0, ranked.length - MAX_RESULTS),
      };
    },
  });
}

/**
 * Stage 2's candidates kept first, then most of the members' interests first; a stable sort
 * keeps searchPlaces' id order on ties.
 */
function byRank(ctx: Pick<ToolContext, 'request' | 'candidates'>) {
  const kept = new Set(ctx.candidates);
  const members = new Set<string>(ctx.request.members.flatMap((m) => m.interests));
  const shared = (place: Place) => place.interests.filter((i) => members.has(i)).length;
  return (a: Place, b: Place) =>
    Number(kept.has(b.id)) - Number(kept.has(a.id)) || shared(b) - shared(a);
}

/** The periods openingPeriods gives for `date` (rule 2 checks these) that overlap the run's day. */
function hoursOn(place: Place, date: string, request: PlanRequest) {
  const dayStart = parseClock(request.dayStart);
  const dayEnd = parseClock(request.dayEnd);
  return openingPeriods(place.openingHours, weekdayOf(date)).filter(
    (p) => p.opens < dayEnd && p.closes > dayStart,
  );
}

function record(
  place: Place,
  listed: readonly Place[],
  catalog: PlaceCatalog,
  request: PlanRequest,
) {
  const { start } = request;
  const fromStart = 'placeId' in start ? catalog.travelMinutes(start.placeId, place.id) : undefined;
  const minutesTo: Record<string, number> = {};
  for (const other of listed) {
    if (other.id === place.id) continue;
    const minutes = catalog.travelMinutes(place.id, other.id);
    if (minutes !== undefined) minutesTo[other.id] = minutes;
  }
  return {
    id: place.id,
    name: place.name,
    category: place.category,
    district: place.district,
    indoorOutdoor: place.indoorOutdoor,
    priceLevel: place.priceLevel,
    typicalDurationMin: place.typicalDurationMin,
    interests: [...place.interests],
    hours: Object.fromEntries(
      request.dates.map((date) => [
        date,
        hoursOn(place, date, request).map(
          (p) => `${formatClock(p.opens)}-${formatClock(p.closes)}`,
        ),
      ]),
    ),
    ...menuOf(catalog, place),
    minutesFromStart: fromStart ?? null,
    minutesTo,
  };
}
