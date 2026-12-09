import { z } from 'zod';
import type { PlaceCatalog } from '../catalog/place-catalog';
import type { PlanRequest } from '../domain/types';
import { TIMES_OF_DAY, type Candidate, type FrameSlot } from './agent-service';

// Stage 1's answer: 8–12 candidate places, each scored 0–10 for every member with one sentence of
// reasoning, and the frame of the day. The schema checks the shape; code then checks it against
// the request and the catalog. Each problem is one issue, sent back to the model in a repair round.

const memberLabel = z.string().regex(/^m[1-9]\d*$/, 'expected a member label such as m1');

export const proposalSchema = z.strictObject({
  candidates: z
    .array(
      z.strictObject({
        placeId: z.string().min(1),
        scores: z
          .array(
            z.strictObject({
              member: memberLabel,
              score: z.int().min(0).max(10),
              reason: z.string().trim().min(1).max(200),
            }),
          )
          .max(20),
      }),
    )
    .max(30),
  frame: z
    .array(
      z.strictObject({
        date: z.iso.date(),
        timeOfDay: z.enum(TIMES_OF_DAY),
        placeIds: z.array(z.string().min(1)).max(30),
      }),
    )
    .max(50),
});

export const MIN_CANDIDATES = 8;
export const MAX_CANDIDATES = 12;

export interface ProposalCheck {
  /** The valid part of the answer: never an unknown place, a duplicate or a missing score. */
  proposal?: { candidates: Candidate[]; frame: FrameSlot[] };
  /** Empty when the answer is a valid proposal. */
  issues: string[];
}

/**
 * Checks an answer that passed JSON parsing. An answer that fails the schema keeps nothing. One
 * that passes keeps its valid entries (at most 12), so a proposal cut short by a limit never
 * names a place that cannot be scheduled.
 */
export function checkProposal(
  input: unknown,
  request: Pick<PlanRequest, 'dates' | 'members'>,
  catalog: Pick<PlaceCatalog, 'get' | 'isCandidate'>,
): ProposalCheck {
  const parsed = proposalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  const issues: string[] = [];
  const labels = request.members.map((m) => m.label as string);
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  const count = parsed.data.candidates.length;
  if (count < MIN_CANDIDATES || count > MAX_CANDIDATES) {
    issues.push(`candidates: ${count} places, expected ${MIN_CANDIDATES} to ${MAX_CANDIDATES}`);
  }

  parsed.data.candidates.forEach((c, i) => {
    const at = `candidates.${i}`;
    const before = issues.length;
    const place = catalog.get(c.placeId);
    if (!place) issues.push(`${at}: no place ${c.placeId}`);
    else if (!catalog.isCandidate(place)) {
      issues.push(`${at}: ${c.placeId} cannot be scheduled (no opening hours or no menu)`);
    } else if (seen.has(c.placeId)) issues.push(`${at}: ${c.placeId} is listed twice`);

    const scored = c.scores.map((s) => s.member);
    for (const label of scored.filter((m, k) => scored.indexOf(m) !== k)) {
      issues.push(`${at}: two scores for ${label}`);
    }
    for (const label of scored.filter((m) => !labels.includes(m))) {
      issues.push(`${at}: ${label} is not a member of this run`);
    }
    for (const label of labels.filter((m) => !scored.includes(m))) {
      issues.push(`${at}: no score for ${label}`);
    }

    seen.add(c.placeId);
    if (issues.length === before && candidates.length < MAX_CANDIDATES) {
      candidates.push(c as Candidate);
    }
  });

  const kept = new Set(candidates.map((c) => c.placeId));
  const dates = new Set(request.dates);
  const frame: FrameSlot[] = [];
  parsed.data.frame.forEach((slot, i) => {
    const at = `frame.${i}`;
    if (!dates.has(slot.date)) {
      issues.push(`${at}: ${slot.date} is not a date of the request`);
      return;
    }
    const placeIds = slot.placeIds.filter((id) => {
      if (kept.has(id)) return true;
      issues.push(`${at}: ${id} is not one of the candidates kept`);
      return false;
    });
    if (placeIds.length > 0) frame.push({ ...slot, placeIds });
  });

  return { proposal: { candidates, frame }, issues };
}
