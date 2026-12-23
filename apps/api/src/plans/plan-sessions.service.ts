import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { logger } from '../observability/logger';
import { metrics, type PlanSessionMode } from '../observability/metrics';
import { PrismaService } from '../prisma.service';
import { ProblemException } from '../problems/problem.exception';

export interface PlanSessionResponse {
  id: string;
  groupId: string;
  mode: PlanSessionMode;
  openedAt: string;
}

const MODES = new Set<string>(['agent', 'manual']);

/** A session closed by Save, as plan_session.saved reports it. */
export interface ClosedSession {
  id: string;
  groupId: string;
  mode: PlanSessionMode;
  openedAt: Date;
  savedAt: Date;
  durationMs: number;
  editsBeforeSave: number;
  violationsBlocked: number;
}

function modeOf(stored: 'AGENT' | 'MANUAL'): PlanSessionMode {
  return stored === 'AGENT' ? 'agent' : 'manual';
}

/** Problems the agent's own checks refused, over agent_runs.violations_blocked entries. */
function agentProblems(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  return raw.reduce<number>((sum, entry) => {
    const problems = (entry as { problems?: unknown } | null)?.problems;
    return sum + (Array.isArray(problems) ? problems.length : 0);
  }, 0);
}

export function validateOpenSessionBody(body: Record<string, unknown>): PlanSessionMode {
  const mode = body['mode'];
  if (typeof mode !== 'string' || !MODES.has(mode)) {
    throw new ProblemException('validation', '1 field is invalid', {
      errors: [{ pointer: '/mode', detail: 'must be "agent" or "manual"' }],
    });
  }
  return mode as PlanSessionMode;
}

// docs/contract/plan-sessions.md (D19, criterion 4). Every time is this server's; a session's log
// lines carry its id and group, never a user id.
@Injectable()
export class PlanSessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async open(
    groupId: string,
    callerId: string,
    mode: PlanSessionMode,
  ): Promise<PlanSessionResponse> {
    const session = await this.prisma.planSession.create({
      data: {
        groupId,
        createdBy: callerId,
        mode: mode === 'agent' ? 'AGENT' : 'MANUAL',
        openedAt: new Date(),
      },
    });
    const response: PlanSessionResponse = {
      id: session.id.toLowerCase(),
      groupId: session.groupId.toLowerCase(),
      mode,
      openedAt: session.openedAt.toISOString(),
    };

    metrics.planSession(mode, 'opened');
    logger.info('plan_session.opened', {
      sessionId: response.id,
      groupId: response.groupId,
      mode,
      openedAt: response.openedAt,
    });
    return response;
  }

  /**
   * The id of the caller's own open session in this group, of this mode (plan-runs.md §4, §9).
   * Anything else is one 400 at /sessionId, so the answer never tells whether a session exists.
   */
  async requireOpen(
    raw: unknown,
    callerId: string,
    groupId: string,
    mode: PlanSessionMode,
  ): Promise<string> {
    const refuse = (): never => {
      throw new ProblemException('validation', '1 field is invalid', {
        errors: [{ pointer: '/sessionId', detail: `must be an open ${mode} session of yours` }],
      });
    };
    if (typeof raw !== 'string' || !isUuid(raw.toLowerCase())) return refuse();
    const id = raw.toLowerCase();
    const session = await this.prisma.planSession.findUnique({ where: { id } });
    if (
      !session ||
      session.createdBy.toLowerCase() !== callerId ||
      session.groupId.toLowerCase() !== groupId ||
      modeOf(session.mode) !== mode ||
      session.savedAt !== null
    ) {
      return refuse();
    }
    return id;
  }

  /** One check of a plan of the session (plan-sessions.md §3). A closed session is not changed. */
  async countCheck(sessionId: string, check: { edit: boolean; violations: number }): Promise<void> {
    if (!check.edit && check.violations === 0) return;
    await this.prisma.planSession.updateMany({
      where: { id: sessionId, savedAt: null },
      data: {
        editsBeforeSave: { increment: check.edit ? 1 : 0 },
        violationsBlocked: { increment: check.violations },
      },
    });
  }

  /**
   * Closes the session in Save's transaction, once: savedAt and durationMs from this server's
   * clock, and for an agent session the problems its runs' own checks refused. Null when the
   * session was already closed by an earlier Save.
   */
  async close(tx: Prisma.TransactionClient, sessionId: string): Promise<ClosedSession | null> {
    await tx.$queryRaw`SELECT 1 FROM plan_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
    const session = await tx.planSession.findUnique({ where: { id: sessionId } });
    if (!session || session.savedAt !== null) return null;

    const runs =
      session.mode === 'AGENT'
        ? await tx.agentRun.findMany({ where: { sessionId }, select: { violationsBlocked: true } })
        : [];
    const fromRuns = runs.reduce((sum, run) => sum + agentProblems(run.violationsBlocked), 0);
    const savedAt = new Date();
    const updated = await tx.planSession.update({
      where: { id: sessionId },
      data: {
        savedAt,
        durationMs: savedAt.getTime() - session.openedAt.getTime(),
        violationsBlocked: { increment: fromRuns },
      },
    });
    return {
      id: updated.id.toLowerCase(),
      groupId: updated.groupId.toLowerCase(),
      mode: modeOf(updated.mode),
      openedAt: updated.openedAt,
      savedAt,
      durationMs: updated.durationMs ?? 0,
      editsBeforeSave: updated.editsBeforeSave,
      violationsBlocked: updated.violationsBlocked,
    };
  }

  /** plan_session.saved: the line criterion 4's times are read from. Call after the commit. */
  logSaved(session: ClosedSession, planId: string, runId: string | null): void {
    metrics.planSession(session.mode, 'saved');
    logger.info('plan_session.saved', {
      sessionId: session.id,
      groupId: session.groupId,
      mode: session.mode,
      planId,
      runId: runId ?? undefined,
      openedAt: session.openedAt.toISOString(),
      savedAt: session.savedAt.toISOString(),
      durationMs: session.durationMs,
      editsBeforeSave: session.editsBeforeSave,
      violationsBlocked: session.violationsBlocked,
    });
  }
}
