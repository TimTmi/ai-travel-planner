import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../src/lib/api-client';
import {
  computeLowestCap,
  createGroup,
  extractInviteToken,
  formatProblemMessage,
  formatVnd,
  joinGroup,
  labelGroupMembers,
  listGroups,
  parseVndInput,
  rotateInviteToken,
  setSpendingCap,
  type GroupMember,
} from '../src/lib/groups-api';

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const CAROL = 'a3c5e7f9-1b2d-4f6a-8c0e-2d4f6a8b0c1e';
const GROUP_ID = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const SAMPLE_TOKEN = '00000000000000000000000000000000';

describe('groups-api pure helpers', () => {
  it('formats integer VND cleanly in vi-VN style', () => {
    expect(formatVnd(0)).toBe('0 ₫');
    expect(formatVnd(600_000)).toBe('600.000 ₫');
    expect(formatVnd(4_000_000)).toBe('4.000.000 ₫');
  });

  it('parses formatted or plain VND integers and rejects invalid inputs', () => {
    expect(parseVndInput('0')).toBe(0);
    expect(parseVndInput('4000000')).toBe(4_000_000);
    expect(parseVndInput('4.000.000')).toBe(4_000_000);
    expect(parseVndInput(' 1,500,000 ')).toBe(1_500_000);
    expect(parseVndInput('')).toBeNull();
    expect(parseVndInput('-500')).toBeNull();
    expect(parseVndInput('100abc')).toBeNull();
    expect(parseVndInput('9007199254740992')).toBeNull();
  });

  it('extracts invite tokens from full URLs, paths, or bare tokens', () => {
    expect(extractInviteToken(SAMPLE_TOKEN)).toBe(SAMPLE_TOKEN);
    expect(
      extractInviteToken(`https://ai-travel-planner-vercel.vercel.app/join/${SAMPLE_TOKEN}`),
    ).toBe(SAMPLE_TOKEN);
    expect(extractInviteToken(`/join/${SAMPLE_TOKEN}?from=chat`)).toBe(SAMPLE_TOKEN);
    expect(extractInviteToken(`  /join/${SAMPLE_TOKEN}/  `)).toBe(SAMPLE_TOKEN);
    expect(extractInviteToken('')).toBeNull();
    expect(extractInviteToken('   ')).toBeNull();
    expect(extractInviteToken('https://example.com/join/')).toBeNull();
    expect(extractInviteToken('token with spaces')).toBeNull();
  });

  it('computes the lowest non-null cap across group members', () => {
    const allNull: GroupMember[] = [
      { userId: ALICE, capVnd: null, updatedAt: '2026-12-11T00:00:00.000Z' },
      { userId: BOB, capVnd: null, updatedAt: '2026-12-11T00:00:00.000Z' },
    ];
    expect(computeLowestCap(allNull)).toBeNull();

    const mixed: GroupMember[] = [
      { userId: ALICE, capVnd: 800_000, updatedAt: '2026-12-11T00:00:00.000Z' },
      { userId: BOB, capVnd: null, updatedAt: '2026-12-11T00:00:00.000Z' },
      { userId: CAROL, capVnd: 500_000, updatedAt: '2026-12-11T00:00:00.000Z' },
    ];
    expect(computeLowestCap(mixed)).toBe(500_000);
  });

  it('labels caller as Bạn first and other members deterministically without exposing UUIDs', () => {
    const members: GroupMember[] = [
      { userId: BOB, capVnd: 600_000, updatedAt: '2026-12-11T00:00:00.000Z' },
      { userId: ALICE, capVnd: null, updatedAt: '2026-12-11T00:00:00.000Z' },
      { userId: CAROL, capVnd: 700_000, updatedAt: '2026-12-11T00:00:00.000Z' },
    ];

    const labeled = labelGroupMembers(members, ALICE.toUpperCase(), ALICE);
    expect(
      labeled.map((item) => ({
        label: item.label,
        isSelf: item.isSelf,
        isCreator: item.isCreator,
      })),
    ).toEqual([
      { label: 'Bạn', isSelf: true, isCreator: true },
      { label: 'Thành viên 2', isSelf: false, isCreator: false },
      { label: 'Thành viên 3', isSelf: false, isCreator: false },
    ]);
  });

  it('translates RFC 9457 problem errors into Vietnamese messages', () => {
    const capErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/cap-above-group-total',
      title: 'Cap above group total',
      status: 422,
      detail: 'Above total',
      groupTotalVnd: 2_000_000,
    });
    expect(formatProblemMessage(capErr, 'Lỗi')).toContain('2.000.000 ₫');

    const forbiddenErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Forbidden',
    });
    expect(formatProblemMessage(forbiddenErr, 'Lỗi')).toBe(
      'Bạn không có quyền thực hiện thao tác này.',
    );
  });
});

describe('groups-api HTTP wrappers', () => {
  it('calls the documented endpoints with Bearer auth and exact JSON payloads', async () => {
    const calls: { url: string; method?: string; auth?: string; body?: string }[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method: init?.method,
        auth: headers['Authorization'],
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.endsWith('/v1/groups') && init?.method === 'GET') {
        return new Response(JSON.stringify({ groups: [] }), { status: 200 });
      }
      if (url.endsWith('/invite-token')) {
        return new Response(JSON.stringify({ groupId: GROUP_ID, inviteToken: SAMPLE_TOKEN }), {
          status: 200,
        });
      }
      if (url.endsWith('/spending-cap')) {
        return new Response(
          JSON.stringify({
            groupId: GROUP_ID,
            userId: ALICE,
            capVnd: null,
            updatedAt: '2026-12-11T00:00:00.000Z',
            affectedPlans: [],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: GROUP_ID,
          totalVnd: 4_000_000,
          createdBy: ALICE,
          inviteToken: SAMPLE_TOKEN,
          createdAt: '2026-12-11T00:00:00.000Z',
          members: [{ userId: ALICE, capVnd: null, updatedAt: '2026-12-11T00:00:00.000Z' }],
        }),
        { status: init?.method === 'POST' && url.endsWith('/v1/groups') ? 201 : 200 },
      );
    };

    const cfg = { baseUrl: 'https://api.example.test', fetchImpl: mockFetch };

    await listGroups('tok-1', cfg);
    await createGroup('tok-1', 4_000_000, cfg);
    await joinGroup('tok-2', SAMPLE_TOKEN, cfg);
    await rotateInviteToken('tok-1', GROUP_ID, cfg);
    await setSpendingCap('tok-1', GROUP_ID, ALICE, null, cfg);

    expect(calls).toEqual([
      {
        url: 'https://api.example.test/v1/groups',
        method: 'GET',
        auth: 'Bearer tok-1',
        body: undefined,
      },
      {
        url: 'https://api.example.test/v1/groups',
        method: 'POST',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ totalVnd: 4_000_000 }),
      },
      {
        url: 'https://api.example.test/v1/groups/join',
        method: 'POST',
        auth: 'Bearer tok-2',
        body: JSON.stringify({ inviteToken: SAMPLE_TOKEN }),
      },
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/invite-token`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: undefined,
      },
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/members/${ALICE}/spending-cap`,
        method: 'PUT',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ capVnd: null }),
      },
    ]);
  });
});
