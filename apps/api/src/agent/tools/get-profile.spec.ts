import { describe, expect, it, vi } from 'vitest';
import { fixtureCatalog } from '../../../test/helpers/fixture';
import {
  REQUEST,
  SESSION,
  errorOf,
  itBehavesAsATool,
  resultOf,
  runContext,
} from '../../../test/helpers/tool-harness';
import type { MemberBudget } from '../../domain/types';
import { toModelTool, type AgentTool } from '../tool';
import { getProfileTool } from './get-profile';

describe('get_profile', () => {
  itBehavesAsATool(() => getProfileTool, {
    name: 'get_profile',
    valid: { member: 'm1' },
    invalid: { args: { member: 1 }, field: 'member' },
    catalog: fixtureCatalog(),
  });

  it('gives the one member asked for: label and interests, and no visited place before check-ins', async () => {
    expect(await resultOf(getProfileTool, { member: 'm2' })).toEqual({
      member: 'm2',
      interests: ['food', 'street_food'],
      visitedPlaceIds: [],
    });
  });

  it('needs the member: the eval’s `member` is required', async () => {
    expect(await errorOf(getProfileTool, {})).toMatch(/^invalid arguments: member: /);
  });

  it('refuses an empty member before it runs, as the eval’s non-empty string does', async () => {
    expect(await errorOf(getProfileTool, { member: '' })).toMatch(/^invalid arguments: member: /);
    expect(toModelTool(getProfileTool).parameters).toMatchObject({
      properties: { member: { type: 'string', minLength: 1 } },
    });
  });

  it('reads the member from the caller’s request, never from anything the model names', async () => {
    const one = { ...REQUEST, members: [{ label: 'm1' as const, capVnd: null, interests: [] }] };
    expect(await resultOf(getProfileTool, { member: 'm1' }, runContext({ request: one }))).toEqual({
      member: 'm1',
      interests: [],
      visitedPlaceIds: [],
    });
  });

  it.each([
    ['another run’s label', 'm3'],
    ['the individual member’s name in the eval', 'me'],
    ['the session’s user id', SESSION.userId],
    ['a user id', '7d2f9c41-0000-4000-8000-000000000001'],
    ['a label in another case', 'M1'],
  ])('refuses %s as a tool error, naming the run’s members only', async (_, member) => {
    const { tool, run } = spied(getProfileTool);
    expect(await errorOf(tool, { member })).toBe(
      `${member} is not a member of this run; the members are m1, m2`,
    );
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('sends nothing else a member carries, no cap, and none of the session’s ids', async () => {
    const carrying = REQUEST.members.map((m, i) => ({
      ...m,
      name: `Khoa Nguyen ${i}`,
      email: `khoa${i}@example.com`,
      userId: `7d2f9c41-0000-4000-8000-00000000000${i}`,
    })) as MemberBudget[];
    const ctx = runContext({ request: { ...REQUEST, members: carrying } });

    for (const member of ['m1', 'm2']) {
      const text = JSON.stringify(await resultOf(getProfileTool, { member }, ctx));
      for (const secret of ['Khoa', 'example.com', '7d2f9c41', 'capVnd', '500000']) {
        expect(text).not.toContain(secret);
      }
      for (const id of Object.values(SESSION)) expect(text).not.toContain(id);
    }
  });
});

/** The tool with its handler spied on. */
function spied(tool: AgentTool) {
  const run = vi.fn((...args: Parameters<AgentTool['run']>) => tool.run(...args));
  return { tool: { ...tool, run }, run };
}
