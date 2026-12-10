import { isOpenAt } from '../domain/opening-hours';
import type { Category, Place, PriceLevel, Weekday } from '../domain/types';
import type { PlaceCatalog } from './place-catalog';

// Search over the catalog, with the meaning of GET /v1/places (places.md §3): one function for the
// endpoint (B6) and the agent's search_places tool, so the two can never disagree on a filter. The
// endpoint parses its query into these filters; the tool adds its own on top (candidates only).

export interface PlaceFilters {
  category?: Category;
  /** Matched exactly against the place's district. */
  district?: string;
  priceLevel?: PriceLevel;
  /** Open at this instant of the week, Vietnam time: `minute` is 0–1439 of `weekday`. */
  openAt?: { weekday: Weekday; minute: number };
}

/** Every place matching all the filters given, by id ascending. Non-candidates are included. */
export function searchPlaces(
  catalog: Pick<PlaceCatalog, 'places'>,
  filters: PlaceFilters,
): Place[] {
  const { category, district, priceLevel, openAt } = filters;
  return catalog
    .places()
    .filter(
      (place) =>
        (category === undefined || place.category === category) &&
        (district === undefined || place.district === district) &&
        (priceLevel === undefined || place.priceLevel === priceLevel) &&
        (openAt === undefined || isOpenAt(place.openingHours, openAt.weekday, openAt.minute)),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
