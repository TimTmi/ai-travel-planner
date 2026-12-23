import { describe, expect, it, vi } from 'vitest';
import { ModelError, type ModelReply } from '../model/model-client';
import type { PrismaService } from '../prisma.service';
import { FakeModel } from '../../test/helpers/fake-model';
import {
  buildCompanionMatchRequest,
  buildMatchCacheKey,
  CompanionMatcherService,
  estimateMatchCostUsd,
  normalizeInterestTags,
  parseCompanionMatchReply,
} from './companion-matcher.service';

function makeInMemoryPrisma() {
  const store = new Map<string, { pairKey: string; score: number; reason: string }>();
  const prisma = {
    companionMatchCache: {
      findMany: vi.fn(({ where }: { where: { pairKey: { in: string[] } } }) =>
        Promise.resolve(
          where.pairKey.in
            .map((key) => store.get(key))
            .filter((row): row is { pairKey: string; score: number; reason: string } =>
              Boolean(row),
            ),
        ),
      ),
      createMany: vi.fn(
        ({ data }: { data: { pairKey: string; score: number; reason: string }[] }) => {
          for (const row of data) {
            if (!store.has(row.pairKey)) store.set(row.pairKey, row);
          }
          return Promise.resolve({ count: data.length });
        },
      ),
    },
  };
  return { prisma: prisma as unknown as PrismaService, store };
}

function okReply(matches: { pairId: string; score: number; reason: string }[]): ModelReply {
  return {
    text: JSON.stringify({ matches }),
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 120, outputTokens: 48 },
  };
}

