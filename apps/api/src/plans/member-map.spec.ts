import { describe, expect, it } from 'vitest';
import { reconcileMemberMap, scheduleLabels } from './member-map';

const A = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const B = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const C = 'a3c5e7f9-1b2d-4f6a-8c0e-2d4f6a8b0c1e';
const D = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

describe('reconcileMemberMap (plan-runs.md §2, A07)', () => {
  const run = [
    { label: 'm1' as const, userId: A },
    { label: 'm2' as const, userId: B },
  ];

  it('keeps the map when the group has not changed', () => {
    expect(reconcileMemberMap(run, [B, A], ['m1', 'm2'])).toEqual(run);
  });

  it('adds members who joined after the others, by userId, with the next labels', () => {
    expect(reconcileMemberMap(run, [A, B, C, D], [])).toEqual([
      ...run,
      { label: 'm3', userId: D },
      { label: 'm4', userId: C },
    ]);
  });

  it('drops a member who left and never reuses a label still held in the schedule', () => {
    expect(reconcileMemberMap(run, [A, C], ['m2'])).toEqual([
      { label: 'm1', userId: A },
      { label: 'm3', userId: C },
    ]);
    // Dropped from the stored map earlier, m3 still holds items: the newcomer is m4.
    expect(reconcileMemberMap([{ label: 'm1', userId: A }], [A, C], ['m1', 'm3'])).toEqual([
      { label: 'm1', userId: A },
      { label: 'm4', userId: C },
    ]);
  });

  it('labels every member from m1 when the plan has no map yet', () => {
    expect(reconcileMemberMap([], [C, A], [])).toEqual([
      { label: 'm1', userId: A },
      { label: 'm2', userId: C },
    ]);
  });

  it('compares user ids case-insensitively', () => {
    expect(reconcileMemberMap(run, [A.toUpperCase(), B], [])).toEqual(run);
  });
});

describe('scheduleLabels', () => {
  it('reads the labels holding items, and nothing from a malformed schedule', () => {
    expect(
      scheduleLabels({ stops: [{ items: { m1: [], m3: ['x'] } }, { items: { m3: [] } }] }),
    ).toEqual(['m1', 'm3']);
    expect(scheduleLabels(null)).toEqual([]);
    expect(scheduleLabels({ stops: 'x' })).toEqual([]);
  });
});
