import type { PlaceCatalog } from '../catalog/place-catalog';
import type { PlanRequest } from '../domain/types';
import type { Candidate, FrameSlot } from './agent-service';

// Stage 1's answer: 8–12 candidate places, each scored 0–10 for every member with one sentence of
// reasoning, and the frame of the day. The schema checks the shape; code then checks it against
// the request and the catalog. Each problem is one issue, sent back to the model in a repair round.

export const MIN_CANDIDATES = 8;
export const MAX_CANDIDATES = 12;

export interface ProposalCheck {
  /** The valid part of the answer: never an unknown place, a duplicate or a missing score. */
  proposal?: { candidates: Candidate[]; frame: FrameSlot[] };
  /** Empty when the answer is a valid proposal. */
  issues: string[];
}

/* eslint-disable @typescript-eslint/no-unused-vars -- stub until the code commit */
export function checkProposal(
  input: unknown,
  request: Pick<PlanRequest, 'dates' | 'members'>,
  catalog: Pick<PlaceCatalog, 'get' | 'isCandidate'>,
): ProposalCheck {
  throw new Error('not implemented');
}
/* eslint-enable @typescript-eslint/no-unused-vars */
