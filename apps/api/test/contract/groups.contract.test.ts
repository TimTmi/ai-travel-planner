import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// Checks the API against docs/contract/groups.md. Section numbers below refer to that file.
// Every expected value is written out from the contract, not imported from src/, so a change in the
// code that breaks the contract fails here.

const PROBLEM_BASE = 'https://ai-travel-planner.example/problems/';

const PROBLEMS = {
  'invalid-json': { status: 400, title: 'Malformed JSON' },
  validation: { status: 400, title: 'Invalid request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  forbidden: { status: 403, title: 'Forbidden' },
  'not-found': { status: 404, title: 'Not found' },
  internal: { status: 500, title: 'Internal error' },
} as const;

type ProblemSlug = keyof typeof PROBLEMS;

const MAX_VND = Number.MAX_SAFE_INTEGER; // 9007199254740991
const MAX_BODY_BYTES = 16_384;

// Note the UUID ordering: BOB < ALICE < CAROL < DAVE (verified when checking members order).
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const CAROL = 'a3c5e7f9-1b2d-4f6a-8c0e-2d4f6a8b0c1e';
const DAVE = 'd4e5f6a7-2b3c-4d5e-8f9a-0b1c2d3e4f5a';

const MISSING_GROUP = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';
const UNKNOWN_TOKEN = '00000000000000000000000000000000';

const ANY_STRING: unknown = expect.any(String);
const LOWERCASE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const ANY_ISO_UTC: unknown = expect.stringMatching(ISO_UTC);

function bearer(token: string): string {
  return `Bearer ${token}`;
}

function bodyOf(res: request.Response): Record<string, unknown> {
  expect(typeof res.body).toBe('object');
  expect(res.body).not.toBeNull();
  return res.body as Record<string, unknown>;
}

describe('Groups API (docs/contract/groups.md)', () => {
  let harness: TestAppHarness;
  let aliceToken: string;
  let bobToken: string;
  let carolToken: string;
  let daveToken: string;

  beforeAll(async () => {
    harness = await createTestApp();
    aliceToken = await harness.auth.signToken({ sub: ALICE });
    bobToken = await harness.auth.signToken({ sub: BOB });
    carolToken = await harness.auth.signToken({ sub: CAROL });
    daveToken = await harness.auth.signToken({ sub: DAVE });
  });

  beforeEach(async () => {
    await harness.resetDatabase();
  });

  afterAll(async () => {
    await harness?.close();
  });

  interface JsonRequestOptions {
    authorization?: string | null;
    json?: unknown;
    raw?: string;
    contentType?: string;
  }

  function postJson(path: string, opts: JsonRequestOptions = {}): request.Test {
    let test = request(harness.app.getHttpServer()).post(path);
    const authorization =
      opts.authorization === undefined ? bearer(aliceToken) : opts.authorization;
    if (authorization !== null) test = test.set('Authorization', authorization);

    const payload = opts.raw ?? ('json' in opts ? JSON.stringify(opts.json) : undefined);
    if (payload !== undefined) {
      test = test.set('Content-Type', opts.contentType ?? 'application/json').send(payload);
    } else if (opts.contentType !== undefined) {
      test = test.set('Content-Type', opts.contentType);
    }
    return test;
  }

  function getAuth(path: string, authorization: string | null = bearer(aliceToken)): request.Test {
    let test = request(harness.app.getHttpServer()).get(path);
    if (authorization !== null) test = test.set('Authorization', authorization);
    return test;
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
        expect(entry).toEqual({ pointer: ANY_STRING, detail: ANY_STRING });
      }
    } else {
      expect(body).not.toHaveProperty('errors');
    }

    if (status === 401) {
      expect(res.headers['www-authenticate']).toMatch(/^Bearer\b/);
    }
    return body;
  }

  function expectValidation(res: request.Response, pointers: string[]): void {
    const body = expectProblem(res, 'validation');
    const errors = body['errors'] as { pointer: string }[];
    expect(errors.map((e) => e.pointer).sort()).toEqual([...pointers].sort());
  }

  function expectGroupShape(
    res: request.Response,
    expectedStatus: number,
  ): Record<string, unknown> {
    expect(res.status).toBe(expectedStatus);
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);
    const body = bodyOf(res);
    expect(body['id']).toMatch(LOWERCASE_UUID);
    expect(typeof body['totalVnd']).toBe('number');
    expect(Number.isSafeInteger(body['totalVnd'])).toBe(true);
    expect(body['createdBy'] === null || typeof body['createdBy'] === 'string').toBe(true);
    expect(typeof body['inviteToken']).toBe('string');
    expect((body['inviteToken'] as string).length).toBeGreaterThan(0);
    expect(body['createdAt']).toMatch(ISO_UTC);
    expect(Array.isArray(body['members'])).toBe(true);
    for (const member of body['members'] as Record<string, unknown>[]) {
      expect(member['userId']).toMatch(LOWERCASE_UUID);
      expect(member['capVnd'] === null || typeof member['capVnd'] === 'number').toBe(true);
      expect(member['updatedAt']).toMatch(ISO_UTC);
    }
    return body;
  }

  async function createGroupAs(
    token: string,
    totalVnd = 4_000_000,
  ): Promise<{
    id: string;
    inviteToken: string;
    body: Record<string, unknown>;
  }> {
    const res = await postJson('/v1/groups', { authorization: bearer(token), json: { totalVnd } });
    const body = expectGroupShape(res, 201);
    return {
      id: body['id'] as string,
      inviteToken: body['inviteToken'] as string,
      body,
    };
  }

  async function withGroupsTableUnavailable<T>(run: () => Promise<T>): Promise<T> {
    await harness.prisma.$executeRawUnsafe('ALTER TABLE groups RENAME TO groups_unavailable');
    try {
      return await run();
    } finally {
      await harness.prisma.$executeRawUnsafe('ALTER TABLE groups_unavailable RENAME TO groups');
    }
  }

  describe('section 1: authentication across all endpoints', () => {
    const badAuthCases: [string, () => Promise<string | null>][] = [
      ['no Authorization header', () => Promise.resolve(null)],
      ['non-Bearer scheme', () => Promise.resolve(`Basic ${btoa('alice:secret')}`)],
      ['Bearer value that is not a JWT', () => Promise.resolve('Bearer not-a-jwt')],
      [
        'expired token',
        () =>
          harness.auth
            .signToken({ sub: ALICE, exp: Math.floor(Date.now() / 1000) - 60 })
            .then(bearer),
      ],
      ['token signed with wrong key', () => harness.auth.signWithWrongKey(ALICE).then(bearer)],
      [
        'token for another audience',
        () => harness.auth.signToken({ sub: ALICE, aud: 'anon' }).then(bearer),
      ],
      [
        'token from another issuer',
        () =>
          harness.auth
            .signToken({ sub: ALICE, iss: 'https://other-project.supabase.co/auth/v1' })
            .then(bearer),
      ],
      ['token with no sub', () => harness.auth.signToken({ sub: null }).then(bearer)],
    ];

    it.each(badAuthCases)('POST /v1/groups rejects %s with 401', async (_label, makeAuth) => {
      const res = await postJson('/v1/groups', {
        authorization: await makeAuth(),
        json: { totalVnd: 1_000_000 },
      });
      expectProblem(res, 'unauthenticated');
    });

    it.each(badAuthCases)('GET /v1/groups rejects %s with 401', async (_label, makeAuth) => {
      const res = await getAuth('/v1/groups', await makeAuth());
      expectProblem(res, 'unauthenticated');
    });

    it('GET /v1/groups/{groupId} rejects missing token with 401', async () => {
      const res = await getAuth(`/v1/groups/${MISSING_GROUP}`, null);
      expectProblem(res, 'unauthenticated');
    });

    it('POST /v1/groups/{groupId}/invite-token rejects missing token with 401', async () => {
      const res = await postJson(`/v1/groups/${MISSING_GROUP}/invite-token`, {
        authorization: null,
      });
      expectProblem(res, 'unauthenticated');
    });

    it('POST /v1/groups/join rejects missing token with 401', async () => {
      const res = await postJson('/v1/groups/join', {
        authorization: null,
        json: { inviteToken: UNKNOWN_TOKEN },
      });
      expectProblem(res, 'unauthenticated');
    });
  });

  describe('section 3: POST /v1/groups', () => {
    it('auto-creates a first-time User, creates the group and adds caller as first member with capVnd null', async () => {
      expect(await harness.prisma.user.findUnique({ where: { id: ALICE } })).toBeNull();

      const res = await postJson('/v1/groups', { json: { totalVnd: 4_000_000 } });
      const body = expectGroupShape(res, 201);

      expect(body['totalVnd']).toBe(4_000_000);
      expect(body['createdBy']).toBe(ALICE);
      expect(body['members']).toEqual([{ userId: ALICE, capVnd: null, updatedAt: ANY_ISO_UTC }]);

      const storedUser = await harness.prisma.user.findUnique({ where: { id: ALICE } });
      expect(storedUser?.id).toBe(ALICE);

      const storedGroup = await harness.prisma.group.findUnique({
        where: { id: body['id'] as string },
        include: { members: true },
      });
      expect(storedGroup?.totalVnd).toBe(4_000_000n);
      expect(storedGroup?.createdBy).toBe(ALICE);
      expect(storedGroup?.inviteToken).toBe(body['inviteToken']);
      expect(storedGroup?.members).toHaveLength(1);
      expect(storedGroup?.members[0]?.userId).toBe(ALICE);
      expect(storedGroup?.members[0]?.capVnd).toBeNull();
    });

    it('accepts boundary values 0 and 9007199254740991 and ignores unknown extra fields', async () => {
      const zeroRes = await postJson('/v1/groups', {
        json: { totalVnd: 0, extraIgnored: 'hello' },
      });
      const zeroBody = expectGroupShape(zeroRes, 201);
      expect(zeroBody['totalVnd']).toBe(0);

      const maxRes = await postJson('/v1/groups', {
        json: { totalVnd: MAX_VND },
      });
      const maxBody = expectGroupShape(maxRes, 201);
      expect(maxBody['totalVnd']).toBe(MAX_VND);
    });

    it('generates distinct inviteTokens for different groups', async () => {
      const first = await createGroupAs(aliceToken, 1_000_000);
      const second = await createGroupAs(aliceToken, 2_000_000);
      expect(first.id).not.toBe(second.id);
      expect(first.inviteToken).not.toBe(second.inviteToken);
    });

    it('checks auth before body parsing (401 beats malformed or oversized body)', async () => {
      const malformed = await postJson('/v1/groups', {
        authorization: null,
        raw: '{not valid json',
      });
      expectProblem(malformed, 'unauthenticated');

      const oversized = await postJson('/v1/groups', {
        authorization: null,
        raw: 'x'.repeat(MAX_BODY_BYTES + 1),
      });
      expectProblem(oversized, 'unauthenticated');
    });

    it('rejects malformed JSON with 400 invalid-json', async () => {
      const res = await postJson('/v1/groups', { raw: '{ "totalVnd": ' });
      expectProblem(res, 'invalid-json');
    });

    it('rejects missing body, wrong content-type, non-object JSON, and bodies over 16 KB', async () => {
      expectValidation(await postJson('/v1/groups'), ['']);
      expectValidation(
        await postJson('/v1/groups', {
          raw: '{"totalVnd":1000}',
          contentType: 'text/plain',
        }),
        [''],
      );
      expectValidation(await postJson('/v1/groups', { json: [] }), ['']);
      expectValidation(await postJson('/v1/groups', { json: null }), ['']);
      expectValidation(await postJson('/v1/groups', { json: '4000000' }), ['']);
      expectValidation(
        await postJson('/v1/groups', {
          raw: JSON.stringify({ totalVnd: 1000, pad: 'a'.repeat(MAX_BODY_BYTES) }),
        }),
        [''],
      );
    });

    const invalidTotalCases: [string, Record<string, unknown>][] = [
      ['missing totalVnd', {}],
      ['string totalVnd', { totalVnd: '4000000' }],
      ['null totalVnd', { totalVnd: null }],
      ['boolean totalVnd', { totalVnd: true }],
      ['negative totalVnd', { totalVnd: -1 }],
      ['fractional totalVnd', { totalVnd: 100.5 }],
      ['above MAX_SAFE_INTEGER', { totalVnd: MAX_VND + 1 }],
    ];

    it.each(invalidTotalCases)(
      'rejects %s with 400 validation at /totalVnd',
      async (_label, body) => {
        const res = await postJson('/v1/groups', { json: body });
        expectValidation(res, ['/totalVnd']);
      },
    );
  });

  describe('section 4: GET /v1/groups', () => {
    it('returns an empty list for a new user with no groups', async () => {
      const res = await getAuth('/v1/groups', bearer(daveToken));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);
      expect(res.body).toEqual({ groups: [] });
    });

    it('lists only groups the caller belongs to, ordered by createdAt desc then id asc, with GroupSummary shape', async () => {
      await harness.prisma.user.createMany({ data: [{ id: ALICE }, { id: BOB }, { id: CAROL }] });

      const gOld = '10000000-0000-4000-8000-000000000001';
      const gTieB = 'b0000000-0000-4000-8000-000000000002';
      const gTieA = 'a0000000-0000-4000-8000-000000000003';
      const gOther = 'c0000000-0000-4000-8000-000000000004';

      const older = new Date('2026-12-08T08:00:00.000Z');
      const newer = new Date('2026-12-09T08:00:00.000Z');

      await harness.prisma.group.createMany({
        data: [
          { id: gOld, totalVnd: 1_000_000n, createdBy: ALICE, createdAt: older },
          // Insert gTieB before gTieA with identical createdAt to verify id ASC tie-break.
          { id: gTieB, totalVnd: 2_000_000n, createdBy: ALICE, createdAt: newer },
          { id: gTieA, totalVnd: 3_000_000n, createdBy: BOB, createdAt: newer },
          { id: gOther, totalVnd: 5_000_000n, createdBy: CAROL, createdAt: newer },
        ],
      });
      await harness.prisma.groupMember.createMany({
        data: [
          { groupId: gOld, userId: ALICE, capVnd: null },
          { groupId: gTieB, userId: ALICE, capVnd: null },
          { groupId: gTieA, userId: ALICE, capVnd: null },
          { groupId: gTieA, userId: BOB, capVnd: 500_000n },
          { groupId: gOther, userId: CAROL, capVnd: null },
        ],
      });

      const res = await getAuth('/v1/groups', bearer(aliceToken));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/);
      expect(res.body).toEqual({
        groups: [
          {
            id: gTieA,
            totalVnd: 3_000_000,
            createdBy: BOB,
            memberCount: 2,
            createdAt: '2026-12-09T08:00:00.000Z',
          },
          {
            id: gTieB,
            totalVnd: 2_000_000,
            createdBy: ALICE,
            memberCount: 1,
            createdAt: '2026-12-09T08:00:00.000Z',
          },
          {
            id: gOld,
            totalVnd: 1_000_000,
            createdBy: ALICE,
            memberCount: 1,
            createdAt: '2026-12-08T08:00:00.000Z',
          },
        ],
      });
    });
  });

  describe('section 5: GET /v1/groups/{groupId}', () => {
    it('returns the group with members ordered by userId asc and current capVnd, matching groupId case-insensitively', async () => {
      const created = await createGroupAs(aliceToken, 4_000_000);

      // BOB's UUID sorts before ALICE's even though ALICE joined first.
      await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken },
      });

      // BOB sets a spending cap.
      const capRes = await request(harness.app.getHttpServer())
        .put(`/v1/groups/${created.id}/members/${BOB}/spending-cap`)
        .set('Authorization', bearer(bobToken))
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ capVnd: 600_000 }));
      expect(capRes.status).toBe(200);

      const res = await getAuth(`/v1/groups/${created.id.toUpperCase()}`, bearer(aliceToken));
      const body = expectGroupShape(res, 200);

      expect(body['id']).toBe(created.id);
      expect(body['totalVnd']).toBe(4_000_000);
      expect(body['createdBy']).toBe(ALICE);
      expect(body['inviteToken']).toBe(created.inviteToken);
      expect(body['members']).toEqual([
        { userId: BOB, capVnd: 600_000, updatedAt: ANY_ISO_UTC },
        { userId: ALICE, capVnd: null, updatedAt: ANY_ISO_UTC },
      ]);
    });

    it('returns 404 not-found for a non-member, missing group, or non-UUID groupId (never 403)', async () => {
      const created = await createGroupAs(aliceToken, 2_000_000);

      expectProblem(await getAuth(`/v1/groups/${created.id}`, bearer(carolToken)), 'not-found');
      expectProblem(await getAuth(`/v1/groups/${MISSING_GROUP}`, bearer(aliceToken)), 'not-found');
      expectProblem(await getAuth('/v1/groups/not-a-uuid', bearer(aliceToken)), 'not-found');
    });
  });

  describe('section 6: POST /v1/groups/{groupId}/invite-token', () => {
    it('rotates the invite token for the creator with no body and immediately invalidates the previous token', async () => {
      const created = await createGroupAs(aliceToken, 3_000_000);

      const rotateRes = await postJson(`/v1/groups/${created.id.toUpperCase()}/invite-token`, {
        authorization: bearer(aliceToken),
      });
      expect(rotateRes.status).toBe(200);
      expect(rotateRes.headers['content-type']).toMatch(/^application\/json(;|$)/);

      const rotated = bodyOf(rotateRes);
      expect(rotated['groupId']).toBe(created.id);
      expect(typeof rotated['inviteToken']).toBe('string');
      expect((rotated['inviteToken'] as string).length).toBeGreaterThan(0);
      expect(rotated['inviteToken']).not.toBe(created.inviteToken);

      // Old token stops working immediately.
      const oldJoin = await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken },
      });
      expectProblem(oldJoin, 'not-found');

      // New token works for the second account.
      const newJoin = await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: rotated['inviteToken'] },
      });
      expectGroupShape(newJoin, 200);
    });

    it('returns 403 forbidden when a non-creator member tries to rotate the token and leaves the token unchanged', async () => {
      const created = await createGroupAs(aliceToken, 3_000_000);
      await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken },
      });

      const res = await postJson(`/v1/groups/${created.id}/invite-token`, {
        authorization: bearer(bobToken),
      });
      expectProblem(res, 'forbidden');

      const stored = await harness.prisma.group.findUniqueOrThrow({ where: { id: created.id } });
      expect(stored.inviteToken).toBe(created.inviteToken);
    });

    it('returns 403 forbidden for a pre-PA#3 group whose createdBy is null', async () => {
      await harness.prisma.user.create({ data: { id: ALICE } });
      const legacyGroup = await harness.prisma.group.create({
        data: {
          totalVnd: 1_000_000n,
          createdBy: null,
          members: { create: { userId: ALICE, capVnd: null } },
        },
      });

      const res = await postJson(`/v1/groups/${legacyGroup.id}/invite-token`, {
        authorization: bearer(aliceToken),
      });
      expectProblem(res, 'forbidden');
    });

    it('returns 404 not-found for a non-member, missing group, or non-UUID groupId (never 403)', async () => {
      const created = await createGroupAs(aliceToken, 3_000_000);

      expectProblem(
        await postJson(`/v1/groups/${created.id}/invite-token`, {
          authorization: bearer(carolToken),
        }),
        'not-found',
      );
      expectProblem(
        await postJson(`/v1/groups/${MISSING_GROUP}/invite-token`, {
          authorization: bearer(aliceToken),
        }),
        'not-found',
      );
      expectProblem(
        await postJson('/v1/groups/not-a-uuid/invite-token', {
          authorization: bearer(aliceToken),
        }),
        'not-found',
      );
    });
  });

  describe('section 7: POST /v1/groups/join', () => {
    it('lets a second first-time account join via invite token, view the group, and set only their own cap', async () => {
      const created = await createGroupAs(aliceToken, 4_000_000);
      expect(await harness.prisma.user.findUnique({ where: { id: BOB } })).toBeNull();

      const joinRes = await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken, extraIgnored: 1 },
      });
      const joined = expectGroupShape(joinRes, 200);
      expect(joined['id']).toBe(created.id);
      expect(joined['members']).toEqual([
        { userId: BOB, capVnd: null, updatedAt: ANY_ISO_UTC },
        { userId: ALICE, capVnd: null, updatedAt: ANY_ISO_UTC },
      ]);

      // BOB can now set BOB's own cap, and cannot set ALICE's cap.
      const ownCap = await request(harness.app.getHttpServer())
        .put(`/v1/groups/${created.id}/members/${BOB}/spending-cap`)
        .set('Authorization', bearer(bobToken))
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ capVnd: 500_000 }));
      expect(ownCap.status).toBe(200);

      const otherCap = await request(harness.app.getHttpServer())
        .put(`/v1/groups/${created.id}/members/${ALICE}/spending-cap`)
        .set('Authorization', bearer(bobToken))
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ capVnd: 500_000 }));
      expectProblem(otherCap, 'forbidden');
    });

    it('is idempotent: re-joining preserves existing capVnd and updatedAt', async () => {
      const created = await createGroupAs(aliceToken, 4_000_000);
      await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken },
      });

      const fixedTimestamp = new Date('2026-12-01T10:00:00.000Z');
      await harness.prisma.groupMember.update({
        where: { groupId_userId: { groupId: created.id, userId: BOB } },
        data: { capVnd: 550_000n, updatedAt: fixedTimestamp },
      });

      const rejoinRes = await postJson('/v1/groups/join', {
        authorization: bearer(bobToken),
        json: { inviteToken: created.inviteToken },
      });
      const body = expectGroupShape(rejoinRes, 200);
      const members = body['members'] as {
        userId: string;
        capVnd: number | null;
        updatedAt: string;
      }[];
      const bobMember = members.find((m) => m.userId === BOB);
      expect(bobMember).toEqual({
        userId: BOB,
        capVnd: 550_000,
        updatedAt: fixedTimestamp.toISOString(),
      });
    });

    it('returns 404 not-found for an unknown inviteToken or a token padded with spaces', async () => {
      const created = await createGroupAs(aliceToken, 2_000_000);

      expectProblem(
        await postJson('/v1/groups/join', {
          authorization: bearer(bobToken),
          json: { inviteToken: UNKNOWN_TOKEN },
        }),
        'not-found',
      );
      expectProblem(
        await postJson('/v1/groups/join', {
          authorization: bearer(bobToken),
          json: { inviteToken: ` ${created.inviteToken} ` },
        }),
        'not-found',
      );
    });

    it('rejects malformed JSON, missing/wrong-type body, >16 KB body, and invalid inviteToken values', async () => {
      expectProblem(
        await postJson('/v1/groups/join', { authorization: bearer(bobToken), raw: '{bad' }),
        'invalid-json',
      );
      expectValidation(await postJson('/v1/groups/join', { authorization: bearer(bobToken) }), [
        '',
      ]);
      expectValidation(
        await postJson('/v1/groups/join', {
          authorization: bearer(bobToken),
          raw: JSON.stringify({ inviteToken: UNKNOWN_TOKEN }),
          contentType: 'text/plain',
        }),
        [''],
      );
      expectValidation(
        await postJson('/v1/groups/join', { authorization: bearer(bobToken), json: [] }),
        [''],
      );
      expectValidation(
        await postJson('/v1/groups/join', {
          authorization: bearer(bobToken),
          raw: JSON.stringify({ inviteToken: 'a'.repeat(MAX_BODY_BYTES) }),
        }),
        [''],
      );

      const badTokens: unknown[] = [undefined, null, '', '   ', 123, true, {}, [], 'abc\u0000def'];
      for (const value of badTokens) {
        const json = value === undefined ? {} : { inviteToken: value };
        expectValidation(
          await postJson('/v1/groups/join', { authorization: bearer(bobToken), json }),
          ['/inviteToken'],
        );
      }
    });
  });

  describe('section 1: internal error hygiene', () => {
    it('returns 500 internal with a generic detail and leaks no SQL or table names on database failure', async () => {
      const res = await withGroupsTableUnavailable(() => getAuth('/v1/groups', bearer(aliceToken)));
      const body = expectProblem(res, 'internal');
      expect(body['detail']).toBe('An unexpected error occurred.');
      expect(JSON.stringify(body)).not.toMatch(/groups_unavailable|SELECT|prisma/i);
    });
  });
});
