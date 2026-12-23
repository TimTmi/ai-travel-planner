import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ModelError, type ModelReply, type ModelRequest } from '../../src/model/model-client';
import { FakeModel } from '../helpers/fake-model';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const CAROL = '3a4b5c6d-7e8f-4a9b-8c0d-1e2f3a4b5c6d';
const ADMIN = '4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const ANY_STRING: unknown = expect.any(String);

interface ProblemBody {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: { pointer: string; detail: string }[];
}

interface CompanionCandidateBody {
  userId: string;
  displayLabel: string;
  interests: string[];
  sharedInterests: string[];
  sharedCount: number;
  match: {
    status: 'available' | 'unavailable';
    score: number | null;
    reason: string | null;
  };
}

interface CompanionsListBody {
  optIn: boolean;
  myInterests: string[];
  candidates: CompanionCandidateBody[];
  blockedCount: number;
}

interface BlocksListBody {
  blocks: { userId: string; displayLabel: string; createdAt: string }[];
}

interface ReportsListBody {
  reports: {
    id: string;
    reportedUserId: string;
    reportedLabel: string;
    reporterLabel: string;
    reason: string;
    note: string;
    isMine: boolean;
    createdAt: string;
  }[];
}

function bodyAs<T>(res: request.Response): T {
  expect(typeof res.body).toBe('object');
  expect(res.body).not.toBeNull();
  return res.body as T;
}

function bearer(token: string): string {
  return `Bearer ${token}`;
}

function deterministicMatchReply(req: ModelRequest): ModelReply {
  const userMessage = req.messages.find((m) => m.role === 'user');
  const parsed = JSON.parse(userMessage?.content ?? '{}') as {
    userInterests: string[];
    candidates: { pairId: string; interests: string[] }[];
  };
  const callerSet = new Set(parsed.userInterests);
  const matches = parsed.candidates.map((c) => {
    const shared = c.interests.filter((tag) => callerSet.has(tag));
    const score = Math.min(100, 40 + shared.length * 20);
    return {
      pairId: c.pairId,
      score,
      reason:
        shared.length > 0
          ? `Có ${shared.length} sở thích chung: ${shared.join(', ')}.`
          : 'Sở thích bổ trợ thú vị cho chuyến đi TP.HCM.',
    };
  });
  return {
    text: JSON.stringify({ matches }),
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 160, outputTokens: 64 },
  };
}

