import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/posts.md (brief 4.9, rule P3).

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  'invalid-json': { status: 400, title: 'Malformed JSON' },
  validation: { status: 400, title: 'Invalid request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  forbidden: { status: 403, title: 'Forbidden' },
  'not-found': { status: 404, title: 'Not found' },
  'post-not-pending': { status: 409, title: 'Post is not pending review' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

const MEMBER_USER = '11111111-2222-4333-8444-555555555501';
const BUSINESS_USER = '11111111-2222-4333-8444-555555555502';
const ADMIN_USER = '11111111-2222-4333-8444-555555555503';
const OTHER_MEMBER = '11111111-2222-4333-8444-555555555504';
const ALL_TEST_USERS = [MEMBER_USER, BUSINESS_USER, ADMIN_USER, OTHER_MEMBER];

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
    expect(Array.isArray(body['errors'])).toBe(true);
    expect((body['errors'] as unknown[]).length).toBeGreaterThan(0);
  } else {
    expect(body).not.toHaveProperty('errors');
  }

  return body;
}

describe('Posts API (docs/contract/posts.md)', () => {
  let harness: TestAppHarness;
  let memberToken: string;
  let businessToken: string;
  let adminToken: string;
  let otherToken: string;

  async function cleanUsers() {
    await harness.prisma.postComment.deleteMany({
      where: { authorId: { in: ALL_TEST_USERS } },
    });
    await harness.prisma.postLike.deleteMany({
      where: { userId: { in: ALL_TEST_USERS } },
    });
    await harness.prisma.post.deleteMany({
      where: { authorId: { in: ALL_TEST_USERS } },
    });
    await harness.prisma.user.deleteMany({
      where: { id: { in: ALL_TEST_USERS } },
    });
  }

  beforeAll(async () => {
    harness = await createTestApp();
    memberToken = await harness.auth.signToken({ sub: MEMBER_USER });
    businessToken = await harness.auth.signToken({ sub: BUSINESS_USER });
    adminToken = await harness.auth.signToken({ sub: ADMIN_USER });
    otherToken = await harness.auth.signToken({ sub: OTHER_MEMBER });
  });

  afterAll(async () => {
    if (harness) {
      await cleanUsers();
      await harness.close();
    }
  });

  beforeEach(async () => {
    await cleanUsers();
    await harness.prisma.user.createMany({
      data: [
        { id: MEMBER_USER, role: 'MEMBER', displayName: 'Minh' },
        { id: BUSINESS_USER, role: 'BUSINESS', displayName: 'Saigon Roastery' },
        { id: ADMIN_USER, role: 'ADMIN', displayName: 'Admin' },
        { id: OTHER_MEMBER, role: 'MEMBER', displayName: null },
      ],
    });
  });

  describe('section 1 & 5: authentication and role enforcement', () => {
    it('rejects unauthenticated requests on all protected endpoints with 401', async () => {
      const server = harness.app.getHttpServer();
      const fakeId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      expectProblem(await request(server).get('/v1/me/posts'), 'unauthenticated');
      expectProblem(
        await request(server).post('/v1/posts').send({ kind: 'MOMENT', text: 'Hi' }),
        'unauthenticated',
      );
      expectProblem(await request(server).get('/v1/admin/posts'), 'unauthenticated');
      expectProblem(
        await request(server)
          .post(`/v1/admin/posts/${fakeId}/decision`)
          .send({ decision: 'APPROVED' }),
        'unauthenticated',
      );
      expectProblem(await request(server).put(`/v1/posts/${fakeId}/like`), 'unauthenticated');
      expectProblem(await request(server).delete(`/v1/posts/${fakeId}/like`), 'unauthenticated');
      expectProblem(
        await request(server).post(`/v1/posts/${fakeId}/comments`).send({ text: 'Nice' }),
        'unauthenticated',
      );
    });

    it('forbids MEMBER and ADMIN from creating PROMO posts with 403', async () => {
      const server = harness.app.getHttpServer();
      expectProblem(
        await request(server)
          .post('/v1/posts')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ kind: 'PROMO', text: 'Giảm giá 50%' }),
        'forbidden',
      );
      expectProblem(
        await request(server)
          .post('/v1/posts')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ kind: 'PROMO', text: 'Quảng cáo từ admin' }),
        'forbidden',
      );
    });

    it('publishes MOMENT posts immediately with optional catalog place and validates invalid fields', async () => {
      const server = harness.app.getHttpServer();

      // Validation errors
      expectProblem(
        await request(server)
          .post('/v1/posts')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ kind: 'INVALID', text: '' }),
        'validation',
      );
      expectProblem(
        await request(server)
          .post('/v1/posts')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ kind: 'MOMENT', text: 'Valid text', placeId: 'p999' }),
        'validation',
      );

      // Valid MOMENT with place p001
      const created = await request(server)
        .post('/v1/posts')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ kind: 'MOMENT', text: '  Đi bảo tàng sáng Chủ nhật!  ', placeId: 'p001' })
        .expect(201);

      const post = bodyOf(created);
      expect(post).toMatchObject({
        kind: 'MOMENT',
        status: 'PUBLISHED',
        text: 'Đi bảo tàng sáng Chủ nhật!',
        placeId: 'p001',
        authorLabel: 'Minh',
        authorRole: 'MEMBER',
        isMine: true,
        likeCount: 0,
        commentCount: 0,
        likedByMe: false,
      });
      expect(post).not.toHaveProperty('authorId');
      expect(post['place']).toMatchObject({ placeId: 'p001', district: 'Quận 3' });

      // Visible immediately on public feed
      const feed = await request(server).get('/v1/posts?kind=MOMENT').expect(200);
      const posts = bodyOf(feed)['posts'] as Record<string, unknown>[];
      expect(posts.some((p) => p['id'] === post['id'])).toBe(true);

      // Invalid kind filter -> 400 validation
      expectProblem(await request(server).get('/v1/posts?kind=AD'), 'validation');
    });
  });

  describe('section 6 & 7: BUSINESS promo posts and ADMIN moderation (rule P3)', () => {
    it('keeps PENDING promo invisible to others until ADMIN approves, and blocks non-admins with 403', async () => {
      const server = harness.app.getHttpServer();

      // BUSINESS creates PROMO -> PENDING
      const created = await request(server)
        .post('/v1/posts')
        .set('Authorization', `Bearer ${businessToken}`)
        .send({ kind: 'PROMO', text: 'Ưu đãi cà phê sáng cuối tuần!', placeId: 'p002' })
        .expect(201);

      const promo = bodyOf(created);
      const promoId = promo['id'] as string;
      expect(promo).toMatchObject({
        kind: 'PROMO',
        status: 'PENDING',
        authorLabel: 'Saigon Roastery',
        authorRole: 'BUSINESS',
      });

      // Invisible on public feed (both anonymous and signed-in member)
      const anonFeed = await request(server).get('/v1/posts').expect(200);
      expect(
        (bodyOf(anonFeed)['posts'] as Record<string, unknown>[]).some((p) => p['id'] === promoId),
      ).toBe(false);

      const memberFeed = await request(server)
        .get('/v1/posts')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);
      expect(
        (bodyOf(memberFeed)['posts'] as Record<string, unknown>[]).some((p) => p['id'] === promoId),
      ).toBe(false);

      // Others cannot like, comment, or read comments on PENDING promo (404)
      expectProblem(
        await request(server)
          .put(`/v1/posts/${promoId}/like`)
          .set('Authorization', `Bearer ${memberToken}`),
        'not-found',
      );
      expectProblem(
        await request(server)
          .post(`/v1/posts/${promoId}/comments`)
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ text: 'Hello' }),
        'not-found',
      );
      expectProblem(
        await request(server)
          .get(`/v1/posts/${promoId}/comments`)
          .set('Authorization', `Bearer ${memberToken}`),
        'not-found',
      );

      // Author sees own PENDING promo on GET /v1/me/posts
      const myPosts = await request(server)
        .get('/v1/me/posts')
        .set('Authorization', `Bearer ${businessToken}`)
        .expect(200);
      expect(
        (bodyOf(myPosts)['posts'] as Record<string, unknown>[]).some(
          (p) => p['id'] === promoId && p['status'] === 'PENDING',
        ),
      ).toBe(true);

      // Non-admin cannot access admin moderation endpoints (403)
      expectProblem(
        await request(server).get('/v1/admin/posts').set('Authorization', `Bearer ${memberToken}`),
        'forbidden',
      );
      expectProblem(
        await request(server)
          .get('/v1/admin/posts')
          .set('Authorization', `Bearer ${businessToken}`),
        'forbidden',
      );
      expectProblem(
        await request(server)
          .post(`/v1/admin/posts/${promoId}/decision`)
          .set('Authorization', `Bearer ${businessToken}`)
          .send({ decision: 'APPROVED' }),
        'forbidden',
      );

      // ADMIN sees it in PENDING queue and approves
      const queue = await request(server)
        .get('/v1/admin/posts?status=PENDING')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        (bodyOf(queue)['posts'] as Record<string, unknown>[]).some((p) => p['id'] === promoId),
      ).toBe(true);

      const approved = await request(server)
        .post(`/v1/admin/posts/${promoId}/decision`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: 'APPROVED' })
        .expect(200);
      expect(bodyOf(approved)['status']).toBe('APPROVED');
      expect(typeof bodyOf(approved)['reviewedAt']).toBe('string');

      // Re-deciding an already approved post returns 409 post-not-pending before body parsing
      expectProblem(
        await request(server)
          .post(`/v1/admin/posts/${promoId}/decision`)
          .set('Authorization', `Bearer ${adminToken}`)
          .set('Content-Type', 'application/json')
          .send('{broken'),
        'post-not-pending',
      );

      // Now publicly visible on GET /v1/posts?kind=PROMO
      const publicPromos = await request(server).get('/v1/posts?kind=PROMO').expect(200);
      expect(
        (bodyOf(publicPromos)['posts'] as Record<string, unknown>[]).some(
          (p) => p['id'] === promoId && p['status'] === 'APPROVED',
        ),
      ).toBe(true);
    });

    it('keeps a REJECTED promo post permanently hidden from the public feed', async () => {
      const server = harness.app.getHttpServer();
      const created = await request(server)
        .post('/v1/posts')
        .set('Authorization', `Bearer ${businessToken}`)
        .send({ kind: 'PROMO', text: 'Quảng cáo không phù hợp' })
        .expect(201);
      const promoId = bodyOf(created)['id'] as string;

      const rejected = await request(server)
        .post(`/v1/admin/posts/${promoId}/decision`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: 'REJECTED' })
        .expect(200);
      expect(bodyOf(rejected)['status']).toBe('REJECTED');

      const feed = await request(server).get('/v1/posts').expect(200);
      expect(
        (bodyOf(feed)['posts'] as Record<string, unknown>[]).some((p) => p['id'] === promoId),
      ).toBe(false);
    });
  });

  describe('section 8, 9 & 10: idempotent likes and comments', () => {
    it('handles idempotent like/unlike and authenticated comments with fallback author labels', async () => {
      const server = harness.app.getHttpServer();
      const created = await request(server)
        .post('/v1/posts')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ kind: 'MOMENT', text: 'Cà phê bệt Nhà thờ Đức Bà' })
        .expect(201);
      const postId = bodyOf(created)['id'] as string;

      // Like twice -> still likeCount 1
      const like1 = await request(server)
        .put(`/v1/posts/${postId}/like`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(bodyOf(like1)).toEqual({ postId, likedByMe: true, likeCount: 1 });

      const like2 = await request(server)
        .put(`/v1/posts/${postId}/like`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(bodyOf(like2)).toEqual({ postId, likedByMe: true, likeCount: 1 });

      // Unlike twice -> still likeCount 0
      const unlike1 = await request(server)
        .delete(`/v1/posts/${postId}/like`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(bodyOf(unlike1)).toEqual({ postId, likedByMe: false, likeCount: 0 });

      const unlike2 = await request(server)
        .delete(`/v1/posts/${postId}/like`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(bodyOf(unlike2)).toEqual({ postId, likedByMe: false, likeCount: 0 });

      // Empty comment rejected with 400 validation
      expectProblem(
        await request(server)
          .post(`/v1/posts/${postId}/comments`)
          .set('Authorization', `Bearer ${otherToken}`)
          .send({ text: '   ' }),
        'validation',
      );

      // Valid comment by OTHER_MEMBER (null displayName -> "Bạn" for self, "Thành viên" for others)
      const commentRes = await request(server)
        .post(`/v1/posts/${postId}/comments`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ text: '  Quán này sáng mát lắm!  ' })
        .expect(201);
      expect(bodyOf(commentRes)).toMatchObject({
        postId,
        authorLabel: 'Bạn',
        isMine: true,
        text: 'Quán này sáng mát lắm!',
      });

      const publicComments = await request(server).get(`/v1/posts/${postId}/comments`).expect(200);
      const list = bodyOf(publicComments)['comments'] as Record<string, unknown>[];
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        authorLabel: 'Thành viên',
        isMine: false,
        text: 'Quán này sáng mát lắm!',
      });
      expect(list[0]).not.toHaveProperty('authorId');
    });
  });
});
