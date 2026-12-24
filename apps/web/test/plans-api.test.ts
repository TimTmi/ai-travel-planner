import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../src/lib/api-client';
import {
  confirmPlanRun,
  createManualPlan,
  defaultWeekendDates,
  editPlan,
  formatPlanProblemMessage,
  formatViolationRuleVi,
  getPlanDetail,
  labelFromMemberMap,
  listGroupPlans,
  openPlanSession,
  pickDefaultMenuItemId,
  savePlanApi,
  startPlanRun,
  togglePinOrRemoval,
} from '../src/lib/plans-api';

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const GROUP_ID = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const RUN_ID = 'a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const PLAN_ID = 'c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40';
const SESSION_ID = '5c1e9a7b-3d2f-4b8e-a6c0-9f1d3e5b7a24';

describe('plans-api pure helpers', () => {
  it('maps memberMap labels to Bạn and Thành viên N without exposing UUIDs', () => {
    const labels = labelFromMemberMap(
      [
        { label: 'm1', userId: BOB },
        { label: 'm2', userId: ALICE },
      ],
      ALICE.toUpperCase(),
    );
    expect(labels).toEqual({ m1: 'Thành viên 2', m2: 'Bạn' });
  });

  it('keeps pins and removals mutually disjoint and supports toggling off', () => {
    let state = { pins: [] as string[], removals: [] as string[] };
    state = togglePinOrRemoval(state, 'p001', 'pin');
    expect(state).toEqual({ pins: ['p001'], removals: [] });

    state = togglePinOrRemoval(state, 'p001', 'remove');
    expect(state).toEqual({ pins: [], removals: ['p001'] });

    state = togglePinOrRemoval(state, 'p001', 'remove');
    expect(state).toEqual({ pins: [], removals: [] });
  });

  it('formats all 15 violation rules with Vietnamese labels and technical codes', () => {
    const rules = [
      'schema',
      'unknown-place',
      'not-candidate',
      'unknown-item',
      'closed',
      'travel-time',
      'over-member-cap',
      'over-group-total',
      'rain',
      'missing-ticket',
      'no-item',
      'pin-missing',
      'removed-present',
      'no-stops',
      'outside-request',
    ];
    for (const rule of rules) {
      expect(formatViolationRuleVi(rule)).toContain(`(${rule})`);
    }
  });

  it('prefers a ticket item when picking a default menu item for a new stop', () => {
    expect(
      pickDefaultMenuItemId([
        { id: 'p001-m2', name: 'Cà phê', kind: 'drink', priceVnd: 30_000 },
        { id: 'p001-m1', name: 'Vé vào cổng', kind: 'ticket', priceVnd: 60_000 },
      ]),
    ).toBe('p001-m1');
    expect(
      pickDefaultMenuItemId([{ id: 'p128-m1', name: 'Trà sữa', kind: 'drink', priceVnd: 45_000 }]),
    ).toBe('p128-m1');
    expect(pickDefaultMenuItemId([])).toBeNull();
  });

  it('computes upcoming Saturday and Sunday in Vietnam time', () => {
    // 2026-12-11 (Friday) -> Sat 2026-12-12, Sun 2026-12-13
    expect(defaultWeekendDates(new Date('2026-12-11T05:00:00.000Z'))).toEqual([
      '2026-12-12',
      '2026-12-13',
    ]);
  });

  it('extracts structured validation errors from 422 plan-validation-failed and retryable 503s', () => {
    const validationErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/plan-validation-failed',
      title: 'Plan violates rules',
      status: 422,
      detail: 'Plan failed 2 validation rules',
      errors: [
        { rule: 'closed', pointer: '/stops/0', stopIndex: 0, detail: 'p002 is closed on Mon' },
        {
          rule: 'no-item',
          pointer: '/stops/0',
          stopIndex: 0,
          member: 'm1',
          detail: 'm1 has no item',
        },
      ],
    });
    const parsed = formatPlanProblemMessage(validationErr, 'Lỗi');
    expect(parsed.retryable).toBe(false);
    expect(parsed.validationErrors).toHaveLength(2);
    expect(parsed.validationErrors.map((e) => e.rule)).toEqual(['closed', 'no-item']);

    const modelErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/model-unavailable',
      title: 'Planning service unavailable',
      status: 503,
      detail: 'down',
    });
    expect(formatPlanProblemMessage(modelErr, 'Lỗi').retryable).toBe(true);

    const weatherErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/weather-unavailable',
      title: 'Weather service unavailable',
      status: 503,
      detail: 'down',
    });
    expect(formatPlanProblemMessage(weatherErr, 'Lỗi').retryable).toBe(true);

    const notFoundErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/not-found',
      title: 'Not Found',
      status: 404,
      detail: 'Plan not found',
    });
    expect(formatPlanProblemMessage(notFoundErr, 'Lỗi')).toEqual({
      message: 'Không tìm thấy lịch trình hoặc bạn không có quyền xem bản nháp này.',
      validationErrors: [],
      retryable: false,
    });

    // D17: another member's edit was stored first; the banner names who and when.
    const conflictErr = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/version-mismatch',
      title: 'Plan changed since read',
      status: 412,
      detail: 'The plan is at version 4; reload it and apply the change again.',
      currentVersion: 4,
      updatedByLabel: 'Lan',
      updatedAt: '2026-12-24T07:02:11.000Z',
    });
    expect(formatPlanProblemMessage(conflictErr, 'Lỗi')).toEqual({
      message: 'Lan đã thay đổi lịch trình này trước bạn. Thay đổi của bạn chưa được lưu.',
      validationErrors: [],
      retryable: false,
      conflict: { currentVersion: 4, updatedByLabel: 'Lan', updatedAt: '2026-12-24T07:02:11.000Z' },
    });
  });
});

