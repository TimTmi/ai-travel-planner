import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/your-places.md. Every expected status, slug, and shape
// is written from the contract, not imported from src/.

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  'invalid-json': { status: 400, title: 'Malformed JSON' },
  validation: { status: 400, title: 'Invalid request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  'not-found': { status: 404, title: 'Not found' },
  'check-in-required': { status: 409, title: 'Check-in required' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '9b1d4e72-3c5a-4f8e-a2d1-6b0e8c4a9f12';
const ANY_STRING: unknown = expect.any(String);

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

  if (slug === 'unauthenticated') {
    expect(res.headers['www-authenticate']).toMatch(/^Bearer/);
  }
  if (slug === 'validation') {
    const errors = body['errors'];
    expect(Array.isArray(errors)).toBe(true);
    expect((errors as unknown[]).length).toBeGreaterThan(0);
  } else {
    expect(body).not.toHaveProperty('errors');
  }

  return body;
}

describe('Your Places API (docs/contract/your-places.md)', () => {
  let harness: TestAppHarness;
  let aliceToken: string;
  let bobToken: string;

  beforeAll(async () => {
    harness = await createTestApp();
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
  });

  afterAll(async () => {
    if (harness) {
      await harness.prisma.review.deleteMany({ where: { userId: { in: [ALICE, BOB] } } });
      await harness.prisma.checkIn.deleteMany({ where: { userId: { in: [ALICE, BOB] } } });
      await harness.prisma.wantToGo.deleteMany({ where: { userId: { in: [ALICE, BOB] } } });
      await harness.prisma.user.deleteMany({ where: { id: { in: [ALICE, BOB] } } });
      await harness.close();
    }
  });

  beforeEach(async () => {
    await harness.prisma.review.deleteMany({
      where: { OR: [{ userId: { in: [ALICE, BOB] } }, { placeId: 'p003' }] },
    });
    await harness.prisma.checkIn.deleteMany({ where: { userId: { in: [ALICE, BOB] } } });
    await harness.prisma.wantToGo.deleteMany({ where: { userId: { in: [ALICE, BOB] } } });
    await harness.prisma.user.deleteMany({ where: { id: { in: [ALICE, BOB] } } });
  });

  describe('section 1 & 3: authentication and privacy isolation', () => {
    it('rejects unauthenticated requests on all personal write and read endpoints with 401', async () => {
      const server = harness.app.getHttpServer();
      expectProblem(await request(server).get('/v1/me/places'), 'unauthenticated');
      expectProblem(await request(server).put('/v1/me/want-to-go/p001'), 'unauthenticated');
      expectProblem(await request(server).delete('/v1/me/want-to-go/p001'), 'unauthenticated');
      expectProblem(await request(server).post('/v1/places/p001/check-in'), 'unauthenticated');
      expectProblem(
        await request(server).post('/v1/places/p001/review').send({ stars: 5 }),
        'unauthenticated',
      );
    });

    it('keeps want-to-go lists and check-ins strictly private per user', async () => {
      const server = harness.app.getHttpServer();
      await request(server)
        .put('/v1/me/want-to-go/p001')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      await request(server)
        .post('/v1/places/p002/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);

      const alicePlaces = await request(server)
        .get('/v1/me/places')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect((bodyOf(alicePlaces)['wantToGo'] as unknown[]).length).toBe(1);
      expect((bodyOf(alicePlaces)['checkIns'] as unknown[]).length).toBe(1);

      const bobPlaces = await request(server)
        .get('/v1/me/places')
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(200);
      expect(bodyOf(bobPlaces)).toEqual({ wantToGo: [], checkIns: [], reviews: [] });
    });
  });

  describe('section 4 & 5: want-to-go list', () => {
    it('returns 404 not-found for unknown or wrong-case place ids', async () => {
      const server = harness.app.getHttpServer();
      expectProblem(
        await request(server)
          .put('/v1/me/want-to-go/p999')
          .set('Authorization', `Bearer ${aliceToken}`),
        'not-found',
      );
      expectProblem(
        await request(server)
          .put('/v1/me/want-to-go/P001')
          .set('Authorization', `Bearer ${aliceToken}`),
        'not-found',
      );
      expectProblem(
        await request(server)
          .delete('/v1/me/want-to-go/p999')
          .set('Authorization', `Bearer ${aliceToken}`),
        'not-found',
      );
    });

    it('adds and removes want-to-go idempotently and enriches GET /v1/me/places with PlaceRef', async () => {
      const server = harness.app.getHttpServer();

      const first = await request(server)
        .put('/v1/me/want-to-go/p001')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect(bodyOf(first)).toEqual({ placeId: 'p001', createdAt: ANY_STRING });

      // Idempotent repeat keeps the same record.
      const second = await request(server)
        .put('/v1/me/want-to-go/p001')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect(bodyOf(second)['createdAt']).toBe(bodyOf(first)['createdAt']);

      const list = await request(server)
        .get('/v1/me/places')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      const wantToGo = bodyOf(list)['wantToGo'] as Record<string, unknown>[];
      expect(wantToGo).toHaveLength(1);
      expect(wantToGo[0]?.['place']).toMatchObject({
        placeId: 'p001',
        category: 'museum',
        district: 'Quận 3',
      });

      await request(server)
        .delete('/v1/me/want-to-go/p001')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(204);
      // Idempotent repeat delete still returns 204.
      await request(server)
        .delete('/v1/me/want-to-go/p001')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(204);

      const afterDelete = await request(server)
        .get('/v1/me/places')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect(bodyOf(afterDelete)['wantToGo']).toEqual([]);
    });
  });

  describe('section 6: check-ins', () => {
    it('records check-ins with server timestamp and returns 404 for unknown place ids', async () => {
      const server = harness.app.getHttpServer();
      expectProblem(
        await request(server)
          .post('/v1/places/p999/check-in')
          .set('Authorization', `Bearer ${aliceToken}`),
        'not-found',
      );

      const res = await request(server)
        .post('/v1/places/p001/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);
      expect(bodyOf(res)).toEqual({
        id: ANY_STRING,
        placeId: 'p001',
        checkedInAt: ANY_STRING,
      });

      const list = await request(server)
        .get('/v1/me/places')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      const checkIns = bodyOf(list)['checkIns'] as Record<string, unknown>[];
      expect(checkIns).toHaveLength(1);
      expect(checkIns[0]?.['place']).toMatchObject({
        placeId: 'p001',
        lat: 10.7795,
        lon: 106.692,
      });
    });
  });

  describe('section 7 & 8: check-in-gated reviews (rule P2)', () => {
    it('refuses a review without a prior check-in with 409 check-in-required before reading the body', async () => {
      const server = harness.app.getHttpServer();

      // Even with a valid payload, no check-in => 409.
      expectProblem(
        await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .send({ stars: 5, text: 'Tuyệt vời' }),
        'check-in-required',
      );

      // Even with malformed JSON, 409 check-in-required fires before body parsing.
      expectProblem(
        await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .set('Content-Type', 'application/json')
          .send('{broken'),
        'check-in-required',
      );

      // Bob checking in at p001 does NOT unlock review for Alice.
      await request(server)
        .post('/v1/places/p001/check-in')
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(201);
      expectProblem(
        await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .send({ stars: 4 }),
        'check-in-required',
      );

      // Alice checking in at p002 does NOT unlock review for p001.
      await request(server)
        .post('/v1/places/p002/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);
      expectProblem(
        await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .send({ stars: 4 }),
        'check-in-required',
      );
    });

    it('validates stars (integer 1..5) and text (<= 1000 chars) after check-in', async () => {
      const server = harness.app.getHttpServer();
      await request(server)
        .post('/v1/places/p001/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);

      expectProblem(
        await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .set('Content-Type', 'application/json')
          .send('{broken'),
        'invalid-json',
      );

      for (const badStars of [0, 6, -1, 3.5, '5', null, undefined]) {
        const res = await request(server)
          .post('/v1/places/p001/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .send({ stars: badStars, text: 'ok' });
        const body = expectProblem(res, 'validation');
        expect(body['errors']).toContainEqual({ pointer: '/stars', detail: ANY_STRING });
      }

      const tooLong = await request(server)
        .post('/v1/places/p001/review')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ stars: 5, text: 'a'.repeat(1001) });
      const longBody = expectProblem(tooLong, 'validation');
      expect(longBody['errors']).toContainEqual({ pointer: '/text', detail: ANY_STRING });
    });

    it('accepts a review after check-in, updates in place, and serves public reviews without PII', async () => {
      const server = harness.app.getHttpServer();

      // Empty review list is public and returns averageStars: null.
      const emptyRes = await request(server).get('/v1/places/p003/reviews').expect(200);
      expect(bodyOf(emptyRes)).toEqual({
        placeId: 'p003',
        averageStars: null,
        count: 0,
        reviews: [],
      });

      // Unknown place returns 404.
      expectProblem(await request(server).get('/v1/places/p999/reviews'), 'not-found');
      expectProblem(
        await request(server)
          .post('/v1/places/p999/review')
          .set('Authorization', `Bearer ${aliceToken}`)
          .send({ stars: 5 }),
        'not-found',
      );

      // Both Alice and Bob check in and submit reviews.
      await request(server)
        .post('/v1/places/p003/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);
      await request(server)
        .post('/v1/places/p003/check-in')
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(201);

      const aliceReview = await request(server)
        .post('/v1/places/p003/review')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ stars: 4, text: '  Rất đáng đi!  ' })
        .expect(201);
      expect(bodyOf(aliceReview)).toMatchObject({
        placeId: 'p003',
        stars: 4,
        text: 'Rất đáng đi!',
      });

      // Updating Alice's review keeps one review in place with the same id.
      const updated = await request(server)
        .post('/v1/places/p003/review')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ stars: 5, text: 'Cập nhật 5 sao!' })
        .expect(201);
      expect(bodyOf(updated)['id']).toBe(bodyOf(aliceReview)['id']);
      expect(bodyOf(updated)['stars']).toBe(5);

      await request(server)
        .post('/v1/places/p003/review')
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ stars: 4, text: 'Không gian rộng.' })
        .expect(201);

      // Public anonymous GET exposes no userId/email and computes averageStars = 4.5.
      const anonList = await request(server).get('/v1/places/p003/reviews').expect(200);
      const anonBody = bodyOf(anonList);
      expect(anonBody['count']).toBe(2);
      expect(anonBody['averageStars']).toBe(4.5);
      const anonReviews = anonBody['reviews'] as Record<string, unknown>[];
      for (const r of anonReviews) {
        expect(r).not.toHaveProperty('userId');
        expect(r['isMine']).toBe(false);
        expect(r['authorLabel']).toBe('Thành viên');
      }

      // Signed-in Alice sees isMine: true on her own review only.
      const aliceList = await request(server)
        .get('/v1/places/p003/reviews')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      const aliceReviews = bodyOf(aliceList)['reviews'] as Record<string, unknown>[];
      expect(aliceReviews.filter((r) => r['isMine'] === true)).toHaveLength(1);
      expect(aliceReviews.find((r) => r['isMine'] === true)?.['authorLabel']).toBe('Bạn');

      // Invalid Bearer header on public GET falls back cleanly to anonymous (200, never 401).
      const badAuthList = await request(server)
        .get('/v1/places/p003/reviews')
        .set('Authorization', 'Bearer invalid-token')
        .expect(200);
      expect(bodyOf(badAuthList)['count']).toBe(2);
    });

    it('uses trimmed users.display_name for authorLabel when set and falls back when unset', async () => {
      const server = harness.app.getHttpServer();

      await request(server)
        .put('/v1/me/profile')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ interests: ['history'], displayName: '  Minh Anh  ' })
        .expect(200);

      await request(server)
        .post('/v1/places/p003/check-in')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(201);
      await request(server)
        .post('/v1/places/p003/check-in')
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(201);

      await request(server)
        .post('/v1/places/p003/review')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ stars: 5, text: 'Rất đáng ghé!' })
        .expect(201);
      await request(server)
        .post('/v1/places/p003/review')
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ stars: 4, text: 'Không gian thoáng.' })
        .expect(201);

      // Anonymous caller sees Alice's displayName and Bob's fallback "Thành viên" (no userId/email).
      const anonList = await request(server).get('/v1/places/p003/reviews').expect(200);
      const anonReviews = bodyOf(anonList)['reviews'] as Record<string, unknown>[];
      expect(anonReviews).toHaveLength(2);
      const anonAlice = anonReviews.find((r) => r['text'] === 'Rất đáng ghé!');
      const anonBob = anonReviews.find((r) => r['text'] === 'Không gian thoáng.');
      expect(anonAlice?.['authorLabel']).toBe('Minh Anh');
      expect(anonAlice).not.toHaveProperty('userId');
      expect(anonBob?.['authorLabel']).toBe('Thành viên');

      // Signed-in Alice sees her own displayName with isMine: true; Bob (unset) sees "Bạn" on his own.
      const aliceList = await request(server)
        .get('/v1/places/p003/reviews')
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      const aliceReviews = bodyOf(aliceList)['reviews'] as Record<string, unknown>[];
      expect(aliceReviews.find((r) => r['isMine'] === true)?.['authorLabel']).toBe('Minh Anh');

      const bobList = await request(server)
        .get('/v1/places/p003/reviews')
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(200);
      const bobReviews = bodyOf(bobList)['reviews'] as Record<string, unknown>[];
      expect(bobReviews.find((r) => r['isMine'] === true)?.['authorLabel']).toBe('Bạn');
      expect(bobReviews.find((r) => r['isMine'] === false)?.['authorLabel']).toBe('Minh Anh');
    });
  });
});
