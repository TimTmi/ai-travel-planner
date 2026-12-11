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
import { toModelTool } from '../tool';
import { MAX_RESULTS, candidateDistricts, searchPlacesTool } from './search-places';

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

  it('shows, around midnight, the periods openDuring checks: the evening before and after 24:00', async () => {
    // A day from 00:00 to 26:00 on Sunday. p016 opens 00:00–24:00 every day, p098 14:00–26:00.
    const ctx = runContext({
      request: { ...REQUEST, dates: [SUN], dayStart: '00:00', dayEnd: '26:00' },
    });
    const hoursOf = async (openDuring: { date: string; from: string; to: string }) => {
      const result = (await resultOf(tool, { openDuring }, ctx)) as {
        places: { id: string; hours: Record<string, string[]> }[];
      };
      return Object.fromEntries(result.places.map((p) => [p.id, p.hours[SUN]]));
    };

    const late = await hoursOf({ date: SUN, from: '24:30', to: '25:30' });
    expect(late.p016).toEqual(['00:00-24:00', '24:00-48:00']);
    const early = await hoursOf({ date: SUN, from: '00:30', to: '01:30' });
    expect(early.p098).toEqual(['00:00-02:00', '14:00-26:00']);

    // Every place found shows one period that holds the whole visit.
    const fits = (visit: [string, string]) => (hours: string[] | undefined) =>
      (hours ?? []).some((period) => {
        const [opens, closes] = period.split('-') as [string, string];
        return opens <= visit[0] && visit[1] <= closes;
      });
    expect(Object.values(late).every(fits(['24:30', '25:30']))).toBe(true);
    expect(Object.values(early).every(fits(['00:30', '01:30']))).toBe(true);
  });

  it('leaves out a period that ends at the day’s start: no visit fits in it', async () => {
    // Saturday's p098 period runs to 26:00, so Sunday from 00:00 to 02:00; the day starts at 02:00.
    const ctx = runContext({ request: { ...REQUEST, dates: [SUN], dayStart: '02:00' } });
    const result = (await resultOf(tool, { district: 'Quận 4' }, ctx)) as {
      places: { id: string; hours: unknown }[];
    };
    expect(result.places[0]).toMatchObject({ id: 'p098', hours: { [SUN]: ['14:00-26:00'] } });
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
  });

  it('offers the candidates’ districts as the data writes them, and refuses a guessed one naming them', async () => {
    const districts = candidateDistricts(catalog);
    const shown = catalog
      .places()
      .filter((p) => catalog.isCandidate(p))
      .map((p) => p.district);
    expect(districts).toEqual([...new Set(shown)].sort());
    expect(districts).toContain('Quận 4');
    const schema = toModelTool(tool).parameters as {
      properties: { district: { enum: string[] } };
    };
    expect(schema.properties.district.enum).toEqual(districts);

    const error = await errorOf(tool, { district: 'District 4' });
    expect(error).toContain('district');
    expect(error).toContain('Quận 4');
  });

  it('leaves out a district where nothing can be scheduled', () => {
    const cafe = catalog.get('p128') as Place;
    const unsold: Place = { ...cafe, id: 'p300', district: 'Cần Giờ' };
    const mixed = new InMemoryPlaceCatalog([cafe, unsold], catalog.menu('p128'), {
      placeIds: [],
      minutes: [],
    });

    expect(candidateDistricts(mixed)).toEqual([cafe.district]);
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

  it('drops non-candidates before the cap: a low-ranked candidate still comes back', async () => {
    // 25 places that share every member interest but sell nothing (not candidates), and one café
    // that shares none.
    const cafe = catalog.get('p128') as Place;
    const museum = catalog.get('p002') as Place;
    const places: Place[] = [cafe];
    for (let n = 200; n < 225; n++) {
      places.push({
        ...museum,
        id: `p${n}`,
        interests: ['history', 'architecture', 'food', 'street_food'],
      });
    }
    const menu = catalog.menu('p128');
    const mixed = new InMemoryPlaceCatalog(places, menu, { placeIds: [], minutes: [] });

    expect(await resultOf(searchPlacesTool(mixed), {})).toMatchObject({
      places: [{ id: 'p128' }],
      more: 0,
    });
  });
});
