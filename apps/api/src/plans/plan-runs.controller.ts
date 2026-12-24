import { Controller, Get, HttpCode, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { isUuid } from '../groups/spending-cap.service';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException } from '../problems/problem.exception';
import {
  PlanRunsService,
  validateConfirmBody,
  validateManualScheduleBody,
  type ConfirmRunResponse,
  type PlanDetailResponse,
  type PlanRunProposalResponse,
} from './plan-runs.service';

/** The part of the response a handler sets a header on (no import from the transitive 'express'). */
interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

/** plan-runs.md §3: a single plan's version as a strong ETag, the value If-Match sends back. */
function withETag(res: HeaderResponse, plan: PlanDetailResponse): PlanDetailResponse {
  res.setHeader('ETag', `"${plan.version}"`);
  return plan;
}

export function requireCallerUuid(caller: AuthenticatedUser): string {
  const callerId = caller.id.toLowerCase();
  if (!isUuid(callerId)) {
    throw new ProblemException('unauthenticated', 'The access token subject is invalid.');
  }
  return callerId;
}

// docs/contract/plan-runs.md. Every endpoint requires Supabase Auth; JSON bodies are read via
// readJsonBody strictly after authentication, ownership, and stage/status checks.
@Controller('v1')
@UseGuards(SupabaseAuthGuard)
export class PlanRunsController {
  constructor(private readonly planRuns: PlanRunsService) {}

  @Post('groups/:groupId/plan-runs')
  async startRun(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<PlanRunProposalResponse> {
    const callerId = requireCallerUuid(caller);
    const groupId = rawGroupId.toLowerCase();

    const isMember = await this.planRuns.verifyGroupMembership(groupId, callerId);
    if (!isMember) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const body = await readJsonBody(req);
    return this.planRuns.startRun(groupId, callerId, body);
  }

  @Post('plan-runs/:runId/confirm')
  async confirmRun(
    @Param('runId') rawRunId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<ConfirmRunResponse> {
    const callerId = requireCallerUuid(caller);
    const run = await this.planRuns.loadRunForConfirm(rawRunId.toLowerCase(), callerId);

    const body = await readJsonBody(req);
    const candidateIds = new Set((run.proposal?.candidates ?? []).map((c) => c.placeId));
    const { pins, removals } = validateConfirmBody(body, candidateIds);

    return this.planRuns.confirmRun(run, callerId, pins, removals);
  }

  // §6: 401 → 404 → 428/412 → invalid-json → validation. The version is checked after ownership
  // and before the body is read.
  @Put('plans/:planId')
  async editPlan(
    @Param('planId') rawPlanId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest & { headers: { 'if-match'?: string } },
    @Res({ passthrough: true }) res: HeaderResponse,
  ): Promise<PlanDetailResponse> {
    const callerId = requireCallerUuid(caller);
    const plan = await this.planRuns.loadPlanForMutation(rawPlanId.toLowerCase(), callerId, 'edit');
    const expectedVersion = this.planRuns.requireVersion(plan, req.headers['if-match']);

    const body = await readJsonBody(req);
    const allowedLabels = new Set<string>(plan.memberMap.map((m) => m.label));
    const schedule = validateManualScheduleBody(body, allowedLabels);

    return withETag(res, await this.planRuns.editPlan(plan, schedule, expectedVersion));
  }

  @Post('plans/:planId/save')
  @HttpCode(200)
  async savePlan(
    @Param('planId') rawPlanId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Res({ passthrough: true }) res: HeaderResponse,
  ): Promise<PlanDetailResponse> {
    const callerId = requireCallerUuid(caller);
    return withETag(res, await this.planRuns.savePlan(rawPlanId.toLowerCase(), callerId));
  }

  @Post('groups/:groupId/plans')
  async createManualPlan(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<PlanDetailResponse> {
    const callerId = requireCallerUuid(caller);
    const groupId = rawGroupId.toLowerCase();
    if (!(await this.planRuns.verifyGroupMembership(groupId, callerId))) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    const body = await readJsonBody(req);
    return this.planRuns.createManualPlan(groupId, callerId, body);
  }

  @Get('groups/:groupId/plans')
  async listPlans(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<{ plans: PlanDetailResponse[] }> {
    const callerId = requireCallerUuid(caller);
    const plans = await this.planRuns.listGroupPlans(rawGroupId.toLowerCase(), callerId);
    return { plans };
  }

  @Get('plans/:planId')
  async getPlan(
    @Param('planId') rawPlanId: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Res({ passthrough: true }) res: HeaderResponse,
  ): Promise<PlanDetailResponse> {
    const callerId = requireCallerUuid(caller);
    return withETag(res, await this.planRuns.getPlan(rawPlanId.toLowerCase(), callerId));
  }
}
