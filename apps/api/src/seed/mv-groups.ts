import type { Interest } from '../domain/types';

// The set-up of docs/manual-vs-agent.md (PA#5 C1): the profiles of the marking accounts
// member1–member4 and one group per request mv01–mv10, with its total, members and caps. Run by
// us against the deployment's database (main.ts); never by an endpoint or a test of the app.
// Group ids are fixed, so a second run updates the same rows instead of adding groups.

export type MemberLabel = 'm1' | 'm2' | 'm3' | 'm4';

export const MEMBER_LABELS: readonly MemberLabel[] = ['m1', 'm2', 'm3', 'm4'];

export const PROFILES: Readonly<Record<MemberLabel, readonly Interest[]>> = {
  m1: ['history', 'culture'],
  m2: ['food', 'street_food'],
  m3: ['shopping', 'entertainment'],
  m4: ['nature', 'photography'],
};

export interface SeedGroup {
  request: string;
  id: string;
  totalVnd: number;
  /** In order; the first one creates the group. A cap of null is no cap. */
  members: readonly { label: MemberLabel; capVnd: number | null }[];
}

export const GROUPS: readonly SeedGroup[] = [
  {
    request: 'mv01',
    id: '4dfde57d-cb41-43cf-9b75-11c647e7bf52',
    totalVnd: 800_000,
    members: [
      { label: 'm1', capVnd: 300_000 },
      { label: 'm2', capVnd: null },
    ],
  },
  {
    request: 'mv02',
    id: '69da2a54-ad71-4183-9574-f333c8d19528',
    totalVnd: 2_400_000,
    members: [
      { label: 'm1', capVnd: null },
      { label: 'm2', capVnd: null },
      { label: 'm3', capVnd: null },
      { label: 'm4', capVnd: null },
    ],
  },
  {
    request: 'mv03',
    id: 'bc255b18-8553-4c92-8250-ef15a8cbb8c8',
    totalVnd: 900_000,
    members: [
      { label: 'm1', capVnd: 150_000 },
      { label: 'm2', capVnd: 300_000 },
      { label: 'm3', capVnd: null },
    ],
  },
  {
    request: 'mv04',
    id: '84cd3e2f-d60b-45df-bfb6-65c707751cfe',
    totalVnd: 600_000,
    members: [
      { label: 'm2', capVnd: 250_000 },
      { label: 'm3', capVnd: 250_000 },
    ],
  },
  {
    request: 'mv05',
    id: 'b7d615c8-b7aa-47e8-aa14-2bfad2f143b9',
    totalVnd: 300_000,
    members: [
      { label: 'm1', capVnd: 120_000 },
      { label: 'm3', capVnd: null },
    ],
  },
  {
    request: 'mv06',
    id: 'ae31eacd-10b6-4aab-bfe7-e966e4cbb940',
    totalVnd: 1_500_000,
    members: [
      { label: 'm2', capVnd: null },
      { label: 'm3', capVnd: null },
      { label: 'm4', capVnd: null },
    ],
  },
  {
    request: 'mv07',
    id: '61ed55e4-2eed-4408-8d5b-36301af2da0c',
    totalVnd: 1_000_000,
    members: [
      { label: 'm1', capVnd: 100_000 },
      { label: 'm2', capVnd: 150_000 },
      { label: 'm3', capVnd: null },
      { label: 'm4', capVnd: null },
    ],
  },
  {
    request: 'mv08',
    id: '31310ca5-ac01-4253-b2f9-b599dd997fe2',
    totalVnd: 1_800_000,
    members: [
      { label: 'm1', capVnd: null },
      { label: 'm4', capVnd: 700_000 },
    ],
  },
  {
    request: 'mv09',
    id: '8811a920-a660-4b1f-b831-9bae6e623fc0',
    totalVnd: 1_200_000,
    members: [
      { label: 'm1', capVnd: null },
      { label: 'm3', capVnd: 400_000 },
      { label: 'm4', capVnd: null },
    ],
  },
  {
    request: 'mv10',
    id: 'c3e67420-7adc-439c-8262-b0d5dc4e494a',
    totalVnd: 200_000,
    members: [
      { label: 'm2', capVnd: 80_000 },
      { label: 'm3', capVnd: null },
    ],
  },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SeedArgs =
  | { ok: true; userIds: Record<MemberLabel, string>; confirmed: boolean }
  | { ok: false; error: string };

export const USAGE =
  'Usage: node dist/seed/main.js <member1 id> <member2 id> <member3 id> <member4 id> [--yes]\n' +
  'The ids are the Supabase Auth user ids of the marking accounts member1–member4.';

/** Four distinct Supabase user ids in the order member1–member4, and `--yes` to write. */
export function parseSeedArgs(argv: readonly string[]): SeedArgs {
  const confirmed = argv.includes('--yes');
  const ids = argv.filter((arg) => arg !== '--yes').map((arg) => arg.toLowerCase());
  if (ids.length !== 4) return { ok: false, error: `Expected 4 user ids, got ${ids.length}.` };
  const bad = ids.find((id) => !UUID.test(id));
  if (bad !== undefined) return { ok: false, error: `Not a user id (UUID): ${bad}` };
  if (new Set(ids).size !== 4) return { ok: false, error: 'The 4 user ids must differ.' };
  const [m1, m2, m3, m4] = ids as [string, string, string, string];
  return { ok: true, userIds: { m1, m2, m3, m4 }, confirmed };
}

/** The writes a client must make; every one is an upsert, so the seed can run again. */
export interface SeedStore {
  upsertUser(id: string, interests: readonly Interest[]): Promise<void>;
  upsertGroup(id: string, totalVnd: number, createdBy: string): Promise<void>;
  upsertMember(groupId: string, userId: string, capVnd: number | null): Promise<void>;
}

/** Writes the profiles, then each group and its members; returns `mvXX → group id` lines. */
export async function seedMvGroups(
  store: SeedStore,
  userIds: Record<MemberLabel, string>,
): Promise<string[]> {
  for (const label of MEMBER_LABELS) await store.upsertUser(userIds[label], PROFILES[label]);
  const lines: string[] = [];
  for (const group of GROUPS) {
    const creator = group.members[0];
    if (creator === undefined) throw new Error(`${group.request} has no members.`);
    await store.upsertGroup(group.id, group.totalVnd, userIds[creator.label]);
    for (const member of group.members) {
      await store.upsertMember(group.id, userIds[member.label], member.capVnd);
    }
    lines.push(`${group.request} → ${group.id}`);
  }
  return lines;
}
