import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';

describe('loadCatalog on the fixture', () => {
  const catalog = fixtureCatalog();

  it('maps the published fields onto our names', () => {
    const p001 = catalog.get('p001');
    expect(p001).toMatchObject({
      nameEn: 'War Remnants Museum',
      indoorOutdoor: 'indoor',
      ticketPriceVnd: 60000,
      priceLevel: 2,
    });
    expect(p001?.openingHours.mon).toEqual([{ opens: 450, closes: 1050 }]);
    expect(catalog.item('p001-m1')).toEqual({
      id: 'p001-m1',
      placeId: 'p001',
      name: 'Vé thông thường (người lớn)',
      kind: 'ticket',
      priceVnd: 60000,
    });
  });

  it('keeps a midday break as two periods and a closed day as none', () => {
    const p002 = catalog.get('p002');
    expect(p002?.openingHours.tue).toEqual([
      { opens: 480, closes: 690 },
      { opens: 780, closes: 1020 },
    ]);
    expect(p002?.openingHours.mon).toEqual([]);
  });

  it('keeps a closing time past midnight on the opening day', () => {
    expect(catalog.get('p098')?.openingHours.sat).toEqual([{ opens: 840, closes: 1560 }]);
  });

  it('looks travel time up by direction through place_ids', () => {
    expect(catalog.travelMinutes('p001', 'p098')).toBe(11);
    expect(catalog.travelMinutes('p098', 'p001')).toBe(9);
    expect(catalog.travelMinutes('p001', 'p404')).toBeUndefined();
  });

  it('never makes a place with no hours or no menu item a candidate', () => {
    const notCandidates = catalog
      .places()
      .filter((p) => !catalog.isCandidate(p))
      .map((p) => p.id);
    expect(notCandidates).toEqual(['p901', 'p902']);
  });
});
