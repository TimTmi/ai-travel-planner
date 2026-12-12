import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import { errorOf, itBehavesAsATool, resultOf } from '../../../test/helpers/tool-harness';
import { InMemoryPlaceCatalog } from '../../catalog/place-catalog';
import type { MenuItem, Place } from '../../domain/types';
import { toModelTool } from '../tool';
import { getMenuTool } from './get-menu';

const catalog = fixtureCatalog();
const tool = getMenuTool(catalog);

describe('get_menu', () => {
  itBehavesAsATool(() => getMenuTool(catalog), {
    name: 'get_menu',
    valid: { place: 'p001' },
    invalid: { args: { place: ['p001'] }, field: 'place' },
    catalog,
  });

  it('gives the place’s items with id, name, kind and price only, and what every member needs', async () => {
    // Ticketed at 60,000 VND: the ticket is one of the items, never a price of its own.
    expect(await resultOf(tool, { place: 'p001' })).toEqual({
      placeId: 'p001',
      entry: 'ticket',
      items: [
        {
          itemId: 'p001-m1',
          name: 'Vé thông thường (người lớn)',
          kind: 'ticket',
          priceVnd: 60000,
        },
        {
          itemId: 'p001-m2',
          name: 'Vé giảm 50% (người cao tuổi, đối tượng chính sách)',
          kind: 'ticket',
          priceVnd: 30000,
        },
        {
          itemId: 'p001-m3',
          name: 'Vé trẻ em, học sinh, sinh viên (miễn phí, xuất trình giấy tờ)',
          kind: 'ticket',
          priceVnd: 0,
        },
      ],
    });
    // Free: any item will do, its 0 VND ticket item included (rule 7).
    expect(await resultOf(tool, { place: 'p016' })).toEqual({
      placeId: 'p016',
      entry: 'any-item',
      items: [
        {
          itemId: 'p016-m1',
          name: 'Ngắm/chụp ảnh mặt ngoài (miễn phí)',
          kind: 'ticket',
          priceVnd: 0,
        },
      ],
    });
  });

  it('takes one place, as the eval does: a list or a second argument is refused', async () => {
    expect(await errorOf(tool, { place: ['p001', 'p128'] })).toMatch(/^invalid arguments: place: /);
    expect(await errorOf(tool, { place: 'p001', placeIds: ['p128'] })).toContain(
      'Unrecognized key: "placeIds"',
    );
    expect(await errorOf(tool, {})).toMatch(/^invalid arguments: place: /);
  });

  it('refuses an empty place before it runs, as the eval’s non-empty string does', async () => {
    expect(await errorOf(tool, { place: '' })).toMatch(/^invalid arguments: place: /);
    expect(toModelTool(tool).parameters).toMatchObject({
      properties: { place: { type: 'string', minLength: 1 } },
    });
  });

  it('refuses an unknown place and one that is not a candidate, naming it', async () => {
    expect(await errorOf(tool, { place: 'p999' })).toBe(
      'unknown place ids: p999; use ids from search_places',
    );
    expect(await errorOf(tool, { place: 'p901' })).toBe(
      'unknown place ids: p901; use ids from search_places',
    );
  });

  it('says what every member needs, as rules 6 and 7 read it: a ticket, or any item', async () => {
    // A workshop with a ticket price that sells its session as service (like p059–p062), and a
    // free place that sells a paid ticket item (like p150).
    const workshop: Place = { ...catalog.get('p128')!, id: 'p059', ticketPriceVnd: 250000 };
    const freeView: Place = { ...catalog.get('p128')!, id: 'p150', ticketPriceVnd: 0 };
    const items: MenuItem[] = [
      { id: 'p059-m1', placeId: 'p059', name: 'Session', kind: 'service', priceVnd: 250000 },
      { id: 'p150-m1', placeId: 'p150', name: 'Deck', kind: 'ticket', priceVnd: 100000 },
    ];
    const places = [...catalog.places(), workshop, freeView];
    const menu = [...places.flatMap((p) => catalog.menu(p.id)), ...items];
    const mixed = new InMemoryPlaceCatalog(places, menu, { placeIds: [], minutes: [] });

    const entries = [];
    for (const place of ['p001', 'p059', 'p150', 'p128']) {
      const result = (await resultOf(getMenuTool(mixed), { place })) as { entry: string };
      entries.push([place, result.entry]);
    }

    expect(entries).toEqual([
      ['p001', 'ticket'],
      ['p059', 'any-item'],
      ['p150', 'any-item'],
      ['p128', 'any-item'],
    ]);
  });

  it('tells the model every member has an item at every stop, and never that nothing will do', () => {
    expect(tool.description).toContain('Every member has at least one item at every stop.');
    expect(tool.description).not.toMatch(/"none"|nothing/);
  });
});
