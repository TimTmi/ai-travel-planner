import { apiFetch, type ApiFetchOptions } from './api-client';
import { INTEREST_OPTIONS, type InterestTag } from './profile-api';

export type CompanionReportReason =
  'SPAM' | 'HARASSMENT' | 'IMPERSONATION' | 'INAPPROPRIATE' | 'OTHER';

export interface CompanionMatch {
  status: 'available' | 'unavailable';
  score: number | null;
  reason: string | null;
}

export interface CompanionCandidate {
  userId: string;
  displayLabel: string;
  interests: string[];
  sharedInterests: string[];
  sharedCount: number;
  match: CompanionMatch;
}

export interface CompanionsListResponse {
  optIn: boolean;
  myInterests: string[];
  candidates: CompanionCandidate[];
  blockedCount: number;
}

export interface OptInResponse {
  optIn: boolean;
}

export interface BlockedCompanion {
  userId: string;
  displayLabel: string;
  createdAt: string;
}

export interface BlockedCompanionsResponse {
  blocks: BlockedCompanion[];
}

export interface BlockStatusResponse {
  blockedUserId: string;
  blocked: boolean;
}

export interface CompanionReportItem {
  id: string;
  reportedUserId: string;
  reportedLabel: string;
  reporterLabel: string;
  reason: CompanionReportReason;
  note: string;
  isMine: boolean;
  createdAt: string;
}

export interface CompanionReportsResponse {
  reports: CompanionReportItem[];
}

export type CompanionsApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export const REPORT_REASON_OPTIONS: readonly {
  id: CompanionReportReason;
  label: string;
  hint: string;
}[] = [
  {
    id: 'SPAM',
    label: 'Spam / Quảng cáo',
    hint: 'Quảng cáo trái phép hoặc lặp lại nội dung rác',
  },
  {
    id: 'HARASSMENT',
    label: 'Quấy rối / Thiếu tôn trọng',
    hint: 'Hành vi gây khó chịu, đe dọa hoặc xúc phạm',
  },
  {
    id: 'IMPERSONATION',
    label: 'Giả mạo danh tính',
    hint: 'Sử dụng tên hoặc thông tin mạo danh người khác',
  },
  {
    id: 'INAPPROPRIATE',
    label: 'Nội dung không phù hợp',
    hint: 'Hồ sơ hoặc hành vi vi phạm tiêu chuẩn cộng đồng',
  },
  {
    id: 'OTHER',
    label: 'Lý do khác',
    hint: 'Mô tả ngắn gọn vấn đề bạn gặp phải ở ô ghi chú',
  },
] as const;

const REASON_LABELS: Record<CompanionReportReason, string> = {
  SPAM: 'Spam / Quảng cáo',
  HARASSMENT: 'Quấy rối',
  IMPERSONATION: 'Giả mạo',
  INAPPROPRIATE: 'Không phù hợp',
  OTHER: 'Lý do khác',
};

const INTEREST_LABELS: Record<string, string> = Object.fromEntries(
  INTEREST_OPTIONS.map((item) => [item.id, item.label]),
);

export function formatInterestLabel(tag: string): string {
  return INTEREST_LABELS[tag as InterestTag] ?? tag;
}

export function formatReportReason(reason: CompanionReportReason): string {
  return REASON_LABELS[reason] ?? reason;
}

export interface MatchTierStyle {
  label: string;
  badgeClass: string;
  strokeColor: string;
  scoreTextClass: string;
}

export function getMatchTier(score: number | null): MatchTierStyle {
  if (score === null) {
    return {
      label: 'Chưa có điểm AI',
      badgeClass: 'bg-stone-100 text-stone-600 ring-1 ring-stone-200',
      strokeColor: '#A8A29E',
      scoreTextClass: 'text-stone-500',
    };
  }
  if (score >= 80) {
    return {
      label: 'Rất hợp gu',
      badgeClass: 'bg-[#E6F4F1] text-[#095244] ring-1 ring-[#0D6E5B]/25',
      strokeColor: '#0D6E5B',
      scoreTextClass: 'text-[#095244]',
    };
  }
  if (score >= 55) {
    return {
      label: 'Khá hợp gu',
      badgeClass: 'bg-amber-50 text-amber-900 ring-1 ring-amber-300/70',
      strokeColor: '#D97706',
      scoreTextClass: 'text-amber-800',
    };
  }
  return {
    label: 'Khám phá mới',
    badgeClass: 'bg-stone-100 text-stone-700 ring-1 ring-stone-200',
    strokeColor: '#78716C',
    scoreTextClass: 'text-stone-700',
  };
}

export async function getCompanions(
  accessToken: string,
  config?: CompanionsApiConfig,
): Promise<CompanionsListResponse> {
  return apiFetch<CompanionsListResponse>('/v1/companions', {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function updateCompanionOptIn(
  accessToken: string,
  optIn: boolean,
  config?: CompanionsApiConfig,
): Promise<OptInResponse> {
  return apiFetch<OptInResponse>('/v1/companions/opt-in', {
    method: 'PUT',
    accessToken,
    body: { optIn },
    ...config,
  });
}

export async function getBlockedCompanions(
  accessToken: string,
  config?: CompanionsApiConfig,
): Promise<BlockedCompanionsResponse> {
  return apiFetch<BlockedCompanionsResponse>('/v1/companions/blocks', {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function blockCompanion(
  accessToken: string,
  userId: string,
  config?: CompanionsApiConfig,
): Promise<BlockStatusResponse> {
  return apiFetch<BlockStatusResponse>(`/v1/companions/${encodeURIComponent(userId)}/block`, {
    method: 'POST',
    accessToken,
    ...config,
  });
}

export async function unblockCompanion(
  accessToken: string,
  userId: string,
  config?: CompanionsApiConfig,
): Promise<BlockStatusResponse> {
  return apiFetch<BlockStatusResponse>(`/v1/companions/${encodeURIComponent(userId)}/block`, {
    method: 'DELETE',
    accessToken,
    ...config,
  });
}

export async function reportCompanion(
  accessToken: string,
  userId: string,
  input: { reason: CompanionReportReason; note?: string },
  config?: CompanionsApiConfig,
): Promise<CompanionReportItem> {
  return apiFetch<CompanionReportItem>(`/v1/companions/${encodeURIComponent(userId)}/report`, {
    method: 'POST',
    accessToken,
    body: {
      reason: input.reason,
      ...(input.note !== undefined ? { note: input.note } : {}),
    },
    ...config,
  });
}

export async function getCompanionReports(
  accessToken: string,
  config?: CompanionsApiConfig,
): Promise<CompanionReportsResponse> {
  return apiFetch<CompanionReportsResponse>('/v1/companions/reports', {
    method: 'GET',
    accessToken,
    ...config,
  });
}
