import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../helpers/fixture';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/places.md. Section numbers below refer to that file.
// Every expected value is written out from the contract, not imported from src/, so a change in the
// code that breaks the contract fails here.

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  validation: { status: 400, title: 'Invalid request' },
  'not-found': { status: 404, title: 'Not found' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const ANY_STRING: unknown = expect.any(String);
const ANY_NUMBER: unknown = expect.any(Number);
const ANY_MENU_KIND: unknown = expect.stringMatching(/^(ticket|food|drink|service)$/);

function bodyOf(res: request.Response): Record<string, unknown> {
  expect(typeof res.body).toBe('object');
  expect(res.body).not.toBeNull();
  return res.body as Record<string, unknown>;
}

function expectProblem(res: request.Response, slug: ProblemSlug): Record<string, unknown> {
  const { status, title } = PROBLEMS[slug];
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json(;|$)/);

  const body = bodyOf(res);
  expect(body['type']).toBe(`${PROBLEM_BASE}${slug}`);
  expect(body['title']).toBe(title);
  expect(body['status']).toBe(status);
  expect(typeof body['detail']).toBe('string');
  expect(body['detail']).not.toBe('');

  if (slug === 'validation') {
    const errors = body['errors'];
    expect(Array.isArray(errors)).toBe(true);
    expect((errors as unknown[]).length).toBeGreaterThan(0);
    for (const entry of errors as unknown[]) {
      expect(entry).toEqual({ pointer: '', detail: ANY_STRING });
    }
  } else {
    expect(body).not.toHaveProperty('errors');
  }
  return body;
}

interface PlaceSummaryLike {
  id: string;
  name: string;
  nameEn: string | null;
  category: string;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  indoorOutdoor: string;
  ticketPriceVnd: number;
  priceLevel: number;
  typicalDurationMin: number;
  openingHours: Record<string, [string, string][]>;
  interests: string[];
  isCandidate: boolean;
}

