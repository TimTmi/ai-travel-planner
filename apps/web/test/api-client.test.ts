import { describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiProblemError } from '../src/lib/api-client';

describe('apiFetch', () => {
  it('sends Authorization Bearer token and JSON body when provided', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const data = await apiFetch<{ ok: boolean }>('/v1/groups', {
      method: 'POST',
      body: { totalVnd: 2_000_000 },
      accessToken: 'test-jwt-token',
      baseUrl: 'https://api.example/',
      fetchImpl: fetchMock,
    });

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example/v1/groups');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      Accept: 'application/json, application/problem+json',
      Authorization: 'Bearer test-jwt-token',
      'Content-Type': 'application/json',
    });
    expect(init?.body).toBe(JSON.stringify({ totalVnd: 2_000_000 }));
  });

  it('omits Authorization and Content-Type on public GET requests', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ places: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await apiFetch('/v1/places?category=cafe', {
      baseUrl: 'https://api.example',
      fetchImpl: fetchMock,
    });

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.method).toBe('GET');
    expect(init?.headers).toEqual({
      Accept: 'application/json, application/problem+json',
    });
    expect(init?.body).toBeUndefined();
  });

  it('throws ApiProblemError with parsed RFC 9457 fields on error responses', async () => {
    const problem = {
      type: 'https://ai-travel-planner.example/problems/plan-validation-failed',
      title: 'Plan violates rules',
      status: 422,
      detail: 'Plan failed 1 validation rule',
      errors: [{ rule: 'closed', pointer: '/stops/0', stopIndex: 0, detail: 'p002 is closed' }],
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(problem), {
        status: 422,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    await expect(
      apiFetch('/v1/plans/123/save', {
        method: 'POST',
        accessToken: 'tok',
        baseUrl: 'https://api.example',
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: 'ApiProblemError',
      problem,
    } satisfies Partial<ApiProblemError>);
  });

  it('falls back to a generic ApiProblemError on non-JSON error responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }));

    await expect(
      apiFetch('/health', {
        baseUrl: 'https://api.example',
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: 'ApiProblemError',
      problem: { status: 502, detail: 'Bad Gateway' },
    });
  });
});
