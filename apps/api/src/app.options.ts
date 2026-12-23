import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { createCorsOptions } from './http/cors';
import { requestIdMiddleware } from './observability/request-id';

// Shared by main.ts and the test app, so the contract tests run the API exactly as production does.
// bodyParser is off: Nest's parser runs as middleware, before guards, and would answer
// 400 invalid-json before the 401/404/403 checks the contracts require first.
// Handlers read their body with readJsonBody after those checks.
export const APP_OPTIONS = { bodyParser: false } satisfies NestApplicationOptions;

export function configureApp(
  app: INestApplication,
  corsOrigin: string | undefined = process.env['CORS_ORIGIN'],
): void {
  app.enableCors(createCorsOptions(corsOrigin));
  app.use(requestIdMiddleware);
}