describe('CompanionMatcherService (unit, no DB / no network)', () => {
  it('builds symmetric canonical cache keys independent of order and drops non-allowlisted tags', () => {
    const ab = buildMatchCacheKey(
      ['food', 'cafe', 'food', 'not-a-tag', 'alice@example.com'],
      ['history', 'cafe'],
    );
    const ba = buildMatchCacheKey(['cafe', 'history'], ['cafe', 'food']);

    expect(ab).toBe('cafe,food|cafe,history');
    expect(ab).toBe(ba);
    expect(normalizeInterestTags(['view', 'art', 'bad', 'art'])).toEqual(['art', 'view']);
  });

  it('computes Fireworks GLM 5.3 Flash token cost accurately', () => {
    expect(estimateMatchCostUsd(1_000_000, 0)).toBe(0.15);
    expect(estimateMatchCostUsd(0, 1_000_000)).toBe(0.5);
    expect(estimateMatchCostUsd(200, 100)).toBe(0.00008);
  });

  it('sends ONLY interest tags and anonymous pairIds to the model — never userIds, displayNames, or emails', async () => {
    const { prisma } = makeInMemoryPrisma();
    const aliceId = '6f3b2c1d-8e4a-4b7c-9d2e-1a5f7c3e9b04';
    const bobId = '2c9e4a7b-1d3f-4e8a-b6c5-0f2d8e7a1c39';
    const bobName = 'Nguyễn Minh Khang';
    const bobEmail = 'khang.nguyen99@gmail.com';

    const fakeModel = new FakeModel([
      okReply([
        {
          pairId: 'p1',
          score: 88,
          reason: 'Cả hai đều yêu thích ẩm thực đường phố và quán cà phê.',
        },
      ]),
    ]);

    const matcher = new CompanionMatcherService(prisma, fakeModel);
    const results = await matcher.scoreCandidates(
      ['food', 'cafe', 'Trần Thị Ngọc', aliceId],
      [
        {
          candidateKey: `${bobId}:${bobName}:${bobEmail}`,
          interests: ['cafe', 'street_food', bobName, bobEmail],
        },
      ],
    );

    expect(fakeModel.requests).toHaveLength(1);
    const serializedRequest = JSON.stringify(fakeModel.requests[0]);
    for (const forbidden of [
      aliceId,
      bobId,
      bobName,
      bobEmail,
      'khang.nguyen99',
      'Trần Thị Ngọc',
    ]) {
      expect(serializedRequest).not.toContain(forbidden);
    }
    const userMessage = fakeModel.requests[0]?.messages.find((m) => m.role === 'user');
    expect(userMessage?.content).toBe(
      JSON.stringify({
        userInterests: ['cafe', 'food'],
        candidates: [{ pairId: 'p1', interests: ['cafe', 'street_food'] }],
      }),
    );

    const match = results.get(`${bobId}:${bobName}:${bobEmail}`);
    expect(match).toEqual({
      status: 'available',
      score: 88,
      reason: 'Cả hai đều yêu thích ẩm thực đường phố và quán cà phê.',
    });
  });

  it('reuses symmetric cached scores across A→B and B→A without calling the model again', async () => {
    const { prisma } = makeInMemoryPrisma();
    const fakeModel = new FakeModel([
      okReply([
        {
          pairId: 'p1',
          score: 76,
          reason: 'Cùng thích lịch sử và cà phê yên tĩnh.',
        },
      ]),
    ]);

    const matcher = new CompanionMatcherService(prisma, fakeModel);

    const first = await matcher.scoreCandidates(
      ['history', 'cafe'],
      [{ candidateKey: 'bob', interests: ['cafe', 'art'] }],
    );
    expect(first.get('bob')?.score).toBe(76);
    expect(fakeModel.requests).toHaveLength(1);

    // Reverse direction (B → A) hits the exact same canonical cache key
    const second = await matcher.scoreCandidates(
      ['art', 'cafe'],
      [{ candidateKey: 'alice', interests: ['cafe', 'history'] }],
    );
    expect(second.get('alice')).toEqual({
      status: 'available',
      score: 76,
      reason: 'Cùng thích lịch sử và cà phê yên tĩnh.',
    });
    expect(fakeModel.requests).toHaveLength(1);
  });

  it('batches multiple distinct uncached candidates into one single model call', async () => {
    const { prisma } = makeInMemoryPrisma();
    const fakeModel = new FakeModel([
      okReply([
        { pairId: 'p1', score: 91, reason: 'Rất hợp gu cà phê và chụp ảnh.' },
        { pairId: 'p2', score: 54, reason: 'Khác sở thích chính nhưng dễ đi chung cuối tuần.' },
      ]),
    ]);

    const matcher = new CompanionMatcherService(prisma, fakeModel);
    const results = await matcher.scoreCandidates(
      ['cafe', 'photography'],
      [
        { candidateKey: 'c1', interests: ['cafe', 'photography'] },
        { candidateKey: 'c2', interests: ['cafe', 'photography'] }, // same tag set as c1 → deduplicated
        { candidateKey: 'c3', interests: ['nightlife', 'music'] },
      ],
    );

    expect(fakeModel.requests).toHaveLength(1);
    expect(results.get('c1')?.score).toBe(91);
    expect(results.get('c2')?.score).toBe(91);
    expect(results.get('c3')?.score).toBe(54);
  });

  it('returns unavailable (never an invented score) when the model errors or returns malformed output', async () => {
    const { prisma } = makeInMemoryPrisma();
    const failingModel = new FakeModel([
      () => {
        throw new ModelError('http', 'The model service answered HTTP 503', { status: 503 });
      },
    ]);

    const matcher = new CompanionMatcherService(prisma, failingModel);
    const res = await matcher.scoreCandidates(
      ['food'],
      [{ candidateKey: 'bob', interests: ['food', 'cafe'] }],
    );

    expect(res.get('bob')).toEqual({
      status: 'unavailable',
      score: null,
      reason: null,
    });

    // Malformed JSON / out-of-range score
    const badJson = parseCompanionMatchReply('not json at all', new Set(['p1']));
    expect(badJson).toBeNull();

    const outOfRange = parseCompanionMatchReply(
      JSON.stringify({
        matches: [
          { pairId: 'p1', score: 140, reason: 'Too high' },
          { pairId: 'p2', score: 70, reason: '  Hợp gu   lịch sử\nvà ẩm thực  ' },
        ],
      }),
      new Set(['p1', 'p2']),
    );
    expect(outOfRange?.has('p1')).toBe(false);
    expect(outOfRange?.get('p2')).toEqual({
      score: 70,
      reason: 'Hợp gu lịch sử và ẩm thực',
    });

    // Request builder never sets tools
    const req = buildCompanionMatchRequest(['cafe'], [{ pairId: 'p1', interests: ['food'] }]);
    expect(req.tools).toEqual([]);
  });
});
