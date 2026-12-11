import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { searchPlaces } from '../../catalog/search';
import { formatClock, parseClock } from '../../domain/clock';
import { isOpenDuring, openingPeriods, weekdayOf } from '../../domain/opening-hours';
import { clockSchema, endsAfter } from '../../domain/schedule.schema';
import { CATEGORIES, INTERESTS, type Place, type PlanRequest } from '../../domain/types';
import { ToolError, defineTool } from '../tool';

// search_places: the places endpoint's search (searchPlaces), and on top of it what the agent
// needs: candidates only, interests, open for a whole visit (the check the validator's "closed"
// rule runs), and short records, at most MAX_RESULTS, so 150 places never land in one prompt.
// No description, no sources, nothing promotional: only the checked fields a schedule needs.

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
    category: z.enum(CATEGORIES).optional(),
    district: z.enum(districts).optional(),
    priceLevel: z.literal([1, 2, 3, 4]).optional(),
    interests: z.array(z.enum(INTERESTS)).min(1).max(INTERESTS.length).optional(),
    openDuring: z
      .strictObject({ date: z.iso.date(), from: clockSchema, to: clockSchema })
      .refine((o) => endsAfter(o.from, o.to), {
        message: 'to must be after from',
        path: ['to'],
      })
      .optional(),
  });

export function searchPlacesTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'search_places',
    description:
      'Places that can be scheduled, filtered by category, district, price level (1 to 4), ' +
      'interests (a place matches when it has any of them) and openDuring (open for the whole ' +
      'visit on one of the run’s dates; times are HH:MM and may pass 24:00 for after midnight). ' +
      `At most ${MAX_RESULTS} places, those sharing the most of the members’ interests first; ` +
      '`more` counts the places left out. `hours` gives, for each date of the run, the periods ' +
      'a visit that day can fall in, within the day’s start and end, in that date’s times: past ' +
      '24:00 is after midnight, and a period from 00:00 can be the evening before continuing. ' +
      'A visit must fit inside one period; two periods that touch do not join.',
    args: argsFor(candidateDistricts(catalog)),
    run: ({ category, district, priceLevel, interests, openDuring }, { request }) => {
      if (openDuring && !request.dates.includes(openDuring.date)) {
        throw new ToolError(
          `openDuring.date ${openDuring.date} is not a date of this run: ${request.dates.join(', ')}`,
        );
      }
      const wanted = interests && new Set<string>(interests);
      const found = searchPlaces(catalog, { category, district, priceLevel }).filter(
        (place) =>
          catalog.isCandidate(place) &&
          (!wanted || place.interests.some((i) => wanted.has(i))) &&
          (!openDuring ||
            isOpenDuring(
              place,
              openDuring.date,
              parseClock(openDuring.from),
              parseClock(openDuring.to),
            )),
      );
      // Most of the members' interests first; a stable sort keeps searchPlaces' id order on ties.
      const members = new Set<string>(request.members.flatMap((m) => m.interests));
      const shared = (place: Place) => place.interests.filter((i) => members.has(i)).length;
      const ranked = found.sort((a, b) => shared(b) - shared(a));
      return {
        places: ranked.slice(0, MAX_RESULTS).map((place) => record(place, request)),
        more: Math.max(0, ranked.length - MAX_RESULTS),
      };
    },
  });
}

function record(place: Place, request: PlanRequest) {
  const dayStart = parseClock(request.dayStart);
  const dayEnd = parseClock(request.dayEnd);
  return {
    id: place.id,
    name: place.name,
    category: place.category,
    district: place.district,
    indoorOutdoor: place.indoorOutdoor,
    priceLevel: place.priceLevel,
    typicalDurationMin: place.typicalDurationMin,
    interests: [...place.interests],
    // The periods openDuring and rule 2 check (openingPeriods), those that overlap the run's day.
    hours: Object.fromEntries(
      request.dates.map((date) => [
        date,
        openingPeriods(place.openingHours, weekdayOf(date))
          .filter((p) => p.opens < dayEnd && p.closes > dayStart)
          .map((p) => `${formatClock(p.opens)}-${formatClock(p.closes)}`),
      ]),
    ),
  };
}
