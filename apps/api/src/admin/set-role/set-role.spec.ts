import { describe, expect, it, vi } from 'vitest';
import { parseSetRoleArgs, setRole, USAGE, type UserRoleStore } from './set-role';

const ID = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';

describe('parseSetRoleArgs', () => {
  it.each(['MEMBER', 'BUSINESS', 'ADMIN'] as const)('accepts a user id and %s', (role) => {
    expect(parseSetRoleArgs([ID, role])).toEqual({ ok: true, userId: ID, role });
  });

  it('lowercases the user id, as the API does with the token sub', () => {
    expect(parseSetRoleArgs([ID.toUpperCase(), 'ADMIN'])).toEqual({
      ok: true,
      userId: ID,
      role: 'ADMIN',
    });
  });

  it.each([[[]], [[ID]], [[ID, 'ADMIN', 'extra']]])('rejects %j with the usage line', (argv) => {
    expect(parseSetRoleArgs(argv)).toEqual({ ok: false, error: USAGE });
  });

  it.each([['member1@travelplanner.test'], ['not-a-uuid'], ['']])(
    'rejects a user id that is not a UUID (%j), so no email is ever passed',
    (userId) => {
      const result = parseSetRoleArgs([userId, 'ADMIN']);
      expect(result.ok).toBe(false);
    },
  );

  it.each([['admin'], ['OWNER'], ['']])('rejects an unknown role %j', (role) => {
    const result = parseSetRoleArgs([ID, role]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(USAGE);
  });
});

describe('setRole', () => {
  it('upserts the role, creating the User row if the person never opened the app', async () => {
    const upsert = vi.fn().mockResolvedValue({ id: ID, role: 'BUSINESS' });
    const store: UserRoleStore = { user: { upsert } };

    await expect(setRole(store, ID, 'BUSINESS')).resolves.toEqual({ id: ID, role: 'BUSINESS' });
    expect(upsert).toHaveBeenCalledWith({
      where: { id: ID },
      create: { id: ID, role: 'BUSINESS' },
      update: { role: 'BUSINESS' },
      select: { id: true, role: true },
    });
  });
});
