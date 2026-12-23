import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { INTERESTS, type Interest } from '../domain/types';
import { MODEL_ID } from '../model/fireworks';
import {
  MODEL_CLIENT,
  ModelError,
  type ModelClient,
  type ModelRequest,
} from '../model/model-client';
import { errorFields, logger } from '../observability/logger';
import { PrismaService } from '../prisma.service';

export interface CompanionMatchResult {
  status: 'available' | 'unavailable';
  score: number | null;
  reason: string | null;
}

export interface CompanionMatchInput {
  candidateKey: string;
  interests: readonly string[];
}

const ALLOWED_INTEREST_SET = new Set<string>(INTERESTS);
const MODEL_TIMEOUT_MS = 20_000;
const MAX_REASON_LENGTH = 200;

/** Fireworks GLM 5.3 Flash list price (README.md): $0.15/1M input, $0.50/1M output. */
const INPUT_USD_PER_MILLION = 0.15;
const OUTPUT_USD_PER_MILLION = 0.5;

const matchReplySchema = z.object({
  matches: z.array(
    z.object({
      pairId: z.string().min(1),
      score: z.number().finite(),
      reason: z.string(),
    }),
  ),
});

export function normalizeInterestTags(tags: readonly string[]): Interest[] {
  const unique = new Set<Interest>();
  for (const tag of tags) {
    if (ALLOWED_INTEREST_SET.has(tag)) {
      unique.add(tag as Interest);
    }
  }
  return Array.from(unique).sort();
}

/**
 * Symmetric canonical key for two interest-tag lists so A↔B and B↔A share one cache entry.
 * Contains only allowlisted interest tags — never user IDs, names, or emails.
 */
export function buildMatchCacheKey(tagsA: readonly string[], tagsB: readonly string[]): string {
  const a = normalizeInterestTags(tagsA).join(',');
  const b = normalizeInterestTags(tagsB).join(',');
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

export function estimateMatchCostUsd(inputTokens: number, outputTokens: number): number {
  const raw =
    (inputTokens * INPUT_USD_PER_MILLION + outputTokens * OUTPUT_USD_PER_MILLION) / 1_000_000;
  return Number(raw.toFixed(6));
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? (fenced[1] ?? '').trim() : trimmed;
}

function sanitizeReason(raw: string): string | null {
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  if (singleLine.length === 0) return null;
  return [...singleLine].slice(0, MAX_REASON_LENGTH).join('');
}

function unavailableMatch(): CompanionMatchResult {
  return { status: 'unavailable', score: null, reason: null };
}

export function buildCompanionMatchRequest(
  callerTags: readonly Interest[],
  uncachedPairs: readonly { pairId: string; interests: readonly Interest[] }[],
): ModelRequest {
  const systemPrompt = [
    'You score travel-companion compatibility for weekend trips in Ho Chi Minh City.',
    'You receive ONLY anonymous interest-tag lists (never names, IDs, or emails).',
    'Return ONLY valid JSON with no markdown or extra prose in this exact shape:',
    '{"matches":[{"pairId":"p1","score":82,"reason":"Một câu tiếng Việt ngắn gọn giải thích mức độ hợp gu."}]}',
    'Rules:',
    '- Return one entry for every pairId in candidates.',
    '- score must be an integer from 0 to 100 based strictly on overlapping or complementary travel interests.',
    '- reason must be one concise natural Vietnamese sentence (<= 160 characters) referencing only the interest concepts translated into natural Vietnamese (e.g., "ẩm thực đường phố", "cà phê", "chụp ảnh", "lịch sử"); never include raw English tag keys such as "street_food" or "cafe".',
  ].join('\n');

  const userPayload = {
    userInterests: callerTags,
    candidates: uncachedPairs.map((pair) => ({
      pairId: pair.pairId,
      interests: pair.interests,
    })),
  };

  return {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(userPayload) },
    ],
    tools: [],
  };
}

export function parseCompanionMatchReply(
  text: string | null,
  expectedPairIds: ReadonlySet<string>,
): Map<string, { score: number; reason: string }> | null {
  if (text === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(stripMarkdownFences(text));
  } catch {
    return null;
  }

  const parsed = matchReplySchema.safeParse(json);
  if (!parsed.success) return null;

  const scores = new Map<string, { score: number; reason: string }>();
  for (const item of parsed.data.matches) {
    if (!expectedPairIds.has(item.pairId)) continue;
    if (item.score < 0 || item.score > 100) continue;
    const reason = sanitizeReason(item.reason);
    if (reason === null) continue;
    scores.set(item.pairId, {
      score: Math.round(item.score),
      reason,
    });
  }

  return scores;
}

