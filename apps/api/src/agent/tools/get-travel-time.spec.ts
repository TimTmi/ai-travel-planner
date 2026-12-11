import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import { errorOf, itBehavesAsATool, resultOf } from '../../../test/helpers/tool-harness';
import { InMemoryPlaceCatalog } from '../../catalog/place-catalog';
import { getTravelTimeTool } from './get-travel-time';

const catalog = fixtureCatalog();
const tool = getTravelTimeTool(catalog);

describe('get_travel_time', () => {
  itBehavesAsATool(() => getTravelTimeTool(catalog), {
    name: 'get_travel_time',
    valid: { placeIds: ['p001', 'p098'] },
    invalid: { args: { placeIds: ['p001'] }, field: 'placeIds' },
    catalog,
  });

  it('gives every ordered pair once, by direction, in the order asked', async () => {
    expect(await resultOf(tool, { placeIds: ['p098', 'p001', 'p128'] })).toEqual({
      legs: [
        { from: 'p098', to: 'p001', minutes: 9 },
        { from: 'p098', to: 'p128', minutes: 11 },
        { from: 'p001', to: 'p098', minutes: 11 },
        { from: 'p001', to: 'p128', minutes: 6 },
        { from: 'p128', to: 'p098', minutes: 12 },
        { from: 'p128', to: 'p001', minutes: 6 },
      ],
    });
  });

  it('gives 3 minutes between two places in the same building, never 0', async () => {
    expect(await resultOf(tool, { placeIds: ['p098', 'p099'] })).toEqual({
      legs: [
        { from: 'p098', to: 'p099', minutes: 3 },
        { from: 'p099', to: 'p098', minutes: 3 },
      ],
    });
  });

  it('refuses the whole call when any id is unknown, naming each, non-candidates included', async () => {
    expect(await errorOf(tool, { placeIds: ['p001', 'p999', 'p902'] })).toBe(
      'unknown place ids: p999, p902; use ids from search_places',
    );
  });

  it('refuses one place given twice: there is no leg', async () => {
    expect(await errorOf(tool, { placeIds: ['p001', 'p001'] })).toBe(
      'placeIds must name at least 2 different places',
    );
  });

  it('takes 2 to 13 place ids: a proposal’s 12 and the start, for the first leg of each day', async () => {
    // The fixture has 9 candidates, so the counts are made with ids given twice (each kept once).
    const nine = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099', 'p128'];
    const thirteen = [...nine, 'p001', 'p002', 'p016', 'p023'];
    const tooMany = [...thirteen, 'p037'];
    expect(await errorOf(tool, { placeIds: tooMany })).toMatch(/^invalid arguments: placeIds: /);
    const all = (await resultOf(tool, { placeIds: thirteen })) as { legs: unknown[] };
    expect(all.legs).toHaveLength(9 * 8);
  });

  it('refuses a pair the matrix does not have, naming it', async () => {
    const places = catalog.places();
    const menu = places.flatMap((p) => catalog.menu(p.id));
    const partial = new InMemoryPlaceCatalog(places, menu, {
      placeIds: ['p001', 'p128'],
      minutes: [
        [0, 6],
        [6, 0],
      ],
    });
    expect(await errorOf(getTravelTimeTool(partial), { placeIds: ['p001', 'p128', 'p098'] })).toBe(
      'no travel time known from p001 to p098',
    );
  });
});
