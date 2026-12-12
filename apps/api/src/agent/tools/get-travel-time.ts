import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { ToolError, defineTool } from '../tool';
import { candidatesOf } from './candidates';

// get_travel_time: motorbike minutes of one leg, by direction (the eval's `from` and `to`), from
// the product owners' matrix (the one the validator's travel-time rule reads). Only place to
// place: the data has no time from a point. search_places gives the minutes from the start and
// between the places it lists, so this is for a leg a search did not give.

export function getTravelTimeTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'get_travel_time',
    description:
      'Motorbike minutes from one place to another (A to B may differ from B to A). The gap ' +
      'between one stop’s end and the next stop’s start must be at least the minutes from the ' +
      'first to the second. search_places already gives the minutes from the start and between ' +
      'the places it lists.',
    args: z.strictObject({ from: z.string().min(1), to: z.string().min(1) }),
    run: ({ from, to }) => {
      candidatesOf(catalog, [from, to]);
      if (from === to) throw new ToolError('from and to are the same place: there is no leg');
      const minutes = catalog.travelMinutes(from, to);
      if (minutes === undefined) throw new ToolError(`no travel time known from ${from} to ${to}`);
      return { from, to, minutes };
    },
  });
}
