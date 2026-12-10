import type { PlaceCatalog } from '../../catalog/place-catalog';
import type { Place } from '../../domain/types';
import { ToolError } from '../tool';

/** The arguments' place ids, each once: at most a proposal's 12. */
export const MAX_PLACE_IDS = 12;

/**
 * The places these ids name, each once, in the order given. The agent only knows the places that
 * can be scheduled (search_places returns no other), so an id that is not a candidate is unknown
 * too. Every unknown id is named in one ToolError, so one more call can fix them all.
 */
export function candidatesOf(
  catalog: Pick<PlaceCatalog, 'get' | 'isCandidate'>,
  placeIds: readonly string[],
): Place[] {
  const ids = [...new Set(placeIds)];
  const places = ids.map((id) => catalog.get(id));
  const unknown = ids.filter((_, i) => {
    const place = places[i];
    return !place || !catalog.isCandidate(place);
  });
  if (unknown.length > 0) {
    throw new ToolError(`unknown place ids: ${unknown.join(', ')}; use ids from search_places`);
  }
  return places as Place[];
}
