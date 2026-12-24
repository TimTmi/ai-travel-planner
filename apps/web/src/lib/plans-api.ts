import { apiFetch, ApiProblemError, type ApiFetchOptions } from './api-client';
import { formatProblemMessage } from './groups-api';
import type { PlaceMenuItem } from './places-api';

export interface MemberMapEntry {
  label: string;
  userId: string;
}

export interface MemberScore {
  member: string;
  score: number;
  reason: string;
}

export interface Candidate {
  placeId: string;
  scores: MemberScore[];
}

export type TimeOfDay = 'morning' | 'midday' | 'afternoon' | 'evening' | 'night';

export interface FrameSlot {
  date: string;
  timeOfDay: TimeOfDay;
  placeIds: string[];
}

export type AgentLimit = 'tool-calls' | 'repair-rounds' | 'time';

export interface AgentWarning {
  limit: AgentLimit;
  message: string;
}

export type StartPoint = { placeId: string } | { lat: number; lon: number };

export interface StartPlanRunRequest {
  dates: string[];
  dayStart: string;
  dayEnd: string;
  start: StartPoint;
  /** The page's plan session (D19), so Save can close it with the server's times. */
  sessionId?: string;
}

export type PlanSessionMode = 'agent' | 'manual';

export interface PlanSession {
  id: string;
  groupId: string;
  mode: PlanSessionMode;
  openedAt: string;
}

export interface PlanRunProposal {
  runId: string;
  groupId: string;
  stage: 'PROPOSED';
  memberMap: MemberMapEntry[];
  candidates: Candidate[];
  frame: FrameSlot[];
  warning: AgentWarning | null;
}

export interface ScheduleStop {
  placeId: string;
  date: string;
  start: string;
  end: string;
  items: Record<string, string[]>;
}

export interface ScheduleJson {
  stops: ScheduleStop[];
}

export interface CostSummary {
  perMemberVnd: Record<string, number>;
  totalVnd: number;
}

export interface PlanViolation {
  rule: string;
  stopIndex?: number;
  member?: string;
  detail: string;
}

export interface PlanDetail {
  id: string;
  groupId: string;
  runId: string | null;
  createdBy: string | null;
  status: 'DRAFT' | 'SAVED';
  needsReview: boolean;
  highestMemberSpendVnd: number;
  memberMap: MemberMapEntry[];
  schedule: ScheduleJson;
  cost: CostSummary;
  violations: PlanViolation[];
  warning: AgentWarning | null;
  createdAt: string;
  /** Editing together (plan-runs.md §3): sent back in If-Match by the next edit. */
  version: number;
  updatedBy: string | null;
  /** Who made this version, for "who changed it": a display name, "Bạn" or "Thành viên". */
  updatedByLabel: string;
  updatedAt: string;
}

export interface ConfirmRunResponse {
  plan: PlanDetail;
  warning: AgentWarning | null;
}

export type PlansApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export function labelFromMemberMap(
  memberMap: readonly MemberMapEntry[],
  currentUserId: string,
): Record<string, string> {
  const selfId = currentUserId.toLowerCase();
  const labels: Record<string, string> = {};
  let otherIndex = 2;

  for (const entry of memberMap) {
    if (entry.userId.toLowerCase() === selfId) {
      labels[entry.label] = 'Bạn';
    } else {
      labels[entry.label] = `Thành viên ${otherIndex}`;
      otherIndex += 1;
    }
  }
  return labels;
}

export function togglePinOrRemoval(
  state: { pins: string[]; removals: string[] },
  placeId: string,
  action: 'pin' | 'remove',
): { pins: string[]; removals: string[] } {
  if (action === 'pin') {
    const alreadyPinned = state.pins.includes(placeId);
    return {
      pins: alreadyPinned ? state.pins.filter((id) => id !== placeId) : [...state.pins, placeId],
      removals: state.removals.filter((id) => id !== placeId),
    };
  }

  const alreadyRemoved = state.removals.includes(placeId);
  return {
    pins: state.pins.filter((id) => id !== placeId),
    removals: alreadyRemoved
      ? state.removals.filter((id) => id !== placeId)
      : [...state.removals, placeId],
  };
}

