import { Injectable } from '@nestjs/common';
import { requestForModel } from '../agent/prompts';
import type { MemberLabel, PlanRequest } from '../domain/types';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import {
  runLogRows,
  type BlockedAnswer,
  type RunStage,
  type StageLog,
  type StageWarnings,
} from './run-log-rows';

// The run log (A8): each run's request, every prompt, every tool call as the model made it, the
// repair rounds, the violations blocked, the time, the tokens and the warnings. The plan-run
// endpoints (B7) start a run here, then record every stage, a failed one included, in the same
// transaction as the stage change (plan-runs.md §4 step 4, §5 step 5 and §5's failure paragraph).
// B7 lists RunLogService among its module's providers; it needs PrismaService, as AppModule has.

/** One entry of agent_runs.member_map: who a label is. Kept out of the request (plan-runs.md §2). */
export interface MemberMapEntry {
  label: MemberLabel;
  userId: string;
}

export interface NewRun {
  groupId: string;
  createdBy: string;
  /** Members as labels only. Stored as the model sees it: any other field is dropped. */
  request: PlanRequest;
  memberMap: MemberMapEntry[];
  /** The plan session the run was started in (D19), if any. Never reaches the model. */
  sessionId?: string | null;
}

/**
 * The caller's interactive transaction, the `tx` that `$transaction(async (tx) => …)` gives. The
 * client itself has `$connect`, which a transaction lacks, so passing it (and writing the log
 * outside the stage change's transaction) does not compile.
 */
export type RunLogTx = Prisma.TransactionClient & { $connect?: never };

@Injectable()
export class RunLogService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates the run (stage PROPOSING) and returns its id, the runId of the AgentSession. */
  async start(run: NewRun): Promise<string> {
    const { id } = await this.prisma.agentRun.create({
      data: {
        groupId: run.groupId,
        createdBy: run.createdBy,
        request: json(requestForModel(run.request)),
        memberMap: json(run.memberMap.map(({ label, userId }) => ({ label, userId }))),
        sessionId: run.sessionId ?? null,
      },
      select: { id: true },
    });
    return id;
  }

  /**
   * Logs one stage: a Proposal, a Draft or an AgentFailure. `tx` is the transaction that changes
   * the run's stage, so a run never moves on with its log missing, and a retried confirm never
   * starts from counts without the failed attempt. A stage whose usage does not continue the run's
   * stored counters (one built from stale usage) is refused, and fails the whole transaction.
   */
  async record(runId: string, stage: RunStage, outcome: StageLog, tx: RunLogTx): Promise<void> {
    // Holds the run's row until the caller's transaction ends: a second record on the same run
    // waits, then reads what this one wrote, so no number is reused and no entry is lost. A run
    // that does not exist locks nothing, and findUniqueOrThrow refuses it.
    await tx.$queryRaw`SELECT 1 FROM agent_runs WHERE id = ${runId}::uuid FOR UPDATE`;

    const run = await tx.agentRun.findUniqueOrThrow({
      where: { id: runId },
      select: {
        toolCalls: true,
        repairRounds: true,
        durationMs: true,
        inputTokens: true,
        outputTokens: true,
        warning: true,
        violationsBlocked: true,
      },
    });
    const last = await tx.modelPrompt.aggregate({ where: { runId }, _max: { seq: true } });
    const rows = runLogRows(runId, stage, outcome, {
      usage: {
        toolCalls: run.toolCalls,
        repairRounds: run.repairRounds,
        elapsedMs: run.durationMs,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
      },
      lastPromptSeq: last._max.seq ?? 0,
      // Written only by this service, in these shapes.
      warning: run.warning as StageWarnings | null,
      violationsBlocked: run.violationsBlocked as unknown as BlockedAnswer[],
    });

    await tx.modelPrompt.createMany({ data: rows.prompts });
    await tx.toolCall.createMany({ data: rows.toolCalls });
    const { warning, violationsBlocked, ...counters } = rows.run;
    await tx.agentRun.update({
      where: { id: runId },
      data: {
        ...counters,
        warning: warning ? json(warning) : Prisma.DbNull,
        violationsBlocked: json(violationsBlocked),
      },
    });
  }
}

/**
 * Our own plain data as a JSON column's value. Prisma's type wants an index signature, which an
 * interface lacks, though any plain object is JSON to it.
 */
function json(value: object): Prisma.InputJsonValue {
  return value;
}
