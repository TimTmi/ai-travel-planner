// A relay for apps/api's live weather read, for hosts whose shared address Open-Meteo rate limits
// (Render's free plan answers HTTP 429). It fetches one fixed URL, the same as apps/api's own, and
// takes nothing from the request, so it can reach nothing else. It holds no secret. Open-Meteo's
// answer goes back unchanged: apps/api checks it. Only a usable answer is cached, on Vercel's CDN,
// so Open-Meteo sees about one request each 15 minutes; a failure is never cached.

/** The URL apps/api fetches when not relayed (apps/api/src/weather/open-meteo.ts); a test checks. */
export const FORECAST_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=10.78&longitude=106.7' +
  '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7';

/** How long the CDN keeps a usable answer: apps/api keeps its own copy for up to an hour more. */
export const CACHE_SECONDS = 15 * 60;

/** Below apps/api's own 10 s, so it hears this relay's answer rather than cutting it. */
const FETCH_TIMEOUT_MS = 8 * 1000;

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * A failure, never cached and never with Open-Meteo's text: apps/api reads only the status, which is
 * Open-Meteo's own when it answered (so apps/api's log still says 429), else 502.
 */
function unavailable(status = 502): Response {
  return new Response(null, { status, headers: NO_STORE });
}

export async function GET(): Promise<Response> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(FORECAST_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    text = await response.text();
  } catch {
    return unavailable();
  }
  if (!response.ok) return unavailable(response.status);
  try {
    // An answer that is not JSON is not cached either.
    JSON.parse(text);
  } catch {
    return unavailable();
  }
  return new Response(text, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=0, s-maxage=${CACHE_SECONDS}`,
    },
  });
}
