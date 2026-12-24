export interface ProblemErrorItem {
  pointer: string;
  detail: string;
  rule?: string;
  stopIndex?: number;
  member?: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: ProblemErrorItem[];
  groupTotalVnd?: number;
  /** On version-mismatch (plan-runs.md §1): the plan's version now, and who wrote it, when. */
  currentVersion?: number;
  updatedByLabel?: string;
  updatedAt?: string;
}

export class ApiProblemError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail || problem.title);
    this.name = 'ApiProblemError';
    this.problem = problem;
  }
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  accessToken?: string | null;
  /** Extra request headers, such as If-Match. */
  headers?: Record<string, string>;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

function resolveApiBaseUrl(override?: string): string {
  const raw = override ?? process.env.NEXT_PUBLIC_API_URL ?? '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Thiếu cấu hình máy chủ API (NEXT_PUBLIC_API_URL).');
  }
  return trimmed;
}

function isProblemDetails(value: unknown): value is ProblemDetails {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['type'] === 'string' &&
    typeof record['title'] === 'string' &&
    typeof record['status'] === 'number' &&
    typeof record['detail'] === 'string'
  );
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const baseUrl = resolveApiBaseUrl(options.baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
    ...options.headers,
  };

  if (options.accessToken) {
    headers['Authorization'] = `Bearer ${options.accessToken}`;
  }

  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const doFetch = options.fetchImpl ?? fetch;
  const response = await doFetch(url, {
    method: options.method ?? 'GET',
    headers,
    body,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = undefined;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = undefined;
    }
  }

  if (!response.ok) {
    if (isProblemDetails(parsed)) {
      throw new ApiProblemError(parsed);
    }
    throw new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/internal',
      title: response.statusText || 'Lỗi kết nối máy chủ',
      status: response.status,
      detail: text || 'Yêu cầu tới máy chủ thất bại.',
    });
  }

  return parsed as T;
}
