import { randomUUID } from 'node:crypto';
import { withLogContext } from './logger';

interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

/** Gives each request its own id, sent back as X-Request-Id and carried by every line it logs. */
export function requestIdMiddleware(_req: unknown, res: HeaderResponse, next: () => void): void {
  const requestId = randomUUID();
  res.setHeader('X-Request-Id', requestId);
  withLogContext({ requestId }, next);
}
