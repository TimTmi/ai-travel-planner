import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  FIXTURE_DATA_DIR,
  fixtureCatalog,
  fixtureDataWithMatrix,
} from '../../test/helpers/fixture';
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

describe('loadCatalog image filtering (docs/contract/places.md §2)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fixture-images-'));
  for (const file of ['menu_items.json', 'travel_time_matrix.json']) {
    copyFileSync(join(FIXTURE_DATA_DIR, file), join(dir, file));
  }
  const rawPlaces = JSON.parse(
    readFileSync(join(FIXTURE_DATA_DIR, 'places.json'), 'utf8'),
  ) as Record<string, unknown>[];
  rawPlaces[0]!['images'] = [
    {
      file: 'images/p001_1.jpg',
      author: 'Prenn',
      license: 'CC BY-SA 3.0',
      license_url: 'https://creativecommons.org/licenses/by-sa/3.0',
      page: 'https://commons.wikimedia.org/wiki/File:War_Remnants_Museum,_HCMC,_front.JPG',
    },
    {
      file: 'images/p001_pd.jpg',
      author: 'Archive',
      license: 'Public domain',
      license_url: null,
      page: 'https://commons.wikimedia.org/wiki/File:Old_Saigon.jpg',
    },
    {
      file: 'images/p001_unknown.jpg',
      author: 'Official',
      license: 'chưa rõ — ảnh từ nguồn chính thức, cần xin phép trước khi public',
      license_url: null,
      page: 'https://commons.wikimedia.org/wiki/File:Unknown_License.jpg',
    },
    {
      file: 'images/p001_bing.jpg',
      author: 'Web',
      license: 'chưa rõ — ảnh lấy từ web (qua Bing Images)',
      license_url: null,
      page: 'https://example.com/photo.jpg',
    },
    {
      file: 'images/p001_flickr.jpg',
      author: 'FlickrUser',
      license: 'CC BY-SA 2.0',
      license_url: 'https://creativecommons.org/licenses/by-sa/2.0',
      page: 'https://www.flickr.com/photos/example/12345/',
    },
  ];
  writeFileSync(join(dir, 'places.json'), JSON.stringify(rawPlaces));

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps only Wikimedia Commons photos with known licences and drops unknown-licence or non-Commons entries', () => {
    const catalog = loadCatalog(dir);
    const images = catalog.get('p001')?.images ?? [];
    expect(images).toEqual([
      {
        url: 'https://commons.wikimedia.org/wiki/Special:FilePath/War_Remnants_Museum,_HCMC,_front.JPG?width=800',
        author: 'Prenn',
        license: 'CC BY-SA 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
        page: 'https://commons.wikimedia.org/wiki/File:War_Remnants_Museum,_HCMC,_front.JPG',
      },
      {
        url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Old_Saigon.jpg?width=800',
        author: 'Archive',
        license: 'Public domain',
        licenseUrl: null,
        page: 'https://commons.wikimedia.org/wiki/File:Old_Saigon.jpg',
      },
    ]);
    // Places without an images field in fixture default to [].
    expect(catalog.get('p002')?.images).toEqual([]);
  });
});
