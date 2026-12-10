import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import { errorOf, itBehavesAsATool, resultOf } from '../../../test/helpers/tool-harness';
import { getMenuTool } from './get-menu';

const catalog = fixtureCatalog();
const tool = getMenuTool(catalog);

describe('get_menu', () => {
  itBehavesAsATool(() => getMenuTool(catalog), {
    name: 'get_menu',
    valid: { placeIds: ['p001', 'p128'] },
    invalid: { args: { placeIds: 'p001' }, field: 'placeIds' },
    catalog,
  });

  it('gives each place’s items, in the order asked, with id, name, kind and price only', async () => {
    expect(await resultOf(tool, { placeIds: ['p016', 'p001'] })).toEqual({
      menus: [
        {
          placeId: 'p016',
          items: [
            {
              itemId: 'p016-m1',
              name: 'Ngắm/chụp ảnh mặt ngoài (miễn phí)',
              kind: 'ticket',
              priceVnd: 0,
            },
          ],
        },
        {
          // Ticketed at 60,000 VND: the ticket is one of the items, never a price of its own.
          placeId: 'p001',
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
        },
      ],
    });
  });

  it('gives a menu of several items, and a place asked for twice once', async () => {
    const result = (await resultOf(tool, { placeIds: ['p128', 'p128'] })) as {
      menus: { placeId: string; items: { itemId: string }[] }[];
    };
    expect(result.menus.map((m) => m.placeId)).toEqual(['p128']);
    expect(result.menus[0]?.items.map((i) => i.itemId)).toEqual([
      'p128-m1',
      'p128-m2',
      'p128-m3',
      'p128-m4',
      'p128-m5',
    ]);
  });

  it('refuses the whole call when any id is unknown, naming each, non-candidates included', async () => {
    expect(await errorOf(tool, { placeIds: ['p001', 'p999', 'p901', 'p902', 'p999'] })).toBe(
      'unknown place ids: p999, p901, p902; use ids from search_places',
    );
  });

  it('takes 1 to 12 place ids', async () => {
    const thirteen = Array.from({ length: 13 }, () => 'p001');
    expect(await errorOf(tool, { placeIds: [] })).toMatch(/^invalid arguments: placeIds: /);
    expect(await errorOf(tool, { placeIds: thirteen })).toMatch(/^invalid arguments: placeIds: /);
    expect(await resultOf(tool, { placeIds: thirteen.slice(1) })).toMatchObject({
      menus: [{ placeId: 'p001' }],
    });
  });
});
