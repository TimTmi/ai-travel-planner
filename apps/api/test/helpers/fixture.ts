import { resolve } from 'node:path';
import { loadCatalog } from '../../src/catalog/load-catalog';
import type { PlaceCatalog } from '../../src/catalog/place-catalog';

/**
 * About 10 places in the published format, chosen to hit every rule:
 * - p001 ticketed (60,000 VND), the ticket is menu item p001-m1;
 * - p002 midday break (08:00–11:30, 13:00–17:00), closed on Mondays;
 * - p016 outdoor, open all day (00:00–24:00);
 * - p023 Củ Chi: 66–73 minutes from every other place;
 * - p037 outdoor park, ticketed;
 * - p053 open until 25:00; p098/p099 open 14:00–26:00, outdoor, same building (3 min);
 * - p128 a café with several food and drink items;
 * - p901 no opening hours and p902 no menu item: never candidates (synthetic, the data has none);
 * - asymmetric travel: p001→p098 is 11 min, p098→p001 is 9 min.
 * weather.json is Open-Meteo's hourly shape for 2026-12-31 to 2027-01-02: 10% rain, 40% at hours
 * 13–17 (13:00–18:00), and 80% at hours 14–16 (14:00–17:00) on 2027-01-01, a public holiday.
 */
export const FIXTURE_DATA_DIR = resolve(__dirname, '../fixtures/data');

export function fixtureCatalog(): PlaceCatalog {
  return loadCatalog(FIXTURE_DATA_DIR);
}
