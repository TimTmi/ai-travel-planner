import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CACHE_SECONDS, FORECAST_URL, GET } from '../src/app/api/open-meteo/route';

// The weather relay apps/api reads through OPEN_METEO_URL on the deployment. Every test stubs the
// global fetch: none reaches Open-Meteo.

const ANSWER = JSON.stringify({
  utc_offset_seconds: 25200,
  hourly: { time: ['2027-01-01T14:00'], precipitation_probability: [80] },
});

function stubFetch(respond: () => Promise<Response>) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(respond);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/open-meteo', () => {
  it('fetches the same fixed URL as apps/api, and only that one', async () => {
    const apiSource = readFileSync(
      resolve(__dirname, '../../api/src/weather/open-meteo.ts'),
      'utf8',
    );
    const [, first, second] =
      /export const OPEN_METEO_URL =\s*'([^']+)' \+\s*'([^']+)';/.exec(apiSource) ?? [];
    expect(FORECAST_URL).toBe(`${first}${second}`);

    const fetch = stubFetch(() => Promise.resolve(new Response(ANSWER)));
    await GET();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(FORECAST_URL);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store' });
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('takes no request: nothing a caller sends can change what it fetches', () => {
    expect(GET).toHaveLength(0);
  });

  it('answers with Open-Meteo’s answer unchanged, cached on the CDN for 15 minutes', async () => {
    stubFetch(() => Promise.resolve(new Response(ANSWER)));
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(ANSWER);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(CACHE_SECONDS).toBe(900);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=900');
  });

  for (const status of [429, 500, 503, 400]) {
    it(`passes Open-Meteo’s HTTP ${status} on, uncached and without its text`, async () => {
      stubFetch(() =>
        Promise.resolve(new Response('{"error":true,"reason":"QUOTED-REASON"}', { status })),
      );
      const response = await GET();
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.text()).toBe('');
    });
  }

  it('answers 502, uncached, when Open-Meteo does not answer', async () => {
    stubFetch(() => Promise.reject(new TypeError('fetch failed')));
    const response = await GET();
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 502, uncached and without its text, when the answer is not JSON', async () => {
    stubFetch(() => Promise.resolve(new Response('<html>QUOTED-PAGE</html>')));
    const response = await GET();
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('');
  });

  it('answers 502, uncached, when the body is cut while it is read', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error('socket hang up'));
            },
          }),
        ),
      ),
    );
    const response = await GET();
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
