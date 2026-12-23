import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import type { CompanionReportReason } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import {
  CompanionsService,
  type BlockedUsersListResponse,
  type BlockStatusResponse,
  type CompanionReportResponse,
  type CompanionReportsListResponse,
  type CompanionsListResponse,
  type OptInResponse,
} from './companions.service';

const ALLOWED_REASONS = new Set<string>([
  'SPAM',
  'HARASSMENT',
  'IMPERSONATION',
  'INAPPROPRIATE',
  'OTHER',
]);
const NOTE_MAX_CODE_POINTS = 500;

function hasDisallowedControlChar(value: string): boolean {
  for (const ch of value) {
    if (ch === '\n') continue;
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function requireCallerUuid(caller: AuthenticatedUser): string {
  const callerId = caller.id.toLowerCase();
  if (!isUuid(callerId)) {
    throw new ProblemException('unauthenticated', 'The access token subject is invalid.');
  }
  return callerId;
}

function parseOptInBody(body: Record<string, unknown>): boolean {
  if (typeof body['optIn'] !== 'boolean') {
    throw new ProblemException('validation', '1 field is invalid', {
      errors: [{ pointer: '/optIn', detail: 'must be a boolean' }],
    });
  }
  return body['optIn'];
}

function parseReportBody(body: Record<string, unknown>): {
  reason: CompanionReportReason;
  note: string;
} {
  const errors: ProblemErrorItem[] = [];
  const rawReason = body['reason'];
  const reason =
    typeof rawReason === 'string' && ALLOWED_REASONS.has(rawReason)
      ? (rawReason as CompanionReportReason)
      : null;

  if (reason === null) {
    errors.push({
      pointer: '/reason',
      detail: 'must be one of SPAM, HARASSMENT, IMPERSONATION, INAPPROPRIATE, OTHER',
    });
  }

  let note = '';
  if ('note' in body && body['note'] !== undefined && body['note'] !== null) {
    if (typeof body['note'] !== 'string') {
      errors.push({ pointer: '/note', detail: 'must be a string or null' });
    } else {
      const normalized = body['note'].replace(/\r\n?/g, '\n').trim();
      const length = [...normalized].length;
      if (length > NOTE_MAX_CODE_POINTS || hasDisallowedControlChar(normalized)) {
        errors.push({
          pointer: '/note',
          detail: `must be at most ${NOTE_MAX_CODE_POINTS} characters with no control characters`,
        });
      } else {
        note = normalized;
      }
    }
  }

  if (errors.length > 0 || reason === null) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { reason, note };
}

// docs/contract/companions.md — auth runs before path/self checks, and JSON bodies are read via
// readJsonBody strictly after auth and target existence checks.
@Controller('v1/companions')
@UseGuards(SupabaseAuthGuard)
export class CompanionsController {
  constructor(private readonly companions: CompanionsService) {}

  @Get()
  async list(@CurrentUser() caller: AuthenticatedUser): Promise<CompanionsListResponse> {
    return this.companions.listCompanions(requireCallerUuid(caller));
  }

  @Put('opt-in')
  async updateOptIn(
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<OptInResponse> {
    const callerId = requireCallerUuid(caller);
    const optIn = parseOptInBody(await readJsonBody(req));
    return this.companions.setOptIn(callerId, optIn);
  }

  @Get('blocks')
  async listBlocks(@CurrentUser() caller: AuthenticatedUser): Promise<BlockedUsersListResponse> {
    return this.companions.listBlocks(requireCallerUuid(caller));
  }

  @Get('reports')
  async listReports(
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<CompanionReportsListResponse> {
    return this.companions.listReports(requireCallerUuid(caller));
  }

  @Post(':userId/block')
  @HttpCode(200)
  async block(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('userId') rawUserId: string,
  ): Promise<BlockStatusResponse> {
    const callerId = requireCallerUuid(caller);
    const targetId = await this.companions.assertTargetUserExists(rawUserId);
    if (targetId === callerId) {
      throw new ProblemException('validation', '1 field is invalid', {
        errors: [{ pointer: '/userId', detail: 'you cannot block yourself' }],
      });
    }
    return this.companions.blockUser(callerId, targetId);
  }

  @Delete(':userId/block')
  async unblock(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('userId') rawUserId: string,
  ): Promise<BlockStatusResponse> {
    const callerId = requireCallerUuid(caller);
    return this.companions.unblockUser(callerId, rawUserId);
  }

  @Post(':userId/report')
  @HttpCode(201)
  async report(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('userId') rawUserId: string,
    @Req() req: JsonBodyRequest,
  ): Promise<CompanionReportResponse> {
    const callerId = requireCallerUuid(caller);
    const targetId = await this.companions.assertTargetUserExists(rawUserId);
    if (targetId === callerId) {
      throw new ProblemException('validation', '1 field is invalid', {
        errors: [{ pointer: '/userId', detail: 'you cannot report yourself' }],
      });
    }
    const payload = parseReportBody(await readJsonBody(req));
    return this.companions.reportUser(callerId, targetId, payload);
  }
}
