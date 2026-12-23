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

const DISPLAY_NAME_MAX_CODE_POINTS = 40;
const CONTROL_CHARACTER = /\p{Cc}/u;

interface ProfileUpdate {
  interests: Interest[];
  /** undefined: leave the stored name unchanged; null: clear it. */
  displayName: string | null | undefined;
}

function parseInterests(raw: unknown, errors: ProblemErrorItem[]): Interest[] {
  if (!Array.isArray(raw)) {
    errors.push({
      pointer: '/interests',
      detail: 'must be an array of distinct allowed interest tags',
    });
    return [];
  }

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

  return parsed;
}

function parseDisplayName(
  body: Record<string, unknown>,
  errors: ProblemErrorItem[],
): string | null | undefined {
  if (!('displayName' in body)) return undefined;
  const raw = body['displayName'];
  if (raw === null) return null;

  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  const length = [...trimmed].length;
  if (length < 1 || length > DISPLAY_NAME_MAX_CODE_POINTS || CONTROL_CHARACTER.test(trimmed)) {
    errors.push({
      pointer: '/displayName',
      detail: `must be null or a string of 1-${DISPLAY_NAME_MAX_CODE_POINTS} characters with no control characters`,
    });
    return undefined;
  }
  return trimmed;
}

// `role` is read-only (docs/contract/profile.md section 5): it is never read from the body.
function parseProfileUpdate(body: Record<string, unknown>): ProfileUpdate {
  const errors: ProblemErrorItem[] = [];
  const interests = parseInterests(body['interests'], errors);
  const displayName = parseDisplayName(body, errors);

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { interests, displayName };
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
    const { interests, displayName } = parseProfileUpdate(await readJsonBody(req));
    return this.profile.updateProfile(callerId, interests, displayName);
  }
}
