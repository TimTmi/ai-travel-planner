import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { requireCallerUuid } from '../plans/plan-runs.controller';
import { PlanRunsService } from '../plans/plan-runs.service';
import { ProblemException } from '../problems/problem.exception';
import { parseStopIndex, parseStopReportBody } from './report-body';
import {
  ReportsService,
  reportedStop,
  type RunLogResponse,
  type StopReportResponse,
} from './reports.service';

// docs/contract/reports.md. Every endpoint requires Supabase Auth. A report's checks run in the
// contract's order (§3): 401 → 404 → 409 → 428/412 → the stop (404) → invalid-json → validation,
// with readJsonBody only after every check on the plan.
@Controller('v1')
@UseGuards(SupabaseAuthGuard)
export class ReportsController {
  constructor(
    private readonly planRuns: PlanRunsService,
    private readonly reports: ReportsService,
  ) {}

  @Post('plans/:planId/stops/:stopIndex/reports')
  async report(
    @Param('planId') rawPlanId: string,
    @Param('stopIndex') rawStopIndex: string,
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest & { headers: { 'if-match'?: string } },
  ): Promise<StopReportResponse> {
    const callerId = requireCallerUuid(caller);
    const stopIndex = parseStopIndex(rawStopIndex);
    if (stopIndex === null) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    // A SAVED plan for any current member; a DRAFT for its creator only, others 404 (§3 step 2).
    const plan = await this.planRuns.loadPlanForMutation(rawPlanId.toLowerCase(), callerId, 'edit');
    if (plan.status !== 'SAVED') {
      throw new ProblemException('plan-not-saved', 'Only a saved plan’s stops can be reported.');
    }
    this.planRuns.requireVersion(plan, req.headers['if-match'], 'stop.report_conflict');
    const stop = reportedStop(plan.schedule, stopIndex);

    const body = parseStopReportBody(await readJsonBody(req));
    return this.reports.create(plan, stop, body, callerId);
  }

  @Get('reports')
  list(@CurrentUser() caller: AuthenticatedUser): Promise<{ reports: StopReportResponse[] }> {
    return this.reports.list(requireCallerUuid(caller));
  }

  @Get('plan-runs/:runId/log')
  runLog(
    @Param('runId') rawRunId: string,
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<RunLogResponse> {
    return this.reports.runLog(rawRunId.toLowerCase(), requireCallerUuid(caller));
  }
}
