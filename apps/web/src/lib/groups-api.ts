import { apiFetch, ApiProblemError, type ApiFetchOptions } from './api-client';

export interface GroupMember {
  userId: string;
  capVnd: number | null;
  updatedAt: string;
}

export interface GroupDetail {
  id: string;
  totalVnd: number;
  createdBy: string | null;
  inviteToken: string;
  createdAt: string;
  members: GroupMember[];
}

export interface GroupSummary {
  id: string;
  totalVnd: number;
  createdBy: string | null;
  memberCount: number;
  createdAt: string;
}

export interface RotatedInviteToken {
  groupId: string;
  inviteToken: string;
}

export interface AffectedPlan {
  id: string;
  highestMemberSpendVnd: number;
}

export interface SpendingCapResult {
  groupId: string;
  userId: string;
  capVnd: number | null;
  updatedAt: string;
  affectedPlans: AffectedPlan[];
}

export interface LabeledGroupMember {
  member: GroupMember;
  label: string;
  isSelf: boolean;
  isCreator: boolean;
}

export type ApiClientConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

const VND_FORMATTER = new Intl.NumberFormat('vi-VN');

export function formatVnd(amount: number): string {
  return `${VND_FORMATTER.format(amount)} ₫`;
}

export function formatDateTimeVi(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function parseVndInput(raw: string): number | null {
  const cleaned = raw.replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  return value;
}

export function extractInviteToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const joinMarker = '/join/';
  const markerIndex = trimmed.indexOf(joinMarker);
  if (markerIndex !== -1) {
    const afterJoin = trimmed.slice(markerIndex + joinMarker.length);
    const segment = afterJoin.split(/[/?#]/)[0] ?? '';
    if (!segment) return null;
    try {
      const decoded = decodeURIComponent(segment).trim();
      return decoded.length > 0 && !/\s/.test(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  return /\s/.test(trimmed) ? null : trimmed;
}

export function computeLowestCap(members: GroupMember[]): number | null {
  let lowest: number | null = null;
  for (const member of members) {
    if (member.capVnd === null) continue;
    if (lowest === null || member.capVnd < lowest) {
      lowest = member.capVnd;
    }
  }
  return lowest;
}

export function labelGroupMembers(
  members: GroupMember[],
  currentUserId: string,
  createdBy: string | null,
): LabeledGroupMember[] {
  const selfId = currentUserId.toLowerCase();
  const creatorId = createdBy?.toLowerCase() ?? null;

  const selfMembers: LabeledGroupMember[] = [];
  const otherMembers: LabeledGroupMember[] = [];

  for (const member of members) {
    const memberId = member.userId.toLowerCase();
    const isCreator = creatorId !== null && memberId === creatorId;
    if (memberId === selfId) {
      selfMembers.push({ member, label: 'Bạn', isSelf: true, isCreator });
    } else {
      otherMembers.push({
        member,
        label: `Thành viên ${otherMembers.length + 2}`,
        isSelf: false,
        isCreator,
      });
    }
  }

  return [...selfMembers, ...otherMembers];
}

export function formatProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiProblemError) {
    const slug = error.problem.type.split('/').pop() ?? '';
    switch (slug) {
      case 'unauthenticated':
        return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
      case 'not-found':
        return 'Không tìm thấy nhóm hoặc đường dẫn mời không còn hiệu lực.';
      case 'forbidden':
        return 'Bạn không có quyền thực hiện thao tác này.';
      case 'cap-above-group-total':
        return typeof error.problem.groupTotalVnd === 'number'
          ? `Hạn mức cá nhân không được vượt quá tổng ngân sách nhóm (${formatVnd(error.problem.groupTotalVnd)}).`
          : 'Hạn mức cá nhân không được vượt quá tổng ngân sách nhóm.';
      case 'validation':
      case 'invalid-json':
        return 'Dữ liệu nhập chưa hợp lệ. Vui lòng kiểm tra lại.';
      default:
        return fallback;
    }
  }

  if (error instanceof Error && error.message.includes('NEXT_PUBLIC_API_URL')) {
    return error.message;
  }

  return fallback;
}

export async function listGroups(
  accessToken: string,
  config?: ApiClientConfig,
): Promise<GroupSummary[]> {
  const data = await apiFetch<{ groups: GroupSummary[] }>('/v1/groups', {
    method: 'GET',
    accessToken,
    ...config,
  });
  return data.groups;
}

export async function createGroup(
  accessToken: string,
  totalVnd: number,
  config?: ApiClientConfig,
): Promise<GroupDetail> {
  return apiFetch<GroupDetail>('/v1/groups', {
    method: 'POST',
    accessToken,
    body: { totalVnd },
    ...config,
  });
}

export async function getGroup(
  accessToken: string,
  groupId: string,
  config?: ApiClientConfig,
): Promise<GroupDetail> {
  return apiFetch<GroupDetail>(`/v1/groups/${encodeURIComponent(groupId)}`, {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function rotateInviteToken(
  accessToken: string,
  groupId: string,
  config?: ApiClientConfig,
): Promise<RotatedInviteToken> {
  return apiFetch<RotatedInviteToken>(`/v1/groups/${encodeURIComponent(groupId)}/invite-token`, {
    method: 'POST',
    accessToken,
    ...config,
  });
}

export async function joinGroup(
  accessToken: string,
  inviteToken: string,
  config?: ApiClientConfig,
): Promise<GroupDetail> {
  return apiFetch<GroupDetail>('/v1/groups/join', {
    method: 'POST',
    accessToken,
    body: { inviteToken },
    ...config,
  });
}

export async function setSpendingCap(
  accessToken: string,
  groupId: string,
  userId: string,
  capVnd: number | null,
  config?: ApiClientConfig,
): Promise<SpendingCapResult> {
  return apiFetch<SpendingCapResult>(
    `/v1/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/spending-cap`,
    {
      method: 'PUT',
      accessToken,
      body: { capVnd },
      ...config,
    },
  );
}
