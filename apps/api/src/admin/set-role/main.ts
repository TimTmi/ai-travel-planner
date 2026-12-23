import { PrismaService } from '../../prisma.service';
import { parseSetRoleArgs, setRole } from './set-role';

// Sets one user's role (D18). From the repository root, against the database in DATABASE_URL
// (the root .env locally; set DATABASE_URL in the shell for production, which takes precedence):
//   pnpm set-role <supabase-user-id> BUSINESS
// The user id is on Supabase's Authentication → Users page. Exit codes: 0 done, 2 bad arguments,
// 1 database error.

async function main(): Promise<void> {
  const args = parseSetRoleArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(args.error);
    process.exitCode = 2;
    return;
  }
  const prisma = new PrismaService();
  try {
    const user = await setRole(prisma, args.userId, args.role);
    console.log(`${user.id} is now ${user.role}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
