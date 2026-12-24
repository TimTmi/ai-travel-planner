import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  const origins = raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);

  for (const origin of origins) {
    if (origin === '*') {
      throw new Error('CORS_ORIGIN must list explicit web origin(s), never "*".');
    }
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN entry "${origin}": expected an http(s) origin.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid CORS_ORIGIN protocol in "${origin}": expected http or https.`);
    }
    if (parsed.origin !== origin) {
      throw new Error(
        `CORS_ORIGIN entry "${origin}" must not include a path, query or hash (use "${parsed.origin}").`,
      );
    }
  }

  return origins;
}

export function createCorsOptions(raw: string | undefined): CorsOptions {
  const allowed = parseCorsOrigins(raw);
  return {
    origin: allowed.length > 0 ? allowed : false,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    // If-Match: an edit of a saved plan sends the version it read (plan-runs.md §6).
    allowedHeaders: ['Authorization', 'Content-Type', 'If-Match'],
    credentials: false,
  };
}
