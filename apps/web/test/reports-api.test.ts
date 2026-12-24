import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../src/lib/api-client';
import {
  formatReasonVi,
  formatReportProblem,
  getRunLog,
  grafanaTraceUrl,
  listReports,
  noteLength,
  reportStop,
  STOP_REPORT_REASONS,
} from '../src/lib/reports-api';

const PLAN_ID = 'c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40';
const RUN_ID = 'a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const TRACE_ID = 'a1b2c3d45e6f4a7b8c9d0e1f2a3b4c5d';
const PROBLEM = 'https://ai-travel-planner.example/problems/';

function problem(slug: string, status: number, extra: Record<string, unknown> = {}) {
  return new ApiProblemError({
    type: `${PROBLEM}${slug}`,
    title: slug,
    status,
    detail: 'x',
    ...extra,
  });
}

describe('reports-api pure helpers', () => {
  it('names every reason in Vietnamese', () => {
    expect(STOP_REPORT_REASONS.map(formatReasonVi)).toEqual([
      'Đóng cửa',
      'Sai giá',
      'Quá xa',
      'Không phù hợp',
    ]);
  });

  it('counts a note as the API does: code points, after trimming', () => {
    expect(noteLength('  ab  ')).toBe(2);
    expect(noteLength('😀😀')).toBe(2);
  });

  it('builds the Grafana link from a template holding {traceId}', () => {
    const template = 'https://stack.grafana.net/explore?left=%7B%22query%22%3A%22{traceId}%22%7D';
    expect(grafanaTraceUrl(TRACE_ID, template)).toBe(
      `https://stack.grafana.net/explore?left=%7B%22query%22%3A%22${TRACE_ID}%22%7D`,
    );
    expect(grafanaTraceUrl(TRACE_ID, 'https://g.example/a/{traceId}/b/{traceId}')).toBe(
      `https://g.example/a/${TRACE_ID}/b/${TRACE_ID}`,
    );
  });

  it('gives no link without a usable template or trace id', () => {
    expect(grafanaTraceUrl(TRACE_ID, undefined)).toBeNull();
    expect(grafanaTraceUrl(TRACE_ID, '')).toBeNull();
    expect(grafanaTraceUrl(TRACE_ID, 'https://stack.grafana.net/explore')).toBeNull();
    expect(grafanaTraceUrl(TRACE_ID, 'http://stack.grafana.net/{traceId}')).toBeNull();
    expect(grafanaTraceUrl(TRACE_ID, 'javascript:alert({traceId})')).toBeNull();
    expect(grafanaTraceUrl('not-a-trace', 'https://g.example/{traceId}')).toBeNull();
    expect(grafanaTraceUrl(TRACE_ID.toUpperCase(), 'https://g.example/{traceId}')).toBeNull();
  });

  it('explains each refusal of a report', () => {
    expect(formatReportProblem(problem('plan-not-saved', 409))).toMatch(/đã lưu/);
    expect(
      formatReportProblem(problem('version-mismatch', 412, { updatedByLabel: 'Lan' })),
    ).toMatch(/^Lan vừa thay đổi/);
    expect(formatReportProblem(problem('not-found', 404))).toMatch(/Không tìm thấy điểm dừng/);
    expect(formatReportProblem(problem('validation', 400))).toMatch(/500 ký tự/);
    expect(formatReportProblem(problem('precondition-required', 428))).toMatch(/tải lại/);
  });
});

describe('reports-api HTTP wrappers', () => {
  it('reports a stop with If-Match and Bearer auth, and reads the list and a run log', async () => {
    const calls: {
      url: string;
      method?: string;
      headers: Record<string, string>;
      body?: string;
    }[] = [];
    const mockFetch: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({
        url,
        method: init?.method,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      const body = url.endsWith('/v1/reports') ? { reports: [{ id: 'r1' }] } : { ok: true };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    };
    const cfg = { baseUrl: 'https://api.example.test', fetchImpl: mockFetch };

    await reportStop('tok', PLAN_ID, 2, 7, { reason: 'wrong_price', note: 'giá 50k' }, cfg);
    expect(await listReports('tok', cfg)).toEqual([{ id: 'r1' }]);
    await getRunLog('tok', RUN_ID, cfg);

    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['POST', `https://api.example.test/v1/plans/${PLAN_ID}/stops/2/reports`],
      ['GET', 'https://api.example.test/v1/reports'],
      ['GET', `https://api.example.test/v1/plan-runs/${RUN_ID}/log`],
    ]);
    expect(calls[0]?.headers).toMatchObject({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
      'If-Match': '"7"',
    });
    expect(JSON.parse(calls[0]?.body ?? '')).toEqual({ reason: 'wrong_price', note: 'giá 50k' });
    for (const call of calls) expect(call.headers['Authorization']).toBe('Bearer tok');
  });
});
