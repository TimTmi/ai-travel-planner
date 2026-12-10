import { describe, expectTypeOf, it } from 'vitest';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma.service';
import type { RunLogService, RunLogTx } from './run-log.service';

// What record runs in, checked by the compiler (pnpm typecheck): these lines are types only, so a
// wrong type fails tsc, not vitest. The run's stage change and its log must commit together, so
// record takes the caller's interactive transaction and refuses the client itself.

describe('RunLogService.record: the transaction it takes', () => {
  it('is RunLogTx', () => {
    expectTypeOf<Parameters<RunLogService['record']>[3]>().toEqualTypeOf<RunLogTx>();
  });

  it('takes the interactive transaction ($transaction’s callback gets one)', () => {
    expectTypeOf<Prisma.TransactionClient>().toExtend<RunLogTx>();
  });

  it('refuses the client itself, which would write outside the caller’s transaction', () => {
    expectTypeOf<PrismaService>().not.toExtend<RunLogTx>();
  });
});