@Injectable()
export class CompanionMatcherService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MODEL_CLIENT) private readonly model: ModelClient,
  ) {}

  /**
   * Scores up to 20 candidates using symmetric PostgreSQL cache + one batched model call for
   * uncached tag pairs. Never sends PII to the model and never invents a score on failure.
   */
  async scoreCandidates(
    callerInterests: readonly string[],
    candidates: readonly CompanionMatchInput[],
  ): Promise<Map<string, CompanionMatchResult>> {
    const results = new Map<string, CompanionMatchResult>();
    if (candidates.length === 0) return results;

    const normalizedCaller = normalizeInterestTags(callerInterests);
    const candidatePairs = candidates.map((candidate) => {
      const normalizedCandidate = normalizeInterestTags(candidate.interests);
      const pairKey = buildMatchCacheKey(normalizedCaller, normalizedCandidate);
      return {
        candidateKey: candidate.candidateKey,
        normalizedCandidate,
        pairKey,
      };
    });

    const uniquePairKeys = Array.from(new Set(candidatePairs.map((item) => item.pairKey)));
    const cachedRows = await this.prisma.companionMatchCache.findMany({
      where: { pairKey: { in: uniquePairKeys } },
      select: { pairKey: true, score: true, reason: true },
    });

    const resolvedByPairKey = new Map<string, { score: number; reason: string }>();
    for (const row of cachedRows) {
      resolvedByPairKey.set(row.pairKey, { score: row.score, reason: row.reason });
    }

    const uncachedMap = new Map<string, Interest[]>();
    for (const item of candidatePairs) {
      if (!resolvedByPairKey.has(item.pairKey) && !uncachedMap.has(item.pairKey)) {
        uncachedMap.set(item.pairKey, item.normalizedCandidate);
      }
    }

    const cachedCount = uniquePairKeys.length - uncachedMap.size;

    if (uncachedMap.size > 0) {
      const uncachedEntries = Array.from(uncachedMap.entries()).map(
        ([pairKey, interests], index) => ({
          pairId: `p${index + 1}`,
          pairKey,
          interests,
        }),
      );

      const request = buildCompanionMatchRequest(
        normalizedCaller,
        uncachedEntries.map(({ pairId, interests }) => ({ pairId, interests })),
      );
      const expectedPairIds = new Set(uncachedEntries.map((entry) => entry.pairId));
      const started = Date.now();

      try {
        const reply = await this.model.complete(request, AbortSignal.timeout(MODEL_TIMEOUT_MS));
        const durationMs = Date.now() - started;
        const parsed = parseCompanionMatchReply(reply.text, expectedPairIds);
        const costUsd = estimateMatchCostUsd(reply.usage.inputTokens, reply.usage.outputTokens);

        if (parsed === null) {
          logger.warn('companion.match_failed', {
            model: MODEL_ID,
            candidateCount: candidates.length,
            cachedCount,
            durationMs,
            inputTokens: reply.usage.inputTokens,
            outputTokens: reply.usage.outputTokens,
            costUsd,
            outcome: 'bad-response',
          });
        } else {
          const toStore: { pairKey: string; score: number; reason: string }[] = [];
          for (const entry of uncachedEntries) {
            const match = parsed.get(entry.pairId);
            if (!match) continue;
            resolvedByPairKey.set(entry.pairKey, match);
            toStore.push({ pairKey: entry.pairKey, score: match.score, reason: match.reason });
          }

          if (toStore.length > 0) {
            await this.prisma.companionMatchCache.createMany({
              data: toStore,
              skipDuplicates: true,
            });
          }

          logger.info('companion.match_scored', {
            model: MODEL_ID,
            candidateCount: candidates.length,
            cachedCount,
            scoredCount: toStore.length,
            durationMs,
            inputTokens: reply.usage.inputTokens,
            outputTokens: reply.usage.outputTokens,
            costUsd,
            outcome: 'ok',
          });
        }
      } catch (err) {
        const durationMs = Date.now() - started;
        const outcome = err instanceof ModelError && err.kind === 'aborted' ? 'timeout' : 'error';
        logger.warn('companion.match_failed', {
          model: MODEL_ID,
          candidateCount: candidates.length,
          cachedCount,
          durationMs,
          outcome,
          error: errorFields(err),
        });
      }
    }

    for (const item of candidatePairs) {
      const scored = resolvedByPairKey.get(item.pairKey);
      results.set(
        item.candidateKey,
        scored
          ? { status: 'available', score: scored.score, reason: scored.reason }
          : unavailableMatch(),
      );
    }

    return results;
  }
}