describe('Travel Companions API (docs/contract/companions.md)', () => {
  let harness: TestAppHarness;
  let fakeModel: FakeModel;
  let aliceToken: string;
  let bobToken: string;
  let carolToken: string;
  let adminToken: string;

  beforeAll(async () => {
    fakeModel = new FakeModel(Array.from({ length: 20 }, () => deterministicMatchReply));
    harness = await createTestApp({ modelClient: fakeModel });
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
    carolToken = await harness.auth.signToken({ sub: CAROL });
    adminToken = await harness.auth.signToken({ sub: ADMIN });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('requires authentication on every companions endpoint (401)', async () => {
    const server = harness.app.getHttpServer();
    const checks = [
      request(server).get('/v1/companions'),
      request(server).put('/v1/companions/opt-in').send({ optIn: true }),
      request(server).get('/v1/companions/blocks'),
      request(server).post(`/v1/companions/${BOB}/block`),
      request(server).delete(`/v1/companions/${BOB}/block`),
      request(server).post(`/v1/companions/${BOB}/report`).send({ reason: 'SPAM' }),
      request(server).get('/v1/companions/reports'),
    ];

    for (const req of checks) {
      const res = await req;
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(bodyAs<ProblemBody>(res).type).toBe(`${PROBLEM_BASE}unauthenticated`);
    }
  });

  it('never lists non-opted-in users and returns empty list with no model call before caller opts in', async () => {
    await harness.prisma.user.createMany({
      data: [
        { id: ALICE, displayName: 'Lan', interests: ['food', 'cafe'], companionOptIn: false },
        { id: BOB, displayName: 'Minh Anh', interests: ['food', 'cafe'], companionOptIn: true },
        { id: CAROL, displayName: 'Ẩn Danh', interests: ['food', 'cafe'], companionOptIn: false },
      ],
    });

    const callsBefore = fakeModel.requests.length;

    // Caller not opted in -> empty candidates, 0 model calls
    const beforeOptIn = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(aliceToken));
    expect(beforeOptIn.status).toBe(200);
    expect(beforeOptIn.body).toEqual({
      optIn: false,
      myInterests: ['cafe', 'food'],
      candidates: [],
      blockedCount: 0,
    });
    expect(fakeModel.requests.length).toBe(callsBefore);

    // Invalid opt-in payload -> 400 validation
    const badOptIn = await request(harness.app.getHttpServer())
      .put('/v1/companions/opt-in')
      .set('Authorization', bearer(aliceToken))
      .send({ optIn: 'yes' });
    expect(badOptIn.status).toBe(400);
    expect(bodyAs<ProblemBody>(badOptIn).errors).toEqual([
      { pointer: '/optIn', detail: ANY_STRING },
    ]);

    // Opt in Alice
    const optedIn = await request(harness.app.getHttpServer())
      .put('/v1/companions/opt-in')
      .set('Authorization', bearer(aliceToken))
      .send({ optIn: true });
    expect(optedIn.status).toBe(200);
    expect(optedIn.body).toEqual({ optIn: true });

    // Now Alice sees Bob (opted in) with AI score, and NEVER sees Carol (optIn: false)
    const afterOptIn = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(aliceToken));
    expect(afterOptIn.status).toBe(200);
    const afterBody = bodyAs<CompanionsListBody>(afterOptIn);
    expect(afterBody.optIn).toBe(true);
    expect(afterBody.candidates).toHaveLength(1);
    expect(afterBody.candidates[0]).toMatchObject({
      userId: BOB,
      displayLabel: 'Minh Anh',
      sharedInterests: ['cafe', 'food'],
      sharedCount: 2,
      match: {
        status: 'available',
        score: 80,
      },
    });
    expect(fakeModel.requests.length).toBe(callsBefore + 1);

    // Verify prompt sent to model holds ZERO PII (no IDs, displayNames, or emails)
    const sentPrompt = JSON.stringify(fakeModel.requests[fakeModel.requests.length - 1]);
    for (const secret of [ALICE, BOB, CAROL, 'Lan', 'Minh Anh', 'Ẩn Danh']) {
      expect(sentPrompt).not.toContain(secret);
    }

    // Reverse lookup (Bob -> Alice) reuses symmetric cache with ZERO additional model calls!
    const bobView = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(bobToken));
    expect(bobView.status).toBe(200);
    const bobBody = bodyAs<CompanionsListBody>(bobView);
    expect(bobBody.candidates).toHaveLength(1);
    expect(bobBody.candidates[0]?.userId).toBe(ALICE);
    expect(bobBody.candidates[0]?.match.score).toBe(80);
    expect(fakeModel.requests.length).toBe(callsBefore + 1);
  });

  it('caps candidates at top 20 by shared tags and scores them in one batched call', async () => {
    await harness.prisma.user.create({
      data: {
        id: ALICE,
        displayName: 'Alice',
        interests: ['food', 'cafe', 'history'],
        companionOptIn: true,
      },
    });

    // Create 25 opted-in candidates with varying shared tag counts
    const users = Array.from({ length: 25 }, (_, i) => {
      const hex = (i + 1).toString(16).padStart(12, '0');
      const interests =
        i < 5
          ? ['food', 'cafe', 'history']
          : i < 15
            ? ['food', 'art']
            : ['shopping', 'entertainment'];
      return {
        id: `00000000-0000-4000-8000-${hex}`,
        displayName: `User ${i + 1}`,
        interests,
        companionOptIn: true,
      };
    });
    await harness.prisma.user.createMany({ data: users });

    const callsBefore = fakeModel.requests.length;
    const res = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(aliceToken));

    expect(res.status).toBe(200);
    const body = bodyAs<CompanionsListBody>(res);
    expect(body.candidates).toHaveLength(20);
    // All 5 users with 3 shared tags appear first with score 100
    expect(body.candidates.slice(0, 5).every((c) => c.sharedCount === 3)).toBe(true);
    expect(fakeModel.requests.length).toBe(callsBefore + 1);
  });

  it('enforces bidirectional blocking and idempotent block/unblock', async () => {
    await harness.prisma.user.createMany({
      data: [
        { id: ALICE, displayName: 'Alice', interests: ['food'], companionOptIn: true },
        { id: BOB, displayName: 'Bob', interests: ['food'], companionOptIn: true },
        { id: CAROL, displayName: 'Carol', interests: ['cafe'], companionOptIn: true },
      ],
    });

    // Self-block -> 400 validation; unknown user -> 404; invalid UUID -> 404
    const selfBlock = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${ALICE}/block`)
      .set('Authorization', bearer(aliceToken));
    expect(selfBlock.status).toBe(400);

    const unknownBlock = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${UNKNOWN}/block`)
      .set('Authorization', bearer(aliceToken));
    expect(unknownBlock.status).toBe(404);

    const invalidUuidBlock = await request(harness.app.getHttpServer())
      .post('/v1/companions/not-a-uuid/block')
      .set('Authorization', bearer(aliceToken));
    expect(invalidUuidBlock.status).toBe(404);

    // Alice blocks Bob (idempotent)
    const block1 = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${BOB}/block`)
      .set('Authorization', bearer(aliceToken));
    expect(block1.status).toBe(200);
    expect(block1.body).toEqual({ blockedUserId: BOB, blocked: true });

    const block2 = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${BOB}/block`)
      .set('Authorization', bearer(aliceToken));
    expect(block2.status).toBe(200);

    // Alice no longer sees Bob (still sees Carol); blockedCount is 1
    const aliceList = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(aliceToken));
    const aliceBody = bodyAs<CompanionsListBody>(aliceList);
    expect(aliceBody.blockedCount).toBe(1);
    expect(aliceBody.candidates.map((c) => c.userId)).toEqual([CAROL]);

    // Bidirectional: Bob also does NOT see Alice!
    const bobList = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(bobToken));
    expect(bodyAs<CompanionsListBody>(bobList).candidates.map((c) => c.userId)).toEqual([CAROL]);

    // GET /v1/companions/blocks shows Bob for Alice
    const blocksList = await request(harness.app.getHttpServer())
      .get('/v1/companions/blocks')
      .set('Authorization', bearer(aliceToken));
    expect(blocksList.status).toBe(200);
    const blocksBody = bodyAs<BlocksListBody>(blocksList);
    expect(blocksBody.blocks).toHaveLength(1);
    expect(blocksBody.blocks[0]).toMatchObject({ userId: BOB, displayLabel: 'Bob' });

    // Alice unblocks Bob -> both see each other again
    const unblock = await request(harness.app.getHttpServer())
      .delete(`/v1/companions/${BOB}/block`)
      .set('Authorization', bearer(aliceToken));
    expect(unblock.status).toBe(200);
    expect(unblock.body).toEqual({ blockedUserId: BOB, blocked: false });

    const bobListAfter = await request(harness.app.getHttpServer())
      .get('/v1/companions')
      .set('Authorization', bearer(bobToken));
    expect(
      bodyAs<CompanionsListBody>(bobListAfter)
        .candidates.map((c) => c.userId)
        .sort(),
    ).toEqual([ALICE, CAROL].sort());
  });

  it('creates and lists companion reports with proper validation and admin visibility', async () => {
    await harness.prisma.user.createMany({
      data: [
        { id: ALICE, displayName: 'Alice', interests: ['food'], companionOptIn: true },
        { id: BOB, displayName: 'Bob', interests: ['food'], companionOptIn: true },
        { id: CAROL, displayName: 'Carol', interests: ['cafe'], companionOptIn: true },
        { id: ADMIN, displayName: 'Admin', role: 'ADMIN', interests: [], companionOptIn: false },
      ],
    });

    // Self-report rejected before reading body (400)
    const selfReport = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${ALICE}/report`)
      .set('Authorization', bearer(aliceToken))
      .set('Content-Type', 'application/json')
      .send('{broken');
    expect(selfReport.status).toBe(400);
    expect(bodyAs<ProblemBody>(selfReport).type).toBe(`${PROBLEM_BASE}validation`);

    // Invalid reason rejected
    const badReason = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${BOB}/report`)
      .set('Authorization', bearer(aliceToken))
      .send({ reason: 'UNKNOWN_REASON' });
    expect(badReason.status).toBe(400);
    expect(bodyAs<ProblemBody>(badReason).errors?.[0]?.pointer).toBe('/reason');

    // Alice reports Bob
    const created = await request(harness.app.getHttpServer())
      .post(`/v1/companions/${BOB}/report`)
      .set('Authorization', bearer(aliceToken))
      .send({ reason: 'SPAM', note: 'Gửi link quảng cáo lặp lại.' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      reportedUserId: BOB,
      reportedLabel: 'Bob',
      reporterLabel: 'Alice',
      reason: 'SPAM',
      note: 'Gửi link quảng cáo lặp lại.',
      isMine: true,
    });

    // Carol sees 0 reports (only her own)
    const carolReports = await request(harness.app.getHttpServer())
      .get('/v1/companions/reports')
      .set('Authorization', bearer(carolToken));
    expect(carolReports.status).toBe(200);
    expect(bodyAs<ReportsListBody>(carolReports).reports).toEqual([]);

    // Admin sees all reports
    const adminReports = await request(harness.app.getHttpServer())
      .get('/v1/companions/reports')
      .set('Authorization', bearer(adminToken));
    expect(adminReports.status).toBe(200);
    const adminBody = bodyAs<ReportsListBody>(adminReports);
    expect(adminBody.reports).toHaveLength(1);
    expect(adminBody.reports[0]).toMatchObject({
      reportedUserId: BOB,
      reason: 'SPAM',
      isMine: false,
    });
  });

  it('returns unavailable match status cleanly when the model service fails (never invents scores)', async () => {
    const failingModel = new FakeModel([
      () => {
        throw new ModelError('network', 'The model service did not answer');
      },
    ]);
    const failHarness = await createTestApp({ modelClient: failingModel });
    try {
      await failHarness.resetDatabase();
      const token = await failHarness.auth.signToken({ sub: ALICE });
      await failHarness.prisma.user.createMany({
        data: [
          { id: ALICE, displayName: 'Alice', interests: ['food', 'cafe'], companionOptIn: true },
          { id: BOB, displayName: 'Bob', interests: ['food', 'cafe'], companionOptIn: true },
        ],
      });

      const res = await request(failHarness.app.getHttpServer())
        .get('/v1/companions')
        .set('Authorization', bearer(token));

      expect(res.status).toBe(200);
      const body = bodyAs<CompanionsListBody>(res);
      expect(body.candidates).toHaveLength(1);
      expect(body.candidates[0]).toMatchObject({
        userId: BOB,
        displayLabel: 'Bob',
        match: {
          status: 'unavailable',
          score: null,
          reason: null,
        },
      });
    } finally {
      await failHarness.close();
    }
  });
});