export function formatViolationRuleVi(rule: string): string {
  switch (rule) {
    case 'schema':
      return 'Sai định dạng lịch trình (schema)';
    case 'unknown-place':
      return 'Địa điểm không tồn tại (unknown-place)';
    case 'not-candidate':
      return 'Địa điểm không đủ điều kiện (not-candidate)';
    case 'unknown-item':
      return 'Món không tồn tại (unknown-item)';
    case 'closed':
      return 'Ngoài giờ mở cửa (closed)';
    case 'travel-time':
      return 'Không đủ thời gian di chuyển (travel-time)';
    case 'over-member-cap':
      return 'Vượt hạn mức cá nhân (over-member-cap)';
    case 'over-group-total':
      return 'Vượt tổng ngân sách nhóm (over-group-total)';
    case 'rain':
      return 'Mưa trên 60% tại điểm ngoài trời (rain)';
    case 'missing-ticket':
      return 'Thiếu vé vào cổng (missing-ticket)';
    case 'no-item':
      return 'Chưa chọn món tại điểm dừng (no-item)';
    case 'pin-missing':
      return 'Thiếu địa điểm đã ghim (pin-missing)';
    case 'removed-present':
      return 'Còn địa điểm đã loại bỏ (removed-present)';
    case 'no-stops':
      return 'Ngày chưa có điểm dừng (no-stops)';
    case 'outside-request':
      return 'Ngoài khung ngày/giờ yêu cầu (outside-request)';
    default:
      return rule;
  }
}

export function formatLimitLabelVi(limit: AgentLimit): string {
  switch (limit) {
    case 'tool-calls':
      return 'Giới hạn 12 lượt gọi công cụ';
    case 'repair-rounds':
      return 'Giới hạn 2 vòng tự sửa lỗi';
    case 'time':
      return 'Giới hạn 90 giây';
  }
}

export function formatTimeOfDayVi(timeOfDay: TimeOfDay): string {
  switch (timeOfDay) {
    case 'morning':
      return 'Buổi sáng';
    case 'midday':
      return 'Buổi trưa';
    case 'afternoon':
      return 'Buổi chiều';
    case 'evening':
      return 'Buổi tối';
    case 'night':
      return 'Ban đêm';
  }
}

export function pickDefaultMenuItemId(menu: readonly PlaceMenuItem[]): string | null {
  const ticket = menu.find((item) => item.kind === 'ticket');
  if (ticket) return ticket.id;
  return menu[0]?.id ?? null;
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Upcoming Saturday and Sunday in Vietnam time (YYYY-MM-DD). */
export function defaultWeekendDates(now: Date = new Date()): [string, string] {
  const vnMs = now.getTime() + VIETNAM_OFFSET_MS;
  const vnDate = new Date(vnMs);
  const weekday = vnDate.getUTCDay(); // 0=Sun..6=Sat
  const daysToSat = (6 - weekday + 7) % 7;
  const satMs =
    Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate()) +
    daysToSat * DAY_MS;
  const sat = new Date(satMs).toISOString().slice(0, 10);
  const sun = new Date(satMs + DAY_MS).toISOString().slice(0, 10);
  return [sat, sun];
}

/** Someone else's edit was stored first (412 version-mismatch, plan-runs.md §6). */
export interface PlanConflict {
  currentVersion: number;
  updatedByLabel: string;
  updatedAt: string;
}

export interface ParsedPlanError {
  message: string;
  validationErrors: PlanViolation[];
  retryable: boolean;
  conflict?: PlanConflict;
}

export function formatPlanProblemMessage(error: unknown, fallback: string): ParsedPlanError {
  if (error instanceof ApiProblemError) {
    const slug = error.problem.type.split('/').pop() ?? '';
    switch (slug) {
      case 'plan-validation-failed': {
        const validationErrors: PlanViolation[] = (error.problem.errors ?? []).map((entry) => ({
          rule: entry.rule ?? 'schema',
          stopIndex: entry.stopIndex,
          member: entry.member,
          detail: entry.detail,
        }));
        return {
          message:
            'Lịch trình chưa đạt kiểm duyệt ở máy chủ nên chưa thể chia sẻ cho nhóm. Hãy sửa các lỗi bên dưới rồi thử lưu lại.',
          validationErrors,
          retryable: false,
        };
      }
      case 'run-already-confirmed':
        return {
          message: 'Lượt gợi ý này đã được xác nhận hoặc chưa sẵn sàng. Hãy tạo lượt lập lịch mới.',
          validationErrors: [],
          retryable: false,
        };
      case 'version-mismatch': {
        const label = error.problem.updatedByLabel ?? 'Một thành viên';
        return {
          message: `${label} đã thay đổi lịch trình này trước bạn. Thay đổi của bạn chưa được lưu.`,
          validationErrors: [],
          retryable: false,
          conflict: {
            currentVersion: error.problem.currentVersion ?? 0,
            updatedByLabel: label,
            updatedAt: error.problem.updatedAt ?? '',
          },
        };
      }
      case 'precondition-required':
        return {
          message: 'Trang này đã cũ. Hãy tải lại lịch trình rồi chỉnh sửa lại.',
          validationErrors: [],
          retryable: false,
        };
      case 'model-unavailable':
        return {
          message:
            'Dịch vụ AI tạm thời quá tải hoặc không phản hồi. Chưa có lịch trình nào bị tạo sai — bạn có thể bấm thử lại ngay.',
          validationErrors: [],
          retryable: true,
        };
      case 'weather-unavailable':
        return {
          message:
            'Dịch vụ dự báo thời tiết tạm thời không phản hồi nên hệ thống chưa thể kiểm tra mưa. Không có thay đổi nào được lưu — hãy thử lại sau ít phút.',
          validationErrors: [],
          retryable: true,
        };
      case 'not-found':
        return {
          message: 'Không tìm thấy lịch trình hoặc bạn không có quyền xem bản nháp này.',
          validationErrors: [],
          retryable: false,
        };
      default:
        return {
          message: formatProblemMessage(error, fallback),
          validationErrors: [],
          retryable: false,
        };
    }
  }

  return {
    message: formatProblemMessage(error, fallback),
    validationErrors: [],
    retryable: false,
  };
}

