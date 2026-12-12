import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { entryNeeded } from '../../domain/validate';
import { defineTool } from '../tool';
import { MAX_PLACE_IDS, candidatesOf } from './candidates';

// get_menu: what each member can choose at a stop. A stop's cost is the sum of the items chosen,
// and a ticket is one of the items (data/README.md), so no ticket price is sent: `entry` says what
// rules 6 and 7 ask of every member there, from the same function. Code prices the items again
// from the catalog, whatever the model says.
// Many places per call: 12 tool calls cover the whole run.

export function getMenuTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'get_menu',
    description:
      `The menu of up to ${MAX_PLACE_IDS} places in one call: each item's id, name, kind ` +
      '(ticket, food, drink or service) and price in VND, and `entry`, what every member must ' +
      'have at a stop there: "ticket" one ticket item each, "any-item" any one item each (a ' +
      '0 VND item counts). Every member has at least one item at every stop. Use the item ids ' +
      'in the schedule.',
    args: z.strictObject({
      placeIds: z.array(z.string().min(1)).min(1).max(MAX_PLACE_IDS),
    }),
    run: ({ placeIds }) => ({
      menus: candidatesOf(catalog, placeIds).map((place) => ({
        placeId: place.id,
        entry: entryNeeded(place, catalog.menu(place.id)),
        items: catalog.menu(place.id).map((item) => ({
          itemId: item.id,
          name: item.name,
          kind: item.kind,
          priceVnd: item.priceVnd,
        })),
      })),
    }),
  });
}
