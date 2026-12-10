import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SESSION,
  itBehavesAsATool,
  resultOf,
  runContext,
} from '../../../test/helpers/tool-harness';
import type { MemberBudget } from '../../domain/types';
import { getProfileTool } from './get-profile';

describe('get_profile', () => {
  itBehavesAsATool(() => getProfileTool, {
    name: 'get_profile',
    valid: {},
    invalid: { args: { member: 'm1' }, field: 'member' },
    catalog: fixtureCatalog(),
  });

  it('gives each member’s label and interests, and no visited place before check-ins', async () => {
    expect(await resultOf(getProfileTool, {})).toEqual({
      members: [
        { member: 'm1', interests: ['history', 'architecture'], visitedPlaceIds: [] },
        { member: 'm2', interests: ['food', 'street_food'], visitedPlaceIds: [] },
      ],
    });
  });

  it('reads the members from the caller’s request, never the arguments', async () => {
    const one = { ...REQUEST, members: [{ label: 'm1' as const, capVnd: null, interests: [] }] };
    expect(await resultOf(getProfileTool, {}, runContext({ request: one }))).toEqual({
      members: [{ member: 'm1', interests: [], visitedPlaceIds: [] }],
    });
  });

  it('sends nothing else a member carries, no cap, and none of the session’s ids', async () => {
    const carrying = REQUEST.members.map((m, i) => ({
      ...m,
      name: `Khoa Nguyen ${i}`,
      email: `khoa${i}@example.com`,
      userId: `7d2f9c41-0000-4000-8000-00000000000${i}`,
    })) as MemberBudget[];
    const ctx = runContext({ request: { ...REQUEST, members: carrying } });

    const text = JSON.stringify(await resultOf(getProfileTool, {}, ctx));

    for (const secret of ['Khoa', 'example.com', '7d2f9c41', 'capVnd', '500000']) {
      expect(text).not.toContain(secret);
    }
    for (const id of Object.values(SESSION)) expect(text).not.toContain(id);
  });
});