/** Opens a plan session when a request page opens (docs/contract/plan-sessions.md §2). */
export async function openPlanSession(
  accessToken: string,
  groupId: string,
  mode: PlanSessionMode,
  config?: PlansApiConfig,
): Promise<PlanSession> {
  return apiFetch<PlanSession>(`/v1/groups/${encodeURIComponent(groupId)}/plan-sessions`, {
    method: 'POST',
    accessToken,
    body: { mode },
    ...config,
  });
}

/** Manual mode: an empty DRAFT for the trip, then PUT and Save (plan-runs.md §9). */
export async function createManualPlan(
  accessToken: string,
  groupId: string,
  body: Omit<StartPlanRunRequest, 'sessionId'> & { sessionId: string },
  config?: PlansApiConfig,
): Promise<PlanDetail> {
  return apiFetch<PlanDetail>(`/v1/groups/${encodeURIComponent(groupId)}/plans`, {
    method: 'POST',
    accessToken,
    body,
    ...config,
  });
}

export async function startPlanRun(
  accessToken: string,
  groupId: string,
  body: StartPlanRunRequest,
  config?: PlansApiConfig,
): Promise<PlanRunProposal> {
  return apiFetch<PlanRunProposal>(`/v1/groups/${encodeURIComponent(groupId)}/plan-runs`, {
    method: 'POST',
    accessToken,
    body,
    ...config,
  });
}

export async function confirmPlanRun(
  accessToken: string,
  runId: string,
  pins: string[],
  removals: string[],
  config?: PlansApiConfig,
): Promise<ConfirmRunResponse> {
  return apiFetch<ConfirmRunResponse>(`/v1/plan-runs/${encodeURIComponent(runId)}/confirm`, {
    method: 'POST',
    accessToken,
    body: { pins, removals },
    ...config,
  });
}

/**
 * PUT /v1/plans/{planId} (plan-runs.md §6): a draft's preview, or a member's edit of a saved plan,
 * sent with the version it was read at so a change made meanwhile answers 412, never overwritten.
 */
export async function editPlan(
  accessToken: string,
  planId: string,
  schedule: ScheduleJson,
  version: number,
  config?: PlansApiConfig,
): Promise<PlanDetail> {
  return apiFetch<PlanDetail>(`/v1/plans/${encodeURIComponent(planId)}`, {
    method: 'PUT',
    accessToken,
    headers: { 'If-Match': `"${version}"` },
    body: schedule,
    ...config,
  });
}

export async function savePlanApi(
  accessToken: string,
  planId: string,
  config?: PlansApiConfig,
): Promise<PlanDetail> {
  return apiFetch<PlanDetail>(`/v1/plans/${encodeURIComponent(planId)}/save`, {
    method: 'POST',
    accessToken,
    ...config,
  });
}

export async function listGroupPlans(
  accessToken: string,
  groupId: string,
  config?: PlansApiConfig,
): Promise<PlanDetail[]> {
  const data = await apiFetch<{ plans: PlanDetail[] }>(
    `/v1/groups/${encodeURIComponent(groupId)}/plans`,
    {
      method: 'GET',
      accessToken,
      ...config,
    },
  );
  return data.plans;
}

export async function getPlanDetail(
  accessToken: string,
  planId: string,
  config?: PlansApiConfig,
): Promise<PlanDetail> {
  return apiFetch<PlanDetail>(`/v1/plans/${encodeURIComponent(planId)}`, {
    method: 'GET',
    accessToken,
    ...config,
  });
}