describe('editPlan', () => {
  it('sends the version it read as a strong If-Match (plan-runs.md §6)', async () => {
    let sent: Record<string, string> = {};
    const mockFetch: typeof fetch = async (_input, init) => {
      sent = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    await editPlan('tok-1', PLAN_ID, { stops: [] }, 7, {
      baseUrl: 'https://api.example.test',
      fetchImpl: mockFetch,
    });
    expect(sent).toMatchObject({
      Authorization: 'Bearer tok-1',
      'Content-Type': 'application/json',
      'If-Match': '"7"',
    });
  });
});

describe('plans-api HTTP wrappers', () => {
  it('calls all 6 B7 endpoints with Bearer auth and expected payloads', async () => {
    const calls: { url: string; method?: string; auth?: string; body?: string }[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method: init?.method,
        auth: headers['Authorization'],
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.endsWith('/plans') && init?.method === 'GET') {
        return new Response(JSON.stringify({ plans: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const cfg = { baseUrl: 'https://api.example.test', fetchImpl: mockFetch };

    await openPlanSession('tok-1', GROUP_ID, 'agent', cfg);
    await createManualPlan(
      'tok-1',
      GROUP_ID,
      {
        dates: ['2026-12-12'],
        dayStart: '08:00',
        dayEnd: '21:00',
        start: { placeId: 'p001' },
        sessionId: SESSION_ID,
      },
      cfg,
    );
    await startPlanRun(
      'tok-1',
      GROUP_ID,
      {
        dates: ['2026-12-12'],
        dayStart: '08:00',
        dayEnd: '21:00',
        start: { placeId: 'p001' },
        sessionId: SESSION_ID,
      },
      cfg,
    );
    await confirmPlanRun('tok-1', RUN_ID, ['p001'], ['p002'], cfg);
    await editPlan('tok-1', PLAN_ID, { stops: [] }, 3, cfg);
    await savePlanApi('tok-1', PLAN_ID, cfg);
    await listGroupPlans('tok-1', GROUP_ID, cfg);
    await getPlanDetail('tok-1', PLAN_ID, cfg);

    expect(calls).toEqual([
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/plan-sessions`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ mode: 'agent' }),
      },
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/plans`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: JSON.stringify({
          dates: ['2026-12-12'],
          dayStart: '08:00',
          dayEnd: '21:00',
          start: { placeId: 'p001' },
          sessionId: SESSION_ID,
        }),
      },
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/plan-runs`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: JSON.stringify({
          dates: ['2026-12-12'],
          dayStart: '08:00',
          dayEnd: '21:00',
          start: { placeId: 'p001' },
          sessionId: SESSION_ID,
        }),
      },
      {
        url: `https://api.example.test/v1/plan-runs/${RUN_ID}/confirm`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ pins: ['p001'], removals: ['p002'] }),
      },
      {
        url: `https://api.example.test/v1/plans/${PLAN_ID}`,
        method: 'PUT',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ stops: [] }),
      },
      {
        url: `https://api.example.test/v1/plans/${PLAN_ID}/save`,
        method: 'POST',
        auth: 'Bearer tok-1',
        body: undefined,
      },
      {
        url: `https://api.example.test/v1/groups/${GROUP_ID}/plans`,
        method: 'GET',
        auth: 'Bearer tok-1',
        body: undefined,
      },
      {
        url: `https://api.example.test/v1/plans/${PLAN_ID}`,
        method: 'GET',
        auth: 'Bearer tok-1',
        body: undefined,
      },
    ]);
  });
});
