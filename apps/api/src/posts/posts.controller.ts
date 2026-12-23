import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard, type AuthenticatedUser } from '../auth/supabase-auth.guard';
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import type { PostKind } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { readJsonBody, type JsonBodyRequest } from '../http/read-json-body';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import {
  PostsService,
  type PostCommentResponse,
  type PostCommentsListResponse,
  type PostLikeResponse,
  type PostsListResponse,
  type PostSummaryResponse,
} from './posts.service';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/;
const MAX_POST_TEXT = 2000;
const MAX_COMMENT_TEXT = 1000;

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

function parseCreatePostBody(body: Record<string, unknown>): {
  kind: PostKind;
  text: string;
  placeId: string | null;
} {
  const errors: ProblemErrorItem[] = [];

  const rawKind = body['kind'];
  let kind: PostKind = 'MOMENT';
  if (rawKind === 'MOMENT' || rawKind === 'PROMO') {
    kind = rawKind;
  } else {
    errors.push({ pointer: '/kind', detail: 'must be "MOMENT" or "PROMO"' });
  }

  const rawText = body['text'];
  let text = '';
  if (typeof rawText !== 'string') {
    errors.push({ pointer: '/text', detail: 'must be a non-empty string' });
  } else {
    const trimmed = rawText.trim();
    if (trimmed.length < 1 || trimmed.length > MAX_POST_TEXT) {
      errors.push({
        pointer: '/text',
        detail: `must be between 1 and ${MAX_POST_TEXT} characters`,
      });
    } else {
      text = trimmed;
    }
  }

  let placeId: string | null = null;
  if (body['placeId'] !== undefined && body['placeId'] !== null) {
    const rawPlace = body['placeId'];
    if (typeof rawPlace !== 'string' || rawPlace.trim().length === 0) {
      errors.push({ pointer: '/placeId', detail: 'must be a non-empty place id string or null' });
    } else {
      placeId = rawPlace.trim();
    }
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }

  return { kind, text, placeId };
}

function parseDecisionBody(body: Record<string, unknown>): 'APPROVED' | 'REJECTED' {
  const decision = body['decision'];
  if (decision === 'APPROVED' || decision === 'REJECTED') {
    return decision;
  }
  throw new ProblemException('validation', '1 field is invalid', {
    errors: [{ pointer: '/decision', detail: 'must be "APPROVED" or "REJECTED"' }],
  });
}

function parseCommentBody(body: Record<string, unknown>): string {
  const rawText = body['text'];
  if (typeof rawText === 'string') {
    const trimmed = rawText.trim();
    if (trimmed.length >= 1 && trimmed.length <= MAX_COMMENT_TEXT) {
      return trimmed;
    }
  }
  throw new ProblemException('validation', '1 field is invalid', {
    errors: [
      { pointer: '/text', detail: `must be a string between 1 and ${MAX_COMMENT_TEXT} characters` },
    ],
  });
}

// docs/contract/posts.md. Moments, BUSINESS promo posts with ADMIN approval, likes, and comments.
@Controller('v1')
export class PostsController {
  constructor(
    private readonly posts: PostsService,
    private readonly auth: SupabaseAuthService,
  ) {}

  @Get('posts')
  async listPublic(
    @Query() query: Record<string, unknown>,
    @Req() req: OptionalAuthRequest,
  ): Promise<PostsListResponse> {
    let kind: PostKind | undefined;
    if (query['kind'] !== undefined) {
      const raw = query['kind'];
      if (raw === 'MOMENT' || raw === 'PROMO') {
        kind = raw;
      } else {
        throw new ProblemException('validation', '1 query parameter is invalid', {
          errors: [{ pointer: '', detail: 'query parameter "kind" must be "MOMENT" or "PROMO"' }],
        });
      }
    }
    const callerId = await this.tryResolveCallerId(req);
    return this.posts.listPublicPosts(callerId, kind);
  }

  @Get('me/posts')
  @UseGuards(SupabaseAuthGuard)
  async listMine(@CurrentUser() caller: AuthenticatedUser): Promise<PostsListResponse> {
    return this.posts.listMyPosts(requireCallerUuid(caller));
  }

  @Post('posts')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(201)
  async create(
    @CurrentUser() caller: AuthenticatedUser,
    @Req() req: JsonBodyRequest,
  ): Promise<PostSummaryResponse> {
    const callerId = requireCallerUuid(caller);
    const input = parseCreatePostBody(await readJsonBody(req));
    return this.posts.createPost(callerId, input);
  }

  @Get('admin/posts')
  @UseGuards(SupabaseAuthGuard)
  async listAdmin(
    @CurrentUser() caller: AuthenticatedUser,
    @Query() query: Record<string, unknown>,
  ): Promise<PostsListResponse> {
    const callerId = requireCallerUuid(caller);
    await this.posts.requireAdmin(callerId);

    let statusFilter: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL' = 'PENDING';
    if (query['status'] !== undefined) {
      const raw = query['status'];
      if (raw === 'PENDING' || raw === 'APPROVED' || raw === 'REJECTED' || raw === 'ALL') {
        statusFilter = raw;
      } else {
        throw new ProblemException('validation', '1 query parameter is invalid', {
          errors: [
            {
              pointer: '',
              detail:
                'query parameter "status" must be "PENDING", "APPROVED", "REJECTED", or "ALL"',
            },
          ],
        });
      }
    }

    return this.posts.listAdminPosts(callerId, statusFilter);
  }

  @Post('admin/posts/:postId/decision')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async decide(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('postId') postId: string,
    @Req() req: JsonBodyRequest,
  ): Promise<PostSummaryResponse> {
    const callerId = requireCallerUuid(caller);
    await this.posts.assertPendingPromoForAdmin(callerId, postId);
    const decision = parseDecisionBody(await readJsonBody(req));
    return this.posts.decidePost(callerId, postId, decision);
  }

  @Put('posts/:postId/like')
  @UseGuards(SupabaseAuthGuard)
  async like(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('postId') postId: string,
  ): Promise<PostLikeResponse> {
    return this.posts.likePost(requireCallerUuid(caller), postId);
  }

  @Delete('posts/:postId/like')
  @UseGuards(SupabaseAuthGuard)
  async unlike(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('postId') postId: string,
  ): Promise<PostLikeResponse> {
    return this.posts.unlikePost(requireCallerUuid(caller), postId);
  }

  @Get('posts/:postId/comments')
  async listComments(
    @Param('postId') postId: string,
    @Req() req: OptionalAuthRequest,
  ): Promise<PostCommentsListResponse> {
    const callerId = await this.tryResolveCallerId(req);
    return this.posts.listComments(postId, callerId);
  }

  @Post('posts/:postId/comments')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(201)
  async addComment(
    @CurrentUser() caller: AuthenticatedUser,
    @Param('postId') postId: string,
    @Req() req: JsonBodyRequest,
  ): Promise<PostCommentResponse> {
    const callerId = requireCallerUuid(caller);
    await this.posts.requirePublicPost(postId);
    const text = parseCommentBody(await readJsonBody(req));
    return this.posts.addComment(callerId, postId, text);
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
