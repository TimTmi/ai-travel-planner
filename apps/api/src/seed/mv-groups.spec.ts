import { describe, expect, it } from 'vitest';
import { INTERESTS } from '../domain/types';
import {
  GROUPS,
  MEMBER_LABELS,
  PROFILES,
  parseSeedArgs,
  seedMvGroups,
  type SeedStore,
} from './mv-groups';

// The set-up of docs/manual-vs-agent.md: the table must be one the API itself would accept, and
// the seed must write the same rows however often it runs.

const IDS = {
  m1: '11111111-1111-4111-8111-111111111111',
  m2: '22222222-2222-4222-8222-222222222222',
  m3: '33333333-3333-4333-8333-333333333333',
  m4: '44444444-4444-4444-8444-444444444444',
};

function memoryStore() {
  const users = new Map<string, readonly string[]>();
  const groups = new Map<string, { totalVnd: number; createdBy: string }>();
  const members = new Map<string, number | null>();
  const store: SeedStore = {
    upsertUser: (id, interests) => {
      users.set(id, interests);
      return Promise.resolve();
    },
    upsertGroup: (id, totalVnd, createdBy) => {
      groups.set(id, { totalVnd, createdBy });
      return Promise.resolve();
    },
    upsertMember: (groupId, userId, capVnd) => {
      members.set(`${groupId}/${userId}`, capVnd);
      return Promise.resolve();
    },
  };
  return { store, users, groups, members };
}

describe('the mv01–mv10 table', () => {
  it('has ten requests with distinct ids', () => {
    expect(GROUPS.map((g) => g.request)).toEqual([
      'mv01',
      'mv02',
      'mv03',
      'mv04',
      'mv05',
      'mv06',
      'mv07',
      'mv08',
      'mv09',
      'mv10',
    ]);
    expect(new Set(GROUPS.map((g) => g.id)).size).toBe(10);
  });

  it('gives each group 2 to 4 distinct members and caps the API would accept', () => {
    for (const group of GROUPS) {
      const labels = group.members.map((m) => m.label);
      expect(labels.length, group.request).toBeGreaterThanOrEqual(2);
      expect(labels.length, group.request).toBeLessThanOrEqual(4);
      expect(new Set(labels).size, group.request).toBe(labels.length);
      expect(Number.isSafeInteger(group.totalVnd) && group.totalVnd > 0).toBe(true);
      for (const { capVnd } of group.members) {
        // spending-cap.md §5: an integer from 0 to the group's total, or null.
        if (capVnd !== null) {
          expect(Number.isSafeInteger(capVnd) && capVnd >= 0, group.request).toBe(true);
          expect(capVnd, group.request).toBeLessThanOrEqual(group.totalVnd);
        }
      }
    }
  });

  it('uses only interest tags the profile API allows', () => {
    for (const label of MEMBER_LABELS) {
      for (const tag of PROFILES[label]) expect(INTERESTS).toContain(tag);
    }
  });
});

describe('parseSeedArgs', () => {
  it('takes four ids in order and --yes anywhere', () => {
    expect(parseSeedArgs(['--yes', IDS.m1, IDS.m2, IDS.m3, IDS.m4.toUpperCase()])).toEqual({
      ok: true,
      userIds: IDS,
      confirmed: true,
    });
    expect(parseSeedArgs([IDS.m1, IDS.m2, IDS.m3, IDS.m4])).toMatchObject({ confirmed: false });
  });

  it('refuses a wrong count, a non-UUID or a repeated id', () => {
    expect(parseSeedArgs([IDS.m1, IDS.m2, IDS.m3]).ok).toBe(false);
    expect(parseSeedArgs([IDS.m1, IDS.m2, IDS.m3, 'member4@travelplanner.test']).ok).toBe(false);
    expect(parseSeedArgs([IDS.m1, IDS.m2, IDS.m3, IDS.m1]).ok).toBe(false);
  });
});

describe('seedMvGroups', () => {
  it('writes the profiles, each group by its first member, and every cap', async () => {
    const { store, users, groups, members } = memoryStore();
    const lines = await seedMvGroups(store, IDS);

    expect(users.get(IDS.m2)).toEqual(['food', 'street_food']);
    expect(groups.get('84cd3e2f-d60b-45df-bfb6-65c707751cfe')).toEqual({
      totalVnd: 600_000,
      createdBy: IDS.m2,
    });
    expect(members.get(`bc255b18-8553-4c92-8250-ef15a8cbb8c8/${IDS.m1}`)).toBe(150_000);
    expect(members.get(`bc255b18-8553-4c92-8250-ef15a8cbb8c8/${IDS.m3}`)).toBeNull();
    expect(members.size).toBe(GROUPS.reduce((n, g) => n + g.members.length, 0));
    expect(lines[0]).toBe('mv01 → 4dfde57d-cb41-43cf-9b75-11c647e7bf52');
  });

  it('uses the same fixed group ids on a second run, so it adds no group', async () => {
    const { store, groups } = memoryStore();
    const first = await seedMvGroups(store, IDS);
    const second = await seedMvGroups(store, IDS);
    expect(second).toEqual(first);
    expect(groups.size).toBe(10);
  });
});
