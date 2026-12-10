import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SAT,
  SUN,
  errorOf,
  itBehavesAsATool,
  resultOf,
  runContext,
} from '../../../test/helpers/tool-harness';
import { InMemoryPlaceCatalog } from '../../catalog/place-catalog';
import type { MenuItem, Place } from '../../domain/types';
import { MAX_RESULTS, searchPlacesTool } from './search-places';

const catalog = fixtureCatalog();
const tool = searchPlacesTool(catalog);
const MON = '2026-12-14';

async function ids(args: Record<string, unknown>) {
  const result = (await resultOf(tool, args)) as { places: { id: string }[] };
  return result.places.map((p) => p.id);
}

describe('search_places', () => {
  itBehavesAsATool(() => searchPlacesTool(catalog), {
    name: 'search_places',
    valid: { category: 'museum' },
    invalid: { args: { priceLevel: 5 }, field: 'priceLevel' },
    catalog,
  });

  it('gives a short record: no description, sources or anything else, and the hours of each date of the run', async () => {
    const ctx = runContext({ request: { ...REQUEST, dates: [SAT, MON] } });
    expect(await resultOf(tool, { category: 'museum', district: 'Quận 1' }, ctx)).toEqual({
      places: [
        {
          id: 'p002',
          name: 'Bảo tàng Lịch sử Thành phố Hồ Chí Minh',
          category: 'museum',
          district: 'Quận 1',
          indoorOutdoor: 'indoor',
          priceLevel: 2,
          typicalDurationMin: 90,
          interests: ['history', 'culture', 'architecture'],
          // Closed on Mondays.
          hours: { [SAT]: ['08:00-11:30', '13:00-17:00'], [MON]: [] },
        },
      ],
      more: 0,
    });
  });

  it('writes a period past midnight as the data does, on the day it opens', async () => {
    const result = (await resultOf(tool, { district: 'Quận 4' })) as {
      places: { id: string; hours: unknown }[];
    };
    expect(result.places.map((p) => [p.id, p.hours])).toEqual([
      ['p098', { [SAT]: ['14:00-26:00'], [SUN]: ['14:00-26:00'] }],
      ['p099', { [SAT]: ['14:00-26:00'], [SUN]: ['14:00-26:00'] }],
    ]);
  });

  it('returns candidates only: p901 (no hours) and p902 (no menu) never', async () => {
    expect(await ids({ category: 'cafe' })).toEqual(['p128']);
    expect(await ids({})).not.toContain('p901');
    expect(await ids({})).not.toContain('p902');
  });

  it('puts the places sharing most of the members’ interests first, then by id', async () => {
    // m1: history, architecture; m2: food, street_food.
    expect(await ids({})).toEqual([
      'p002', // history, architecture
      'p016', // architecture, history
      'p098', // street_food, food
      'p099', // street_food, food
      'p001', // history
      'p023', // history
      'p037', // history
      'p053', // none
      'p128', // none
    ]);
  });

  it('filters by category, district and price level as the places endpoint does', async () => {
    expect(await ids({ category: 'street_food' })).toEqual(['p098', 'p099']);
    expect(await ids({ district: 'Quận 4' })).toEqual(['p098', 'p099']);
    expect(await ids({ priceLevel: 1 })).toEqual(['p016', 'p023', 'p128']);
    expect(await ids({ district: 'Nowhere' })).toEqual([]);
  });

  it('matches a place with any of the interests asked for', async () => {
    expect(await ids({ interests: ['nature'] })).toEqual(['p023', 'p037']);
    expect(await ids({ interests: ['nature', 'cafe'] })).toEqual(['p023', 'p037', 'p128']);
  });

  it('keeps a place open for the whole visit only, as the validator’s closed rule checks it', async () => {
    // Saturday 12:00–13:00: p002 is on its midday break, p098/p099 open at 14:00.
    expect(await ids({ openDuring: { date: SAT, from: '12:00', to: '13:00' } })).toEqual([
      'p016',
      'p001',
      'p023',
      'p037',
      'p053',
      'p128',
    ]);
    // 16:30–17:30 runs past p002's 17:00 closing: open at 16:30, but not for the visit.
    expect(
      await ids({ category: 'museum', openDuring: { date: SAT, from: '16:30', to: '17:30' } }),
    ).toEqual(['p001']);
  });

  it('takes a visit past 24:00, inside one period: not across two all-day periods', async () => {
    // p098/p099 are open 14:00–26:00. p016 is open all day Saturday and Sunday, two periods.
    expect(await ids({ openDuring: { date: SAT, from: '23:30', to: '25:30' } })).toEqual([
      'p098',
      'p099',
    ]);
  });

  it('refuses a date that is not one of the run’s', async () => {
    expect(await errorOf(tool, { openDuring: { date: MON, from: '09:00', to: '10:00' } })).toBe(
      `openDuring.date ${MON} is not a date of this run: ${SAT}, ${SUN}`,
    );
  });

  it('refuses a visit that ends before it starts, naming the field', async () => {
    const error = await errorOf(tool, { openDuring: { date: SAT, from: '10:00', to: '10:00' } });
    expect(error).toContain('openDuring.to');
  });

  it('refuses an interest that is not one of the 17 tags, and a time that is not HH:MM', async () => {
    expect(await errorOf(tool, { interests: ['beer'] })).toContain('interests.0');
    expect(await errorOf(tool, { openDuring: { date: SAT, from: '9:00', to: '10:00' } })).toContain(
      'openDuring.from',
    );
  });

  it(`gives at most ${MAX_RESULTS} places and counts the rest`, async () => {
    const cafe = catalog.get('p128') as Place;
    const places: Place[] = [];
    const menu: MenuItem[] = [];
    for (let n = 200; n < 225; n++) {
      places.push({ ...cafe, id: `p${n}` });
      menu.push({ id: `p${n}-m1`, placeId: `p${n}`, name: 'Cà phê', kind: 'drink', priceVnd: 1 });
    }
    const big = new InMemoryPlaceCatalog(places, menu, { placeIds: [], minutes: [] });

    const result = (await resultOf(searchPlacesTool(big), {})) as {
      places: { id: string }[];
      more: number;
    };

    expect(result.places.map((p) => p.id)).toEqual(places.slice(0, 20).map((p) => p.id));
    expect(result.more).toBe(5);
  });
});
