import { apiFetch, ApiProblemError, type ApiFetchOptions } from './api-client';
import { formatProblemMessage } from './groups-api';
import type { UserRole } from './profile-api';
import type { PlaceRef } from './your-places-api';

export type PostKind = 'MOMENT' | 'PROMO';
export type PostStatus = 'PUBLISHED' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type AdminPostStatusFilter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

export interface PostSummary {
  id: string;
  kind: PostKind;
  status: PostStatus;
  text: string;
  placeId: string | null;
  place: PlaceRef | null;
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
  posts: PostSummary[];
}

export interface PostLikeResult {
  postId: string;
  likedByMe: boolean;
  likeCount: number;
}

export interface PostComment {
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
  comments: PostComment[];
}

export type PostsApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export function formatPostStatusVi(status: PostStatus): string {
  switch (status) {
    case 'PUBLISHED':
      return 'Đã đăng';
    case 'PENDING':
      return 'Chờ Admin duyệt';
    case 'APPROVED':
      return 'Đã duyệt';
    case 'REJECTED':
      return 'Đã từ chối';
  }
}

export function formatAuthorRoleVi(role: UserRole): string | null {
  switch (role) {
    case 'BUSINESS':
      return 'Doanh nghiệp';
    case 'ADMIN':
      return 'Quản trị viên';
    case 'MEMBER':
      return null;
  }
}

export function formatPostsProblem(error: unknown, fallback: string): string {
  if (error instanceof ApiProblemError) {
    if (error.problem.type.endsWith('/forbidden')) {
      return 'Tài khoản của bạn không có quyền thực hiện thao tác này.';
    }
    if (error.problem.type.endsWith('/post-not-pending')) {
      return 'Bài quảng cáo này đã được xử lý trước đó.';
    }
    if (error.problem.type.endsWith('/validation')) {
      return 'Nội dung không hợp lệ — vui lòng kiểm tra độ dài văn bản và địa điểm đã chọn.';
    }
  }
  return formatProblemMessage(error, fallback);
}

export async function listPublicPostsApi(
  options: { kind?: PostKind; accessToken?: string | null } = {},
  config?: PostsApiConfig,
): Promise<PostsListResponse> {
  const path = options.kind ? `/v1/posts?kind=${encodeURIComponent(options.kind)}` : '/v1/posts';
  return apiFetch<PostsListResponse>(path, {
    method: 'GET',
    ...(options.accessToken ? { accessToken: options.accessToken } : {}),
    ...config,
  });
}

export async function listMyPostsApi(
  accessToken: string,
  config?: PostsApiConfig,
): Promise<PostsListResponse> {
  return apiFetch<PostsListResponse>('/v1/me/posts', {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function createPostApi(
  accessToken: string,
  input: { kind: PostKind; text: string; placeId?: string | null },
  config?: PostsApiConfig,
): Promise<PostSummary> {
  return apiFetch<PostSummary>('/v1/posts', {
    method: 'POST',
    accessToken,
    body: {
      kind: input.kind,
      text: input.text,
      placeId: input.placeId ?? null,
    },
    ...config,
  });
}

export async function listAdminPostsApi(
  accessToken: string,
  status: AdminPostStatusFilter = 'PENDING',
  config?: PostsApiConfig,
): Promise<PostsListResponse> {
  return apiFetch<PostsListResponse>(`/v1/admin/posts?status=${encodeURIComponent(status)}`, {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function decideAdminPostApi(
  accessToken: string,
  postId: string,
  decision: 'APPROVED' | 'REJECTED',
  config?: PostsApiConfig,
): Promise<PostSummary> {
  return apiFetch<PostSummary>(`/v1/admin/posts/${encodeURIComponent(postId)}/decision`, {
    method: 'POST',
    accessToken,
    body: { decision },
    ...config,
  });
}

export async function likePostApi(
  accessToken: string,
  postId: string,
  config?: PostsApiConfig,
): Promise<PostLikeResult> {
  return apiFetch<PostLikeResult>(`/v1/posts/${encodeURIComponent(postId)}/like`, {
    method: 'PUT',
    accessToken,
    ...config,
  });
}

export async function unlikePostApi(
  accessToken: string,
  postId: string,
  config?: PostsApiConfig,
): Promise<PostLikeResult> {
  return apiFetch<PostLikeResult>(`/v1/posts/${encodeURIComponent(postId)}/like`, {
    method: 'DELETE',
    accessToken,
    ...config,
  });
}

export async function listPostCommentsApi(
  postId: string,
  accessToken?: string | null,
  config?: PostsApiConfig,
): Promise<PostCommentsListResponse> {
  return apiFetch<PostCommentsListResponse>(`/v1/posts/${encodeURIComponent(postId)}/comments`, {
    method: 'GET',
    ...(accessToken ? { accessToken } : {}),
    ...config,
  });
}

export async function addPostCommentApi(
  accessToken: string,
  postId: string,
  text: string,
  config?: PostsApiConfig,
): Promise<PostComment> {
  return apiFetch<PostComment>(`/v1/posts/${encodeURIComponent(postId)}/comments`, {
    method: 'POST',
    accessToken,
    body: { text },
    ...config,
  });
}
