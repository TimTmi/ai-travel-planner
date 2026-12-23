import { Injectable } from '@nestjs/common';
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
}
