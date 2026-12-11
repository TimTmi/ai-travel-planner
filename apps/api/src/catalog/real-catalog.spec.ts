import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from './load-catalog';

const REAL_DATA_DIR = join(resolve(__dirname, '../../../..'), 'data');

describe('loadCatalog on the published data/ folder', () => {
  const catalog = loadCatalog(REAL_DATA_DIR);

  it('loads 150 places, 602 menu items and a complete 150x150 travel time matrix', () => {
    const places = catalog.places();
    expect(places).toHaveLength(150);

    let totalItems = 0;
    for (const place of places) {
      const items = catalog.menu(place.id);
      totalItems += items.length;
      for (const item of items) {
        expect(item.placeId).toBe(place.id);
        expect(catalog.get(item.placeId)).toBeDefined();
      }
    }
    expect(totalItems).toBe(602);

    for (const from of places) {
      for (const to of places) {
        const minutes = catalog.travelMinutes(from.id, to.id);
        expect(typeof minutes).toBe('number');
        expect(Number.isInteger(minutes)).toBe(true);
        expect(minutes).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('marks every published place as a valid candidate with non-negative ticket price', () => {
    for (const place of catalog.places()) {
      expect(place.ticketPriceVnd).toBeGreaterThanOrEqual(0);
      expect(catalog.isCandidate(place), place.id).toBe(true);
    }
  });
});
