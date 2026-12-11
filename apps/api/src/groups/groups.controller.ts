import { Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException } from '../problems/problem.exception';
import {
  GroupsService,
  type GroupResponse,
  type GroupSummaryResponse,
  type RotatedInviteTokenResponse,
} from './groups.service';
import { isUuid } from './spending-cap.service';

const TOTAL_VND_RULE = `must be an integer from 0 to ${Number.MAX_SAFE_INTEGER}`;
const INVITE_TOKEN_RULE = 'must be a non-empty string';

function requireCallerUuid(caller: AuthenticatedUser): string {
  const callerId = caller.id.toLowerCase();
  if (!isUuid(callerId)) {
    throw new ProblemException('unauthenticated', 'The access token subject is invalid.');
  }
  return callerId;
}

function parseTotalVnd(body: Record<string, unknown>): bigint {
  const value = body['totalVnd'];
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  throw new ProblemException('validation', '1 field is invalid', {
    errors: [{ pointer: '/totalVnd', detail: TOTAL_VND_RULE }],
  });
}

function parseInviteToken(body: Record<string, unknown>): string {
  const value = body['inviteToken'];
  if (typeof value === 'string' && value.trim().length > 0 && !value.includes('\u0000')) {
    return value;
  }
  throw new ProblemException('validation', '1 field is invalid', {
    errors: [{ pointer: '/inviteToken', detail: INVITE_TOKEN_RULE }],
  });
}

// docs/contract/groups.md. Authentication runs via SupabaseAuthGuard before every handler;
// JSON bodies are read via readJsonBody after auth/membership checks.
@Controller('v1/groups')
@UseGuards(SupabaseAuthGuard)
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Post()
  async create(
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<GroupResponse> {
    const callerId = requireCallerUuid(caller);
    const totalVnd = parseTotalVnd(await readJsonBody(req));
    return this.groups.createGroup(callerId, totalVnd);
  }

  @Get()
  async list(
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<{ groups: GroupSummaryResponse[] }> {
    const groups = await this.groups.listGroups(caller.id.toLowerCase());
    return { groups };
  }

  @Post('join')
  @HttpCode(200)
  async join(
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<GroupResponse> {
    const callerId = requireCallerUuid(caller);
    const inviteToken = parseInviteToken(await readJsonBody(req));

    const group = await this.groups.joinByInviteToken(callerId, inviteToken);
    if (!group) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    return group;
  }

  @Get(':groupId')
  async get(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<GroupResponse> {
    const group = await this.groups.getGroup(rawGroupId.toLowerCase(), caller.id.toLowerCase());
    if (!group) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    return group;
  }

  @Post(':groupId/invite-token')
  @HttpCode(200)
  async rotateInviteToken(
    @Param('groupId') rawGroupId: string,
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<RotatedInviteTokenResponse> {
    const outcome = await this.groups.rotateInviteToken(
      rawGroupId.toLowerCase(),
      caller.id.toLowerCase(),
    );
    if (outcome.kind === 'not-found') {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    if (outcome.kind === 'forbidden') {
      throw new ProblemException('forbidden', 'Only the group creator may rotate the invite link.');
    }
    return outcome.result;
  }
}
