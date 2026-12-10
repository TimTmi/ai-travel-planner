import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { InMemoryPlaceCatalog } from './place-catalog';
import { searchPlaces, type PlaceFilters } from './search';

// The meaning of GET /v1/places (places.md §3), on the fixture's eleven places.

const catalog = fixtureCatalog();
const ids = (filters: PlaceFilters) => searchPlaces(catalog, filters).map((p) => p.id);

describe('searchPlaces', () => {
  it('returns every place with no filter, non-candidates included, by id', () => {
    expect(ids({})).toEqual([
      'p001',
      'p002',
      'p016',
      'p023',
      'p037',
      'p053',
      'p098',
      'p099',
      'p128',
      'p901',
      'p902',
    ]);
  });

  it('orders by id whatever order the catalog holds the places in', () => {
    const reversed = new InMemoryPlaceCatalog([...catalog.places()].reverse(), [], {
      placeIds: [],
      minutes: [],
    });
    expect(searchPlaces(reversed, { category: 'cafe' }).map((p) => p.id)).toEqual([
      'p128',
      'p901',
      'p902',
    ]);
  });

  it('filters by category', () => {
    expect(ids({ category: 'street_food' })).toEqual(['p098', 'p099']);
    expect(ids({ category: 'market' })).toEqual([]);
  });

  it('matches the district exactly: another case or a part of it matches nothing', () => {
    expect(ids({ district: 'Quận 4' })).toEqual(['p098', 'p099']);
    expect(ids({ district: 'quận 4' })).toEqual([]);
    expect(ids({ district: 'Quận' })).toEqual([]);
  });

  it('filters by price level', () => {
    expect(ids({ priceLevel: 1 })).toEqual(['p016', 'p023', 'p128', 'p901', 'p902']);
  });

  it('matches openAt inside a period, never across a midday break or on a closed day', () => {
    // Saturday 12:00: p002 is on its break, p098/p099 open at 14:00, p901 has no hours.
    expect(ids({ openAt: { weekday: 'sat', minute: 720 } })).toEqual([
      'p001',
      'p016',
      'p023',
      'p037',
      'p053',
      'p128',
      'p902',
    ]);
  });

  it('matches a period from its opening minute up to, not including, its closing minute', () => {
    // p098 and p099 open at 14:00; p001 closes at 17:30.
    expect(ids({ category: 'street_food', openAt: { weekday: 'sat', minute: 839 } })).toEqual([]);
    expect(ids({ category: 'street_food', openAt: { weekday: 'sat', minute: 840 } })).toEqual([
      'p098',
      'p099',
    ]);
    expect(ids({ district: 'Quận 3', openAt: { weekday: 'sat', minute: 1049 } })).toEqual(['p001']);
    expect(ids({ district: 'Quận 3', openAt: { weekday: 'sat', minute: 1050 } })).toEqual([]);
  });

  it('matches the previous day’s period past 24:00: sat-00:59 is in Friday’s 10:00–25:00', () => {
    // p053 is open Friday 10:00–25:00; p098/p099 Friday 14:00–26:00; p016 all day.
    expect(ids({ openAt: { weekday: 'sat', minute: 59 } })).toEqual([
      'p016',
      'p053',
      'p098',
      'p099',
    ]);
    expect(ids({ openAt: { weekday: 'sat', minute: 60 } })).toEqual(['p016', 'p098', 'p099']);
  });

  it('combines the filters with AND', () => {
    expect(ids({ category: 'cafe', priceLevel: 1, district: 'Quận 1' })).toEqual([
      'p128',
      'p901',
      'p902',
    ]);
    expect(ids({ category: 'street_food', district: 'Quận 1' })).toEqual([]);
    expect(ids({ category: 'museum', openAt: { weekday: 'sat', minute: 720 } })).toEqual(['p001']);
  });
});
