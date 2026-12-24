import { ApiProblemError, apiFetch, type ApiFetchOptions } from './api-client';
import { formatPlanProblemMessage } from './plans-api';

// docs/contract/reports.md: report a problem with a stop of a saved plan, the report list, and the
// log of a plan run with the reports on it and a link to its trace in Grafana.

export type StopReportReason = 'closed' | 'wrong_price' | 'too_far' | 'bad_fit';

export const STOP_REPORT_REASONS: readonly StopReportReason[] = [
  'closed',
  'wrong_price',
  'too_far',
  'bad_fit',
];

/** reports.md §3: the note's limit, in Unicode code points. */
export const NOTE_MAX_CODE_POINTS = 500;

export interface StopReport {
  id: string;
  planId: string;
  groupId: string;
  runId: string | null;
  planVersion: number;
  stopIndex: number;
  placeId: string;
  placeName: string | null;
  date: string;
  reason: StopReportReason;
  note: string;
  reporterLabel: string;
  isMine: boolean;
  createdAt: string;
}

export interface RunLogToolCall {
  seq: number;
  tool: string;
  args: string;
  ok: boolean;
  error: string | null;
  durationMs: number;
  createdAt: string;
}

export interface BlockedViolation {
  rule: string;
  pointer?: string;
  stopIndex?: number;
  member?: string;
  detail: string;
}

/** One answer the checks refused: a stage 1 issue is a string, a stage 2 problem a violation. */
export interface BlockedAnswer {
  stage: 'propose' | 'build';
  problems: (string | BlockedViolation)[];
}

export interface RunLog {
  runId: string;
  groupId: string;
  traceId: string;
  stage: 'PROPOSING' | 'PROPOSED' | 'BUILDING' | 'BUILT';
  startedAt: string;
  planId: string | null;
  planStatus: 'DRAFT' | 'SAVED' | null;
  toolCalls: number;
  repairRounds: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  warning: Partial<Record<'propose' | 'build', { limit: string; message: string }>> | null;
  violationsBlocked: BlockedAnswer[];
  toolLog: RunLogToolCall[];
  reports: StopReport[];
}

export type ReportsApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export function formatReasonVi(reason: StopReportReason): string {
  switch (reason) {
    case 'closed':
      return 'Đóng cửa';
    case 'wrong_price':
      return 'Sai giá';
    case 'too_far':
      return 'Quá xa';
    case 'bad_fit':
      return 'Không phù hợp';
  }
}

/** The note's length as the API counts it: in code points, after trimming. */
export function noteLength(note: string): number {
  return [...note.trim()].length;
}

/**
 * The Grafana link of a run's trace, from a template holding `{traceId}` (the Explore URL of one
 * trace, with its id replaced), or null when there is no usable template. Only https: links.
 */
export function grafanaTraceUrl(
  traceId: string,
  template: string | undefined = process.env.NEXT_PUBLIC_GRAFANA_TRACE_URL,
): string | null {
  const raw = template?.trim() ?? '';
  if (!/^[0-9a-f]{32}$/.test(traceId) || !raw.includes('{traceId}')) return null;
  const url = raw.split('{traceId}').join(traceId);
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** A message for a refused report; the plan's own problems are worded as for an edit. */
export function formatReportProblem(error: unknown): string {
  if (error instanceof ApiProblemError) {
    const slug = error.problem.type.split('/').pop() ?? '';
    if (slug === 'plan-not-saved') {
      return 'Chỉ báo lỗi được trên lịch trình đã lưu cho nhóm.';
    }
    if (slug === 'version-mismatch') {
      const label = error.problem.updatedByLabel ?? 'Một thành viên';
      return `${label} vừa thay đổi lịch trình này. Hãy tải lại rồi báo lỗi trên lịch trình mới.`;
    }
    if (slug === 'validation') {
      return `Ghi chú dài quá ${NOTE_MAX_CODE_POINTS} ký tự hoặc có ký tự không hợp lệ (như phím Tab).`;
    }
    if (slug === 'not-found') {
      return 'Không tìm thấy điểm dừng này. Hãy tải lại lịch trình.';
    }
  }
  return formatPlanProblemMessage(error, 'Chưa gửi được báo lỗi. Hãy thử lại.').message;
}

/** POST /v1/plans/{planId}/stops/{stopIndex}/reports, at the version the stop was read at. */
export async function reportStop(
  accessToken: string,
  planId: string,
  stopIndex: number,
  version: number,
  body: { reason: StopReportReason; note?: string },
  config?: ReportsApiConfig,
): Promise<StopReport> {
  return apiFetch<StopReport>(
    `/v1/plans/${encodeURIComponent(planId)}/stops/${stopIndex}/reports`,
    {
      method: 'POST',
      accessToken,
      headers: { 'If-Match': `"${version}"` },
      body,
      ...config,
    },
  );
}

export async function listReports(
  accessToken: string,
  config?: ReportsApiConfig,
): Promise<StopReport[]> {
  const data = await apiFetch<{ reports: StopReport[] }>('/v1/reports', {
    method: 'GET',
    accessToken,
    ...config,
  });
  return data.reports;
}

export async function getRunLog(
  accessToken: string,
  runId: string,
  config?: ReportsApiConfig,
): Promise<RunLog> {
  return apiFetch<RunLog>(`/v1/plan-runs/${encodeURIComponent(runId)}/log`, {
    method: 'GET',
    accessToken,
    ...config,
  });
}
