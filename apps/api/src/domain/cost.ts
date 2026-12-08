import type { PlaceCatalog } from '../catalog/place-catalog';
import type { CostSummary, MemberLabel, MenuItem, Schedule, Stop } from './types';

// Spending, one formula for the compute_cost tool, PUT, Save and A3 rule 4. A member's spending is
// the sum of the menu items chosen for them at every stop, priced from the catalog: the schedule
// carries no money, and ticketPriceVnd is never added because every ticket is already a menu item
// (data/README.md, "Lưu ý khi tính tiền").
// An item that is unknown or belongs to another place counts as 0 rather than throwing, so the
// model gets an answer mid-run; A3 rule 1 reports it (unknown-item) and Save refuses the plan.
// Labels outside `members` are left out: A3 reports them as schema and PUT/Save reject them.

/** The menu item `itemId` when it exists and belongs to the stop's place, else undefined. */
export function stopItem(
  catalog: Pick<PlaceCatalog, 'item'>,
  stop: Pick<Stop, 'placeId'>,
  itemId: string,
): MenuItem | undefined {
  const item = catalog.item(itemId);
  return item?.placeId === stop.placeId ? item : undefined;
}

/** Spending per member and for the group, in integer VND, priced from the catalog. */
export function computeCost(
  schedule: Schedule,
  members: readonly MemberLabel[],
  catalog: Pick<PlaceCatalog, 'item'>,
): CostSummary {
  const perMemberVnd: Partial<Record<MemberLabel, number>> = {};
  let totalVnd = 0;
  for (const label of members) {
    let spent = 0;
    for (const stop of schedule.stops) {
      for (const itemId of stop.items[label] ?? []) {
        spent += stopItem(catalog, stop, itemId)?.priceVnd ?? 0;
      }
    }
    perMemberVnd[label] = spent;
    totalVnd += spent;
  }
  return { perMemberVnd, totalVnd };
}
