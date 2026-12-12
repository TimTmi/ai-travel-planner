import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { ToolError, defineTool } from '../tool';
import { MAX_PLACE_IDS, candidatesOf } from './candidates';

// get_travel_time: motorbike minutes between places, by direction, from the product owners' matrix
// (the one the validator's travel-time rule reads). A set of places per call, every ordered pair:
// one call covers every leg of a day. Only place to place: the data has no time from a point.

/** A proposal's 12 places and the start, when it is a place: the first leg of each day (T1.7). */
const MAX_TRAVEL_IDS = MAX_PLACE_IDS + 1;

export function getTravelTimeTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'get_travel_time',
    description:
      `Motorbike minutes between every two of 2 to ${MAX_TRAVEL_IDS} places, in both directions ` +
      '(A to B may differ from B to A). The gap between one stop’s end and the next stop’s start ' +
      'must be at least the minutes from the first to the second.',
    args: z.strictObject({
      placeIds: z.array(z.string().min(1)).min(2).max(MAX_TRAVEL_IDS),
    }),
    run: ({ placeIds }) => {
      const ids = candidatesOf(catalog, placeIds).map((p) => p.id);
      if (ids.length < 2) throw new ToolError('placeIds must name at least 2 different places');
      const legs = ids.flatMap((from) =>
        ids.filter((to) => to !== from).map((to) => ({ from, to, minutes: minutes(from, to) })),
      );
      return { legs };

      function minutes(from: string, to: string): number {
        const m = catalog.travelMinutes(from, to);
        if (m === undefined) throw new ToolError(`no travel time known from ${from} to ${to}`);
        return m;
      }
    },
  });
}
