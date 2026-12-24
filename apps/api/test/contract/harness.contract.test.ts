import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PROBLEM_BASE_URI } from '../../src/problems/problem.exception';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

describe('API harness', () => {
  let harness: TestAppHarness;

  beforeAll(async () => {
    harness = await createTestApp();
  });

  beforeEach(async () => {
    await harness.resetDatabase();
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('returns RFC 9457 application/problem+json for an unknown /v1 path', async () => {
    const res = await request(harness.app.getHttpServer()).get('/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: `${PROBLEM_BASE_URI}not-found`,
      title: 'Not found',
      status: 404,
      detail: 'The requested resource was not found.',
    });
  });

  it('does not parse the body before routing and guards: malformed JSON on an unknown path is 404', async () => {
    const res = await request(harness.app.getHttpServer())
      .post('/v1/does-not-exist')
      .set('Content-Type', 'application/json')
      .send('{"capVnd":');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ type: `${PROBLEM_BASE_URI}not-found`, status: 404 });
  });

  it('persists and resets User, Group, GroupMember and Plan records with BigInt VND values', async () => {
    const userId = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
    const groupId = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';

    await harness.prisma.user.create({ data: { id: userId } });
    await harness.prisma.group.create({
      data: {
        id: groupId,
        totalVnd: 9_007_199_254_740_991n,
        members: {
          create: { userId, capVnd: 600_000n },
        },
        plans: {
          create: { highestMemberSpendVnd: 750_000n, status: 'SAVED', needsReview: false },
        },
      },
    });

    const member = await harness.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId } },
    });
    expect(member?.capVnd).toBe(600_000n);

    await harness.resetDatabase();
    const count = await harness.prisma.group.count();
    expect(count).toBe(0);
  });
});

describe('API CORS', () => {
  let harness: TestAppHarness;

  beforeAll(async () => {
    harness = await createTestApp({ corsOrigin: 'https://web.example' });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('allows only the configured web origin and supports Authorization and If-Match preflight', async () => {
    const allowed = await request(harness.app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://web.example');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://web.example');

    const preflight = await request(harness.app.getHttpServer())
      .options('/health')
      .set('Origin', 'https://web.example')
      .set('Access-Control-Request-Method', 'PUT')
      .set('Access-Control-Request-Headers', 'authorization,content-type,if-match');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://web.example');
    // An edit of a saved plan sends If-Match (plan-runs.md §6): the browser must be allowed to.
    expect(
      String(preflight.headers['access-control-allow-headers'])
        .toLowerCase()
        .split(',')
        .map((h) => h.trim()),
    ).toEqual(expect.arrayContaining(['authorization', 'content-type', 'if-match']));

    // A stop report is a POST with If-Match (reports.md §3).
    const reportPreflight = await request(harness.app.getHttpServer())
      .options('/v1/plans/c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40/stops/0/reports')
      .set('Origin', 'https://web.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,if-match');
    expect(reportPreflight.status).toBe(204);
    expect(String(reportPreflight.headers['access-control-allow-methods'])).toContain('POST');
    expect(
      String(reportPreflight.headers['access-control-allow-headers'])
        .toLowerCase()
        .split(',')
        .map((h) => h.trim()),
    ).toEqual(expect.arrayContaining(['authorization', 'content-type', 'if-match']));

    const blocked = await request(harness.app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://evil.example');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
