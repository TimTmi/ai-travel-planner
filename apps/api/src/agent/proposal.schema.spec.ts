import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import type { Place } from '../domain/types';
import { checkProposal } from './proposal.schema';

const catalog = fixtureCatalog();
const SAT = '2026-12-12';
const request = {
  dates: [SAT],
  members: [
    { label: 'm1' as const, capVnd: null, interests: [] },
    { label: 'm2' as const, capVnd: null, interests: [] },
  ],
};
/** The fixture's nine places that can be scheduled. */
const PLACES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099', 'p128'];

function candidate(placeId: string, members = ['m1', 'm2']) {
  return { placeId, scores: members.map((member) => ({ member, score: 7, reason: 'Fits.' })) };
}

function answer(placeIds = PLACES.slice(0, 8), frame?: unknown[]) {
  return {
    candidates: placeIds.map((id) => candidate(id)),
    frame: frame ?? [{ date: SAT, timeOfDay: 'morning', placeIds: placeIds.slice(0, 2) }],
  };
}

describe('checkProposal', () => {
  it('accepts 8 to 12 schedulable places, scored for every member, and a frame of them', () => {
    const input = answer(PLACES);
    expect(checkProposal(input, request, catalog)).toEqual({ proposal: input, issues: [] });
    expect(checkProposal(answer(), request, catalog).issues).toEqual([]);
  });

  it('accepts a group of any size: 21 members, each scored', () => {
    const labels = Array.from({ length: 21 }, (_, i) => `m${i + 1}` as const);
    const big = {
      dates: [SAT],
      members: labels.map((label) => ({ label, capVnd: null, interests: [] })),
    };
    const places = PLACES.slice(0, 8);

    const result = checkProposal(
      { ...answer(places), candidates: places.map((id) => candidate(id, labels)) },
      big,
      catalog,
    );

    expect(result.issues).toEqual([]);
    expect(result.proposal?.candidates[0]?.scores).toHaveLength(21);
  });

  it('refuses fewer than 8 places, and keeps them', () => {
    const result = checkProposal(answer(PLACES.slice(0, 7)), request, catalog);
    expect(result.issues).toEqual(['candidates: 7 places, expected 8 to 12']);
    expect(result.proposal?.candidates).toHaveLength(7);
  });

  it('refuses more than 12 places, and keeps the first 12', () => {
    const anyPlace = {
      get: (id: string) => ({ id }) as Place,
      isCandidate: () => true,
    };
    const ids = Array.from({ length: 13 }, (_, i) => `p${100 + i}`);
    const result = checkProposal(answer(ids), request, anyPlace);
    expect(result.issues).toEqual(['candidates: 13 places, expected 8 to 12']);
    expect(result.proposal?.candidates.map((c) => c.placeId)).toEqual(ids.slice(0, 12));
  });

  it('refuses an invented place, one that cannot be scheduled and a repeat, and drops them', () => {
    const input = answer([...PLACES.slice(0, 7), 'p999', 'p901', 'p902', 'p001']);
    const result = checkProposal(input, request, catalog);
    expect(result.issues).toEqual([
      'candidates.7: no place p999',
      'candidates.8: p901 cannot be scheduled (no opening hours or no menu)',
      'candidates.9: p902 cannot be scheduled (no opening hours or no menu)',
      'candidates.10: p001 is listed twice',
    ]);
    expect(result.proposal?.candidates.map((c) => c.placeId)).toEqual(PLACES.slice(0, 7));
  });

  it('refuses scores missing a member, for a stranger or twice for one member, and drops them', () => {
    const input = answer();
    input.candidates[1] = candidate('p002', ['m1']);
    input.candidates[2] = candidate('p016', ['m1', 'm2', 'm9']);
    input.candidates[3] = candidate('p023', ['m1', 'm2', 'm1']);
    const result = checkProposal(input, request, catalog);
    expect(result.issues).toEqual([
      'candidates.1: no score for m2',
      'candidates.2: m9 is not a member of this run',
      'candidates.3: two scores for m1',
      'frame.0: p002 is not one of the candidates kept',
    ]);
    expect(result.proposal?.candidates.map((c) => c.placeId)).toEqual([
      'p001',
      'p037',
      'p053',
      'p098',
      'p099',
    ]);
  });

  it('refuses a frame on another date or naming a place it did not keep, and drops those', () => {
    const input = answer(PLACES.slice(0, 8), [
      { date: SAT, timeOfDay: 'morning', placeIds: ['p001', 'p128'] },
      { date: '2026-12-13', timeOfDay: 'evening', placeIds: ['p002'] },
      { date: SAT, timeOfDay: 'night', placeIds: ['p999'] },
    ]);
    const result = checkProposal(input, request, catalog);
    expect(result.issues).toEqual([
      'frame.0: p128 is not one of the candidates kept',
      'frame.1: 2026-12-13 is not a date of the request',
      'frame.2: p999 is not one of the candidates kept',
    ]);
    expect(result.proposal?.frame).toEqual([
      { date: SAT, timeOfDay: 'morning', placeIds: ['p001'] },
    ]);
  });

  it('keeps nothing from an answer that fails the schema, and names each problem', () => {
    const input = answer();
    const bad = {
      ...input,
      candidates: [
        { ...input.candidates[0], scores: [{ member: 'm1', score: 11, reason: 'Fits.' }] },
        { ...input.candidates[1], scores: [{ member: 'm1', score: 7.5, reason: ' ' }] },
      ],
      totalVnd: 0,
    };
    const result = checkProposal(bad, request, catalog);
    expect(result.proposal).toBeUndefined();
    expect(result.issues).toEqual([
      expect.stringMatching(/^candidates\.0\.scores\.0\.score: /),
      expect.stringMatching(/^candidates\.1\.scores\.0\.score: /),
      expect.stringMatching(/^candidates\.1\.scores\.0\.reason: /),
      '(root): Unrecognized key: "totalVnd"',
    ]);
  });
});
