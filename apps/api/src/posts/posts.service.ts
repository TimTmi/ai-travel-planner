import { Inject, Injectable } from '@nestjs/common';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import type { Category, Place } from '../domain/types';
import type { PostKind, PostStatus, UserRole } from '../generated/prisma/client';
import { isUuid } from '../groups/spending-cap.service';
import { logger } from '../observability/logger';
import { PrismaService } from '../prisma.service';
import { ProblemException } from '../problems/problem.exception';

export interface PostPlaceRef {
  placeId: string;
  name: string;
  nameEn: string | null;
  category: Category;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
}

export interface PostSummaryResponse {
  id: string;
  kind: PostKind;
  status: PostStatus;
  text: string;
  placeId: string | null;
  place: PostPlaceRef | null;
  authorLabel: string;
  authorRole: UserRole;
  isMine: boolean;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostsListResponse {
  posts: PostSummaryResponse[];
}

export interface PostLikeResponse {
  postId: string;
  likedByMe: boolean;
  likeCount: number;
}

export interface PostCommentResponse {
  id: string;
  postId: string;
  authorLabel: string;
  authorRole: UserRole;
  isMine: boolean;
  text: string;
  createdAt: string;
}

export interface PostCommentsListResponse {
  postId: string;
  comments: PostCommentResponse[];
}

const PUBLIC_STATUSES: PostStatus[] = ['PUBLISHED', 'APPROVED'];

function isPublicStatus(status: PostStatus): boolean {
  return status === 'PUBLISHED' || status === 'APPROVED';
}

function toPlaceRef(place: Place | undefined): PostPlaceRef | null {
  if (!place) return null;
  return {
    placeId: place.id,
    name: place.name,
    nameEn: place.nameEn,
    category: place.category,
    categoryVi: place.categoryVi,
    district: place.district,
    address: place.address,
    lat: place.lat,
    lon: place.lon,
  };
}

function formatAuthorLabel(displayName: string | null, role: UserRole, isMine: boolean): string {
  const trimmed = displayName?.trim() ?? '';
  if (trimmed.length > 0) return trimmed;
  if (isMine) return 'Bạn';
  if (role === 'BUSINESS') return 'Đối tác doanh nghiệp';
  if (role === 'ADMIN') return 'Quản trị viên';
  return 'Thành viên';
}

interface PostRowWithMeta {
  id: string;
  authorId: string;
  kind: PostKind;
  status: PostStatus;
  text: string;
  placeId: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  author: { displayName: string | null; role: UserRole };
  _count: { likes: number; comments: number };
  likes?: { userId: string }[];
}

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
  ) {}

  private async ensureUser(userId: string): Promise<{ id: string; role: UserRole }> {
    const user = await this.prisma.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
      select: { id: true, role: true },
    });
    return user;
  }

  private async getUserRole(userId: string): Promise<UserRole> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return user?.role ?? 'MEMBER';
  }

  private toSummary(row: PostRowWithMeta, callerId: string | null): PostSummaryResponse {
    const isMine = callerId !== null && row.authorId.toLowerCase() === callerId;
    const likedByMe =
      callerId !== null &&
      Array.isArray(row.likes) &&
      row.likes.some((like) => like.userId.toLowerCase() === callerId);

    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      text: row.text,
      placeId: row.placeId,
      place: row.placeId ? toPlaceRef(this.catalog.get(row.placeId)) : null,
      authorLabel: formatAuthorLabel(row.author.displayName, row.author.role, isMine),
      authorRole: row.author.role,
      isMine,
      likeCount: row._count.likes,
      commentCount: row._count.comments,
      likedByMe,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private postInclude(callerId: string | null) {
    return {
      author: { select: { displayName: true, role: true } },
      _count: { select: { likes: true, comments: true } },
      ...(callerId ? { likes: { where: { userId: callerId }, select: { userId: true } } } : {}),
    };
  }

  async listPublicPosts(callerId: string | null, kind?: PostKind): Promise<PostsListResponse> {
    const rows = await this.prisma.post.findMany({
      where: {
        status: { in: PUBLIC_STATUSES },
        ...(kind ? { kind } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: this.postInclude(callerId),
    });

    return {
      posts: rows.map((row) => this.toSummary(row, callerId)),
    };
  }

  async listMyPosts(callerId: string): Promise<PostsListResponse> {
    const rows = await this.prisma.post.findMany({
      where: { authorId: callerId },
      orderBy: { createdAt: 'desc' },
      include: this.postInclude(callerId),
    });

    return {
      posts: rows.map((row) => this.toSummary(row, callerId)),
    };
  }

  validateOptionalPlaceId(placeId: string | null): void {
    if (placeId !== null && !this.catalog.get(placeId)) {
      throw new ProblemException('validation', '1 field is invalid', {
        errors: [{ pointer: '/placeId', detail: 'must be a valid catalog place id' }],
      });
    }
  }

  async createPost(
    callerId: string,
    input: { kind: PostKind; text: string; placeId: string | null },
  ): Promise<PostSummaryResponse> {
    this.validateOptionalPlaceId(input.placeId);
    const user = await this.ensureUser(callerId);

    if (input.kind === 'PROMO' && user.role !== 'BUSINESS') {
      throw new ProblemException(
        'forbidden',
        'Only business accounts may create promotional posts.',
      );
    }

    const status: PostStatus = input.kind === 'PROMO' ? 'PENDING' : 'PUBLISHED';
    const created = await this.prisma.post.create({
      data: {
        authorId: callerId,
        kind: input.kind,
        status,
        text: input.text,
        placeId: input.placeId,
      },
      include: this.postInclude(callerId),
    });

    logger.info('post.created', {
      postId: created.id,
      kind: created.kind,
      status: created.status,
    });

    return this.toSummary(created, callerId);
  }

  async requireAdmin(callerId: string): Promise<void> {
    const role = await this.getUserRole(callerId);
    if (role !== 'ADMIN') {
      throw new ProblemException('forbidden', 'Admin access is required.');
    }
  }

  async listAdminPosts(
    callerId: string,
    statusFilter: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL',
  ): Promise<PostsListResponse> {
    await this.requireAdmin(callerId);

    const rows = await this.prisma.post.findMany({
      where: {
        kind: 'PROMO',
        ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
      },
      orderBy: { createdAt: statusFilter === 'PENDING' ? 'asc' : 'desc' },
      include: this.postInclude(callerId),
    });

    return {
      posts: rows.map((row) => this.toSummary(row, callerId)),
    };
  }

  async assertPendingPromoForAdmin(callerId: string, postId: string): Promise<void> {
    await this.requireAdmin(callerId);
    if (!isUuid(postId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { kind: true, status: true },
    });
    if (!post) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    if (post.kind !== 'PROMO' || post.status !== 'PENDING') {
      throw new ProblemException(
        'post-not-pending',
        'Only promotional posts in PENDING status can be moderated.',
      );
    }
  }

  async decidePost(
    callerId: string,
    postId: string,
    decision: 'APPROVED' | 'REJECTED',
  ): Promise<PostSummaryResponse> {
    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: {
        status: decision,
        reviewedBy: callerId,
        reviewedAt: new Date(),
      },
      include: this.postInclude(callerId),
    });

    logger.info('post.moderated', {
      postId: updated.id,
      status: updated.status,
    });

    return this.toSummary(updated, callerId);
  }

  async requirePublicPost(postId: string): Promise<void> {
    if (!isUuid(postId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { status: true },
    });
    if (!post || !isPublicStatus(post.status)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
  }

  async likePost(callerId: string, postId: string): Promise<PostLikeResponse> {
    await this.requirePublicPost(postId);
    await this.ensureUser(callerId);

    await this.prisma.postLike.upsert({
      where: { postId_userId: { postId, userId: callerId } },
      create: { postId, userId: callerId },
      update: {},
    });

    const likeCount = await this.prisma.postLike.count({ where: { postId } });
    return { postId, likedByMe: true, likeCount };
  }

  async unlikePost(callerId: string, postId: string): Promise<PostLikeResponse> {
    await this.requirePublicPost(postId);

    await this.prisma.postLike.deleteMany({
      where: { postId, userId: callerId },
    });

    const likeCount = await this.prisma.postLike.count({ where: { postId } });
    return { postId, likedByMe: false, likeCount };
  }

  async listComments(postId: string, callerId: string | null): Promise<PostCommentsListResponse> {
    if (!isUuid(postId)) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { status: true, authorId: true },
    });
    if (!post) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }

    if (!isPublicStatus(post.status)) {
      const isAuthor = callerId !== null && post.authorId.toLowerCase() === callerId;
      const isAdmin = callerId !== null && (await this.getUserRole(callerId)) === 'ADMIN';
      if (!isAuthor && !isAdmin) {
        throw new ProblemException('not-found', 'The requested resource was not found.');
      }
    }

    const rows = await this.prisma.postComment.findMany({
      where: { postId },
      orderBy: { createdAt: 'asc' },
      include: {
        author: { select: { displayName: true, role: true } },
      },
    });

    return {
      postId,
      comments: rows.map((row) => {
        const isMine = callerId !== null && row.authorId.toLowerCase() === callerId;
        return {
          id: row.id,
          postId: row.postId,
          authorLabel: formatAuthorLabel(row.author.displayName, row.author.role, isMine),
          authorRole: row.author.role,
          isMine,
          text: row.text,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    };
  }

  async addComment(callerId: string, postId: string, text: string): Promise<PostCommentResponse> {
    await this.requirePublicPost(postId);
    await this.ensureUser(callerId);

    const created = await this.prisma.postComment.create({
      data: { postId, authorId: callerId, text },
      include: {
        author: { select: { displayName: true, role: true } },
      },
    });

    return {
      id: created.id,
      postId: created.postId,
      authorLabel: formatAuthorLabel(created.author.displayName, created.author.role, true),
      authorRole: created.author.role,
      isMine: true,
      text: created.text,
      createdAt: created.createdAt.toISOString(),
    };
  }
}
