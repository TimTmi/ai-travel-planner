import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import type { Place } from '../../domain/types';
import { entryNeeded } from '../../domain/validate';
import { defineTool } from '../tool';
import { candidatesOf } from './candidates';

// get_menu: what each member can choose at a stop, for one place (the eval's `place`). A stop's
// cost is the sum of the items chosen, and a ticket is one of the items (data/README.md), so no
// ticket price is sent: `entry` says what rules 6 and 7 ask of every member there, from the same
// function. Code prices the items again from the catalog, whatever the model says. search_places
// gives the same menu with each place, so this is for a place a search did not list.

export function getMenuTool(catalog: PlaceCatalog) {
  return defineTool({
    name: 'get_menu',
    description:
      'The menu of one place: each item’s id, name, kind (ticket, food, drink or service) and ' +
      'price in VND, and `entry`, what every member must have at a stop there: "ticket" one ' +
      'ticket item each, "any-item" any one item each (a 0 VND item counts). Every member has at ' +
      'least one item at every stop. Use the item ids in the schedule. search_places already ' +
      'gives this with each place it lists.',
    args: z.strictObject({ place: z.string().min(1) }),
    run: ({ place }) => {
      const [found] = candidatesOf(catalog, [place]) as [Place];
      return { placeId: found.id, ...menuOf(catalog, found) };
    },
  });
}

/** A candidate's menu as the model sees it: what every member needs, and the items. */
export function menuOf(catalog: PlaceCatalog, place: Place) {
  const items = catalog.menu(place.id);
  return {
    entry: entryNeeded(place, items),
    items: items.map((item) => ({
      itemId: item.id,
      name: item.name,
      kind: item.kind,
      priceVnd: item.priceVnd,
    })),
  };
}
