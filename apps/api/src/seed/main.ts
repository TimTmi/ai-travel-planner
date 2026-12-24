import { PrismaPg } from '@prisma/adapter-pg';
import { requireEnv } from '../env';
import { PrismaClient } from '../generated/prisma/client';
import { parseSeedArgs, seedMvGroups, USAGE, type SeedStore } from './mv-groups';

// Sets up docs/manual-vs-agent.md's profiles and groups (mv-groups.ts). It writes to the database
// DATABASE_URL names, so it shows that host and writes nothing without --yes. To aim it at the
// deployment's database, set DATABASE_URL for this one command only, which wins over the root
// .env (env.ts), and never run `pnpm test:contract` in that shell: it truncates every table.
//   pnpm --filter api build
//   DATABASE_URL='<hosted url>' node apps/api/dist/seed/main.js <m1> <m2> <m3> <m4> --yes

async function main(): Promise<void> {
  const args = parseSeedArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(`${args.error}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const url = requireEnv('DATABASE_URL');
  console.log(`Database host: ${new URL(url).hostname}`);
  if (!args.confirmed) {
    console.log('Nothing written. Check the host, then run again with --yes.');
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const lines = await prisma.$transaction(async (tx) => {
      const store: SeedStore = {
        async upsertUser(id, interests) {
          await tx.user.upsert({
            where: { id },
            create: { id, interests: [...interests] },
            update: { interests: [...interests] },
          });
        },
        async upsertGroup(id, totalVnd, createdBy) {
          await tx.group.upsert({
            where: { id },
            create: { id, totalVnd: BigInt(totalVnd), createdBy },
            update: { totalVnd: BigInt(totalVnd), createdBy },
          });
        },
        async upsertMember(groupId, userId, capVnd) {
          const cap = capVnd === null ? null : BigInt(capVnd);
          await tx.groupMember.upsert({
            where: { groupId_userId: { groupId, userId } },
            create: { groupId, userId, capVnd: cap },
            update: { capVnd: cap, updatedAt: new Date() },
          });
        },
      };
      return seedMvGroups(store, args.userIds);
    });
    for (const line of lines) console.log(line);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 3;
});
