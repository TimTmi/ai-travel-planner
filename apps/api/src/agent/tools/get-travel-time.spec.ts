import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import { errorOf, itBehavesAsATool, resultOf } from '../../../test/helpers/tool-harness';
import { InMemoryPlaceCatalog } from '../../catalog/place-catalog';
import { toModelTool } from '../tool';
import { getTravelTimeTool } from './get-travel-time';

const catalog = fixtureCatalog();
const tool = getTravelTimeTool(catalog);

describe('get_travel_time', () => {
  itBehavesAsATool(() => getTravelTimeTool(catalog), {
    name: 'get_travel_time',
    valid: { from: 'p001', to: 'p098' },
    invalid: { args: { from: 'p001' }, field: 'to' },
    catalog,
  });

  it('gives the minutes of one leg, in the direction asked', async () => {
    expect(await resultOf(tool, { from: 'p001', to: 'p098' })).toEqual({
      from: 'p001',
      to: 'p098',
      minutes: 11,
    });
    expect(await resultOf(tool, { from: 'p098', to: 'p001' })).toEqual({
      from: 'p098',
      to: 'p001',
      minutes: 9,
    });
  });

  it('gives 3 minutes between two places in the same building, never 0', async () => {
    expect(await resultOf(tool, { from: 'p098', to: 'p099' })).toMatchObject({ minutes: 3 });
  });

  it('takes one pair, as the eval does: a list is refused', async () => {
    expect(await errorOf(tool, { placeIds: ['p001', 'p098'] })).toContain(
      'Unrecognized key: "placeIds"',
    );
    expect(await errorOf(tool, { from: ['p001'], to: 'p098' })).toMatch(
      /^invalid arguments: from: /,
    );
  });

  it('refuses an empty from or to before it runs, as the eval’s non-empty strings do', async () => {
    expect(await errorOf(tool, { from: '', to: 'p001' })).toMatch(/^invalid arguments: from: /);
    expect(await errorOf(tool, { from: 'p001', to: '' })).toMatch(/^invalid arguments: to: /);
    expect(toModelTool(tool).parameters).toMatchObject({
      properties: {
        from: { type: 'string', minLength: 1 },
        to: { type: 'string', minLength: 1 },
      },
    });
  });

  it('refuses an unknown place and one that is not a candidate, naming each', async () => {
    expect(await errorOf(tool, { from: 'p999', to: 'p902' })).toBe(
      'unknown place ids: p999, p902; use ids from search_places',
    );
  });

  it('refuses the same place twice: there is no leg', async () => {
    expect(await errorOf(tool, { from: 'p001', to: 'p001' })).toBe(
      'from and to are the same place: there is no leg',
    );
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
    expect(await errorOf(getTravelTimeTool(partial), { from: 'p001', to: 'p098' })).toBe(
      'no travel time known from p001 to p098',
    );
  });
});