describe('Places API on published data/ (docs/contract/places.md)', () => {
  let harness: TestAppHarness;
  let aliceToken: string;

  beforeAll(async () => {
    harness = await createTestApp();
    aliceToken = await harness.auth.signToken({ sub: ALICE });
  });

  afterAll(async () => {
    await harness?.close();
  });

  describe('section 1 & 3: GET /v1/places', () => {
    it('is public read-only, returns all 150 places sorted by id asc with PlaceSummary shape and dynamic filters', async () => {
      const res = await request(harness.app.getHttpServer()).get('/v1/places');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);

      const body = bodyOf(res);
      const places = body['places'] as PlaceSummaryLike[];
      expect(Array.isArray(places)).toBe(true);
      expect(places).toHaveLength(150);

      const ids = places.map((p) => p.id);
      expect(ids).toEqual([...ids].sort());
      expect(ids[0]).toBe('p001');
      expect(ids[149]).toBe('p150');

      const p001 = places[0] as unknown as Record<string, unknown>;
      expect(p001).toMatchObject({
        id: 'p001',
        category: 'museum',
        district: 'Quận 3',
        indoorOutdoor: 'indoor',
        ticketPriceVnd: 60000,
        priceLevel: 2,
        isCandidate: true,
      });
      expect(p001['openingHours']).toMatchObject({
        mon: [['07:30', '17:30']],
        sun: [['07:30', '17:30']],
      });
      // Detail-only fields stay off PlaceSummary.
      expect(p001).not.toHaveProperty('menu');
      expect(p001).not.toHaveProperty('description');
      expect(p001).not.toHaveProperty('images');
      expect(p001).not.toHaveProperty('sources');
      expect(p001).not.toHaveProperty('openingHoursNote');

      const filters = body['filters'] as {
        categories: { value: string; labelVi: string }[];
        districts: string[];
        priceLevels: number[];
      };
      expect(filters.categories.length).toBeGreaterThanOrEqual(10);
      expect(filters.categories).toContainEqual({ value: 'museum', labelVi: 'Bảo tàng' });
      expect(filters.districts).toContain('Quận 1');
      expect(filters.districts).toContain('Quận 3');
      expect(filters.priceLevels).toEqual([1, 2, 3, 4]);
    });

    it('works identically when signed in with a Bearer token', async () => {
      const res = await request(harness.app.getHttpServer())
        .get('/v1/places?category=museum')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(res.status).toBe(200);
      const places = bodyOf(res)['places'] as PlaceSummaryLike[];
      expect(places.length).toBeGreaterThan(0);
      expect(places.every((p) => p.category === 'museum')).toBe(true);
    });

    it('filters by category, district, priceLevel combined with AND, and returns [] for an unknown district', async () => {
      const res = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'museum', district: 'Quận 3', priceLevel: '2' });
      expect(res.status).toBe(200);

      const places = bodyOf(res)['places'] as PlaceSummaryLike[];
      expect(places.length).toBeGreaterThan(0);
      expect(places.map((p) => p.id)).toContain('p001');
      for (const place of places) {
        expect(place.category).toBe('museum');
        expect(place.district).toBe('Quận 3');
        expect(place.priceLevel).toBe(2);
      }

      const empty = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ district: 'Quận Không Tồn Tại' });
      expect(empty.status).toBe(200);
      expect(bodyOf(empty)['places']).toEqual([]);
    });

    it('handles openAt with midday breaks, closed weekdays, and past-midnight 26:00 periods', async () => {
      // p002: closed Mon, open Tue 08:00-11:30 & 13:00-17:00
      const monMorning = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'museum', district: 'Quận 1', openAt: 'mon-10:00' });
      expect(monMorning.status).toBe(200);
      expect((bodyOf(monMorning)['places'] as PlaceSummaryLike[]).map((p) => p.id)).not.toContain(
        'p002',
      );

      const tueMorning = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'museum', district: 'Quận 1', openAt: 'tue-10:00' });
      expect(tueMorning.status).toBe(200);
      expect((bodyOf(tueMorning)['places'] as PlaceSummaryLike[]).map((p) => p.id)).toContain(
        'p002',
      );

      const tueBreak = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'museum', district: 'Quận 1', openAt: 'tue-12:00' });
      expect(tueBreak.status).toBe(200);
      expect((bodyOf(tueBreak)['places'] as PlaceSummaryLike[]).map((p) => p.id)).not.toContain(
        'p002',
      );

      const tueAfternoon = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'museum', district: 'Quận 1', openAt: 'tue-14:00' });
      expect(tueAfternoon.status).toBe(200);
      expect((bodyOf(tueAfternoon)['places'] as PlaceSummaryLike[]).map((p) => p.id)).toContain(
        'p002',
      );

      // p098: open Sat 14:00-26:00 -> open at Sun 01:00
      const sunAfterMidnight = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ openAt: 'sun-01:00' });
      expect(sunAfterMidnight.status).toBe(200);
      expect((bodyOf(sunAfterMidnight)['places'] as PlaceSummaryLike[]).map((p) => p.id)).toContain(
        'p098',
      );
    });

    it('rejects invalid category, priceLevel, district, and openAt (including >= 24:00) with 400 validation', async () => {
      const badCategory = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'spaceship' });
      expectProblem(badCategory, 'validation');

      for (const badPrice of ['0', '5', '2.5', 'cheap', '']) {
        const res = await request(harness.app.getHttpServer())
          .get('/v1/places')
          .query({ priceLevel: badPrice });
        expectProblem(res, 'validation');
      }

      const emptyDistrict = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ district: '' });
      expectProblem(emptyDistrict, 'validation');

      // Contract enforces 00:00..23:59 even though domain parseClock accepts up to 47:59.
      for (const badOpenAt of ['sat-24:00', 'sat-25:00', 'sat-9:00', 'funday-10:00', '14:30', '']) {
        const res = await request(harness.app.getHttpServer())
          .get('/v1/places')
          .query({ openAt: badOpenAt });
        expectProblem(res, 'validation');
      }

      // Multiple broken query params report one entry per broken parameter.
      const multiple = await request(harness.app.getHttpServer())
        .get('/v1/places')
        .query({ category: 'bad', priceLevel: '9', openAt: 'sat-25:00' });
      const body = expectProblem(multiple, 'validation');
      expect((body['errors'] as unknown[]).length).toBe(3);
    });
  });

  describe('section 4: GET /v1/places/{id}', () => {
    it('returns full PlaceDetail including description, openingHoursNote, sources, and menu', async () => {
      const res = await request(harness.app.getHttpServer()).get('/v1/places/p001');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);

      const body = bodyOf(res);
      expect(body).toMatchObject({
        id: 'p001',
        category: 'museum',
        district: 'Quận 3',
        ticketPriceVnd: 60000,
        priceLevel: 2,
        isCandidate: true,
      });
      expect(typeof body['description']).toBe('string');
      expect((body['description'] as string).length).toBeGreaterThan(0);
      expect(
        body['openingHoursNote'] === null || typeof body['openingHoursNote'] === 'string',
      ).toBe(true);
      expect(Array.isArray(body['sources'])).toBe(true);
      expect((body['sources'] as unknown[]).length).toBeGreaterThan(0);

      const images = body['images'] as Record<string, unknown>[];
      expect(Array.isArray(images)).toBe(true);
      expect(images.length).toBeGreaterThan(0);
      for (const img of images) {
        expect(typeof img['url']).toBe('string');
        expect(img['url']).toMatch(
          /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/.+\?width=800$/,
        );
        expect(typeof img['author']).toBe('string');
        expect((img['author'] as string).length).toBeGreaterThan(0);
        expect(typeof img['license']).toBe('string');
        expect(img['license']).not.toMatch(/chưa rõ|unknown/i);
        expect(img['licenseUrl'] === null || typeof img['licenseUrl'] === 'string').toBe(true);
        expect(img['page']).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:.+$/);
      }

      const menu = body['menu'] as Record<string, unknown>[];
      expect(Array.isArray(menu)).toBe(true);
      expect(menu.length).toBeGreaterThan(0);
      for (const item of menu) {
        expect(item).toEqual({
          id: ANY_STRING,
          name: ANY_STRING,
          kind: ANY_MENU_KIND,
          priceVnd: ANY_NUMBER,
        });
        expect(item).not.toHaveProperty('placeId');
      }
    });

    it('never exposes unknown-licence photos (e.g. p006 returns empty images)', async () => {
      const res = await request(harness.app.getHttpServer()).get('/v1/places/p006');
      expect(res.status).toBe(200);
      expect(bodyOf(res)['images']).toEqual([]);
    });

    it('matches id case-sensitively and returns 404 not-found for missing ids', async () => {
      expectProblem(await request(harness.app.getHttpServer()).get('/v1/places/P001'), 'not-found');
      expectProblem(await request(harness.app.getHttpServer()).get('/v1/places/p999'), 'not-found');
    });
  });
});

describe('Places API candidate rule on fixture catalog (docs/contract/places.md §2)', () => {
  let harness: TestAppHarness;

  beforeAll(async () => {
    harness = await createTestApp({ catalog: fixtureCatalog() });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('serves places with no hours (p901) or no menu (p902) with isCandidate: false', async () => {
    const res = await request(harness.app.getHttpServer()).get('/v1/places');
    expect(res.status).toBe(200);

    const places = bodyOf(res)['places'] as PlaceSummaryLike[];
    const byId = new Map(places.map((p) => [p.id, p]));

    expect(byId.get('p001')?.isCandidate).toBe(true);
    expect(byId.get('p901')?.isCandidate).toBe(false);
    expect(byId.get('p902')?.isCandidate).toBe(false);

    const detail901 = await request(harness.app.getHttpServer()).get('/v1/places/p901');
    expect(detail901.status).toBe(200);
    expect(bodyOf(detail901)['isCandidate']).toBe(false);

    const detail902 = await request(harness.app.getHttpServer()).get('/v1/places/p902');
    expect(detail902.status).toBe(200);
    expect(bodyOf(detail902)['isCandidate']).toBe(false);
    expect(bodyOf(detail902)['menu']).toEqual([]);
  });
});
