import { Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException } from '../problems/problem.exception';
import { requireCallerUuid } from './plan-runs.controller';
import { PlanRunsService } from './plan-runs.service';
import {
  PlanSessionsService,
  validateOpenSessionBody,
  type PlanSessionResponse,
} from './plan-sessions.service';

// docs/contract/plan-sessions.md §2: 401 → 404 → invalid-json → validation.
@Controller('v1')
@UseGuards(SupabaseAuthGuard)
export class PlanSessionsController {
  constructor(
    private readonly planRuns: PlanRunsService,
    private readonly sessions: PlanSessionsService,
  ) {}

  @Post('groups/:groupId/plan-sessions')
  async open(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<PlanSessionResponse> {
    const callerId = requireCallerUuid(caller);
    const groupId = rawGroupId.toLowerCase();
    if (!(await this.planRuns.verifyGroupMembership(groupId, callerId))) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const body = await readJsonBody(req);
    return this.sessions.open(groupId, callerId, validateOpenSessionBody(body));
  }
}
