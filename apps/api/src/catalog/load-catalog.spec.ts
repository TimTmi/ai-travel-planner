import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fixtureCatalog, fixtureDataWithMatrix } from '../../test/helpers/fixture';
import { loadCatalog } from './load-catalog';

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

// eval/README.md, "Travel times": `null` means no known route, and eval.mjs takes any minutes >= 0.
// A matrix the eval accepts must load, or every request of a run on it would be MISSING_PLAN.
describe('loadCatalog on a travel matrix with no route and minutes that are not whole', () => {
  const dir = fixtureDataWithMatrix((set) => {
    set('p001', 'p098', null);
    set('p098', 'p001', 12.5);
    set('p001', 'p001', null);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('is data eval.mjs accepts', () => {
    const checked = spawnSync(
      process.execPath,
      [resolve(__dirname, '../../../../eval/eval.mjs'), '--data', dir, '--check-data'],
      { encoding: 'utf8' },
    );
    expect(checked.stdout).toContain('PASS');
    expect(checked.status).toBe(0);
  });

  it('loads it, with no travel time for a null leg and the minutes as given for the others', () => {
    const catalog = loadCatalog(dir);
    expect(catalog.travelMinutes('p001', 'p098')).toBeUndefined();
    expect(catalog.travelMinutes('p098', 'p001')).toBe(12.5);
    expect(catalog.travelMinutes('p001', 'p001')).toBeUndefined();
  });
});
