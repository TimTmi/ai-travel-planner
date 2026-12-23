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
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import { isUuid } from '../groups/spending-cap.service';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import {
  YourPlacesService,
  type CheckInResponse,
  type MyPlacesResponse,
  type PlaceReviewsListResponse,
  type ReviewResponse,
  type WantToGoResponse,
} from './your-places.service';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/;
const MAX_REVIEW_TEXT_LENGTH = 1000;

interface OptionalAuthRequest extends JsonBodyRequest {
  headers: Record<string, string | string[] | undefined>;
}

function requireCallerUuid(caller: AuthenticatedUser): string {
  const callerId = caller.id.toLowerCase();
  if (!isUuid(callerId)) {
    throw new ProblemException('unauthenticated', 'The access token subject is invalid.');
  }
  return callerId;
}

function parseReviewBody(body: Record<string, unknown>): { stars: number; text: string } {
  const errors: ProblemErrorItem[] = [];
  const rawStars = body['stars'];
  let stars = 0;

  if (typeof rawStars !== 'number' || !Number.isInteger(rawStars) || rawStars < 1 || rawStars > 5) {
    errors.push({
      pointer: '/stars',
      detail: 'must be an integer between 1 and 5',
    });
  } else {
    stars = rawStars;
  }

  let text = '';
  if (body['text'] !== undefined) {
    const rawText = body['text'];
    if (typeof rawText !== 'string') {
      errors.push({
        pointer: '/text',
        detail: 'must be a string',
      });
    } else {
      const trimmed = rawText.trim();
      if (trimmed.length > MAX_REVIEW_TEXT_LENGTH) {
        errors.push({
          pointer: '/text',
          detail: `must be at most ${MAX_REVIEW_TEXT_LENGTH} characters`,
        });
      } else {
        text = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { stars, text };
}

// docs/contract/your-places.md. Personal want-to-go list, check-ins, and check-in-gated reviews.
@Controller('v1')
export class YourPlacesController {
  constructor(
    private readonly yourPlaces: YourPlacesService,
    private readonly auth: SupabaseAuthService,
  ) {}

  @Get('me/places')
  @UseGuards(SupabaseAuthGuard)
  async getMyPlaces(@CurrentUser() caller: AuthenticatedUser): Promise<MyPlacesResponse> {
    return this.yourPlaces.getMyPlaces(requireCallerUuid(caller));
  }

  @Put('me/want-to-go/:placeId')
  @UseGuards(SupabaseAuthGuard)
  async addWantToGo(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('placeId') placeId: string,
  ): Promise<WantToGoResponse> {
    return this.yourPlaces.addWantToGo(requireCallerUuid(caller), placeId);
  }

  @Delete('me/want-to-go/:placeId')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(204)
  async removeWantToGo(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('placeId') placeId: string,
  ): Promise<void> {
    await this.yourPlaces.removeWantToGo(requireCallerUuid(caller), placeId);
  }

  @Post('places/:placeId/check-in')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(201)
  async checkIn(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('placeId') placeId: string,
  ): Promise<CheckInResponse> {
    return this.yourPlaces.checkIn(requireCallerUuid(caller), placeId);
  }

  @Get('places/:placeId/reviews')
  async listReviews(
    @Param('placeId') placeId: string,
    @Req() req: OptionalAuthRequest,
  ): Promise<PlaceReviewsListResponse> {
    const callerId = await this.tryResolveCallerId(req);
    return this.yourPlaces.listPlaceReviews(placeId, callerId);
  }

  @Post('places/:placeId/review')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(201)
  async postReview(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('placeId') placeId: string,
    @Req() req: JsonBodyRequest,
  ): Promise<ReviewResponse> {
    const callerId = requireCallerUuid(caller);
    await this.yourPlaces.assertCanReview(callerId, placeId);
    const { stars, text } = parseReviewBody(await readJsonBody(req));
    return this.yourPlaces.upsertReview(callerId, placeId, stars, text);
  }

  private async tryResolveCallerId(req: OptionalAuthRequest): Promise<string | null> {
    const header = req.headers.authorization;
    if (typeof header !== 'string') return null;
    const token = BEARER_PATTERN.exec(header)?.[1];
    if (!token) return null;
    try {
      const { userId } = await this.auth.verifyAccessToken(token);
      const lower = userId.toLowerCase();
      return isUuid(lower) ? lower : null;
    } catch {
      return null;
    }
  }
}
