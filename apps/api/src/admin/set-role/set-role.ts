import { isUuid } from '../../groups/spending-cap.service';
import type { UserRole } from '../../generated/prisma/client';

// D18: a role is set only by us, with this script, never by an endpoint (docs/contract/profile.md).
// It takes the Supabase user id (the token's `sub`), so no email is ever stored or passed.

export const ROLES: readonly UserRole[] = ['MEMBER', 'BUSINESS', 'ADMIN'];

export const USAGE = 'Usage: pnpm set-role <supabase-user-id> <MEMBER|BUSINESS|ADMIN>';

export type SetRoleArgs =
  { ok: true; userId: string; role: UserRole } | { ok: false; error: string };

export function parseSetRoleArgs(argv: readonly string[]): SetRoleArgs {
  const [rawId, role] = argv;
  if (argv.length !== 2 || rawId === undefined || role === undefined) {
    return { ok: false, error: USAGE };
  }
  const userId = rawId.toLowerCase();
  if (!isUuid(userId)) return { ok: false, error: `Not a user id (UUID): ${rawId}\n${USAGE}` };
  if (!(ROLES as readonly string[]).includes(role)) {
    return { ok: false, error: `Unknown role: ${role}\n${USAGE}` };
  }
  return { ok: true, userId, role: role as UserRole };
}

export interface UserRoleStore {
  user: {
    upsert(args: {
      where: { id: string };
      create: { id: string; role: UserRole };
      update: { role: UserRole };
      select: { id: true; role: true };
    }): Promise<{ id: string; role: UserRole }>;
  };
}

/** Creates the User row if the person has not signed in to the app yet, as GET /v1/me/profile would. */
export async function setRole(
  store: UserRoleStore,
  userId: string,
  role: UserRole,
): Promise<{ id: string; role: UserRole }> {
  return store.user.upsert({
    where: { id: userId },
    create: { id: userId, role },
    update: { role },
    select: { id: true, role: true },
  });
}
