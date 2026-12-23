import { AsyncLocalStorage } from 'node:async_hooks';
import type { LoggerService } from '@nestjs/common';

// One JSON line per event on stdout (PA#5 D15): Render keeps it, and A1 sends the same lines to Loki.
// A line never carries an email, a display name, a prompt or the model key: the fields below are the
// only keys a caller can type, keys that could hold personal data are dropped at run time anyway, and
// every string value has emails and the key's value replaced.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogValue = string | number | boolean | null | undefined;

export interface LogFields {
  /** Outside a plan run: one id per HTTP request (also sent back as X-Request-Id). */
  requestId?: string;
  /** Inside a plan run: agent_runs.id. */
  runId?: string;
  /** Never a user id, a name or an email. */
  groupId?: string;
  sessionId?: string;
  traceId?: string;
  [key: string]: LogValue | { name: string; message: string };
}

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export interface LoggerOptions {
  service: string;
  write: (line: string) => void;
  now?: () => Date;
  /** Exact values never to write, such as FIREWORKS_API_KEY's. Read on each line. */
  secrets?: () => (string | undefined)[];
}

const DROPPED_KEYS = new Set([
  'email',
  'displayname',
  'display_name',
  'name',
  'username',
  'password',
  'authorization',
  'token',
  'accesstoken',
  'prompt',
  'messages',
]);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const REDACTED = '[redacted]';

const context = new AsyncLocalStorage<LogFields>();

/** Every line logged inside fn (and what it awaits) carries these fields too. */
export function withLogContext<T>(fields: LogFields, fn: () => T): T {
  return context.run({ ...context.getStore(), ...fields }, fn);
}

/** For an `error` field: the name and message only, never the stack or the cause. */
export function errorFields(error: unknown): { name: string; message: string } {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { name: 'NonError', message: String(error) };
}

export function createLogger(options: LoggerOptions): Logger {
  const now = options.now ?? (() => new Date());

  function scrub(text: string, secrets: string[]): string {
    let out = text.replace(EMAIL, REDACTED);
    for (const secret of secrets) out = out.split(secret).join(REDACTED);
    return out;
  }

  function emit(level: LogLevel, event: string, fields: LogFields = {}): void {
    const secrets = (options.secrets?.() ?? []).filter(
      (s): s is string => typeof s === 'string' && s.length >= 8,
    );
    const line: Record<string, unknown> = {
      level,
      time: now().toISOString(),
      service: options.service,
      event: scrub(event, secrets),
    };
    for (const [key, value] of Object.entries({ ...context.getStore(), ...fields })) {
      if (value === undefined || DROPPED_KEYS.has(key.toLowerCase()) || key in line) continue;
      if (typeof value === 'string') line[key] = scrub(value, secrets);
      else if (value !== null && typeof value === 'object') {
        line[key] = { name: scrub(value.name, secrets), message: scrub(value.message, secrets) };
      } else line[key] = value;
    }
    options.write(JSON.stringify(line));
  }

  return {
    debug: (event, fields) => emit('debug', event, fields),
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
  };
}

export const logger: Logger = createLogger({
  service: 'api',
  write: (line) => process.stdout.write(`${line}\n`),
  secrets: () => [process.env.FIREWORKS_API_KEY],
});

/** Nest's own messages (start-up, routes) in the same JSON format. */
export class NestJsonLogger implements LoggerService {
  constructor(private readonly target: Logger = logger) {}

  log(message: unknown, context?: string): void {
    this.target.info('nest', { context, message: String(message) });
  }
  error(message: unknown, stackOrContext?: string, context?: string): void {
    this.target.error('nest', { context: context ?? stackOrContext, message: String(message) });
  }
  warn(message: unknown, context?: string): void {
    this.target.warn('nest', { context, message: String(message) });
  }
  debug(message: unknown, context?: string): void {
    this.target.debug('nest', { context, message: String(message) });
  }
  verbose(message: unknown, context?: string): void {
    this.target.debug('nest', { context, message: String(message) });
  }
}
