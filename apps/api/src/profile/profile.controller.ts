import { Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { INTERESTS, type Interest } from '../domain/types';
import { isUuid } from '../groups/spending-cap.service';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import { ProfileService, type ProfileResponse } from './profile.service';

const ALLOWED_INTERESTS = new Set<string>(INTERESTS);

function requireCallerUuid(caller: AuthenticatedUser): string {
  const callerId = caller.id.toLowerCase();
  if (!isUuid(callerId)) {
    throw new ProblemException('unauthenticated', 'The access token subject is invalid.');
  }
  return callerId;
}

function parseInterests(body: Record<string, unknown>): Interest[] {
  const raw = body['interests'];
  if (!Array.isArray(raw)) {
    throw new ProblemException('validation', '1 field is invalid', {
      errors: [
        { pointer: '/interests', detail: 'must be an array of distinct allowed interest tags' },
      ],
    });
  }

  const errors: ProblemErrorItem[] = [];
  const seen = new Set<string>();
  const parsed: Interest[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const item: unknown = raw[i];
    if (typeof item !== 'string' || !ALLOWED_INTERESTS.has(item)) {
      errors.push({
        pointer: `/interests/${i}`,
        detail: 'must be one of the 17 allowed interest tags',
      });
      continue;
    }
    if (seen.has(item)) {
      errors.push({
        pointer: `/interests/${i}`,
        detail: 'duplicate interest tag',
      });
      continue;
    }
    seen.add(item);
    parsed.push(item as Interest);
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return parsed;
}

// docs/contract/profile.md. Authentication runs via SupabaseAuthGuard before every handler;
// JSON bodies are read via readJsonBody after auth.
@Controller('v1/me/profile')
@UseGuards(SupabaseAuthGuard)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  async get(@CurrentUser() caller: AuthenticatedUser): Promise<ProfileResponse> {
    return this.profile.getProfile(requireCallerUuid(caller));
  }

  @Put()
  async put(
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<ProfileResponse> {
    const callerId = requireCallerUuid(caller);
    const interests = parseInterests(await readJsonBody(req));
    return this.profile.updateProfile(callerId, interests);
  }
}
