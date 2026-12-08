/* eslint-disable @typescript-eslint/no-unused-vars -- a stub for the red commit; the code replaces it */
import type { PlaceCatalog } from '../catalog/place-catalog';
import type { CostSummary, MemberLabel, MenuItem, Schedule, Stop } from './types';

/** The menu item `itemId` when it exists and belongs to the stop's place, else undefined. */
export function stopItem(
  catalog: Pick<PlaceCatalog, 'item'>,
  stop: Pick<Stop, 'placeId'>,
  itemId: string,
): MenuItem | undefined {
  throw new Error('not implemented');
}

/** Spending per member and for the group, in integer VND, priced from the catalog. */
export function computeCost(
  schedule: Schedule,
  members: readonly MemberLabel[],
  catalog: Pick<PlaceCatalog, 'item'>,
): CostSummary {
  throw new Error('not implemented');
}
