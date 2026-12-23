import { describe, expect, it } from 'vitest';
import { createLogger, errorFields, NestJsonLogger, withLogContext } from './logger';
import { requestIdMiddleware } from './request-id';

// Low entropy on purpose: a made-up key that secret scanners do not take for a real one.
const KEY = 'test-key-test-key-test-key';
const NOW = new Date('2026-12-22T09:30:00.000Z');

function capture() {
  const lines: string[] = [];
  const log = createLogger({
    service: 'api',
    write: (line) => lines.push(line),
    now: () => NOW,
    secrets: () => [KEY, undefined, ''],
  });
  const parsed = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { log, lines, parsed };
}

describe('createLogger', () => {
  it('writes one JSON line with level, time, service and event, then the fields', () => {
    const { log, lines, parsed } = capture();
    log.info('plan_session.opened', { sessionId: 's-1', groupId: 'g-1', durationMs: 12 });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    expect(parsed()).toEqual([
      {
        level: 'info',
        time: '2026-12-22T09:30:00.000Z',
        service: 'api',
        event: 'plan_session.opened',
        sessionId: 's-1',
        groupId: 'g-1',
        durationMs: 12,
      },
    ]);
  });

  it.each(['debug', 'info', 'warn', 'error'] as const)('writes level %s', (level) => {
    const { log, parsed } = capture();
    log[level]('e');
    expect(parsed()[0]?.['level']).toBe(level);
  });

  it('never lets a field overwrite level, time, service or event, and leaves out undefined', () => {
    const { log, parsed } = capture();
    log.warn('real', {
      level: 'info',
      time: 'then',
      service: 'web',
      event: 'fake',
      runId: undefined,
    });
    expect(parsed()).toEqual([
      { level: 'warn', time: '2026-12-22T09:30:00.000Z', service: 'api', event: 'real' },
    ]);
  });

  it('adds the context fields to every line inside withLogContext, nested, and nothing outside', async () => {
    const { log, parsed } = capture();
    await withLogContext({ requestId: 'r-1' }, async () => {
      await Promise.resolve();
      withLogContext({ runId: 'run-1', traceId: 't-1' }, () => log.info('inner'));
      log.info('outer');
    });
    log.info('after');

    expect(
      parsed().map(({ event, requestId, runId, traceId }) => ({
        event,
        requestId,
        runId,
        traceId,
      })),
    ).toEqual([
      { event: 'inner', requestId: 'r-1', runId: 'run-1', traceId: 't-1' },
      { event: 'outer', requestId: 'r-1', runId: undefined, traceId: undefined },
      { event: 'after', requestId: undefined, runId: undefined, traceId: undefined },
    ]);
  });
});

describe('a log line never carries an email, a display name, a prompt or the model key (D15)', () => {
  it('drops fields whose key could hold personal data or a prompt, whatever the case', () => {
    const { log, lines } = capture();
    log.info('profile.updated', {
      email: 'lan@example.com',
      displayName: 'Lan Nguyễn',
      display_name: 'Lan Nguyễn',
      Name: 'Lan Nguyễn',
      username: 'lan',
      password: 'hunter2hunter2',
      Authorization: 'Bearer eyJhbGciOi',
      token: 'eyJhbGciOi',
      accessToken: 'eyJhbGciOi',
      prompt: 'You are a travel planner for Lan Nguyễn',
      messages: 'system: …',
      groupId: 'g-1',
    });

    const line = lines.join('\n');
    expect(JSON.parse(line)).toEqual({
      level: 'info',
      time: '2026-12-22T09:30:00.000Z',
      service: 'api',
      event: 'profile.updated',
      groupId: 'g-1',
    });
    for (const leak of [
      'lan@example.com',
      'Lan Nguyễn',
      'hunter2',
      'eyJhbGciOi',
      'travel planner',
    ]) {
      expect(line).not.toContain(leak);
    }
  });

  it('replaces emails and the key value inside any string, the event and an error', () => {
    const { log, lines } = capture();
    log.error(`model.failed for member1@travelplanner.test with ${KEY}`, {
      detail: `401 from Fireworks: key ${KEY} rejected for admin1@travelplanner.test`,
      error: errorFields(new Error(`fetch failed: Authorization: Bearer ${KEY}`)),
    });

    const line = lines.join('\n');
    expect(line).not.toContain(KEY);
    expect(line).not.toMatch(/@travelplanner\.test/);
    expect(JSON.parse(line)).toMatchObject({
      event: 'model.failed for [redacted] with [redacted]',
      detail: '401 from Fireworks: key [redacted] rejected for [redacted]',
      error: { name: 'Error', message: 'fetch failed: Authorization: Bearer [redacted]' },
    });
  });

  it('scrubs Nest messages too', () => {
    const { log, lines } = capture();
    new NestJsonLogger(log).error(`boom for lan@example.com ${KEY}`, 'ExceptionsHandler');
    expect(lines.join('\n')).not.toMatch(/lan@example\.com|test-key/);
  });
});

describe('errorFields', () => {
  it('keeps only the name and the message, never the stack', () => {
    const error = new TypeError('bad');
    expect(errorFields(error)).toEqual({ name: 'TypeError', message: 'bad' });
    expect(errorFields('plain')).toEqual({ name: 'NonError', message: 'plain' });
  });
});

describe('NestJsonLogger', () => {
  it('maps Nest levels onto the JSON logger with the context', () => {
    const { log, parsed } = capture();
    const nest = new NestJsonLogger(log);
    nest.log('Nest application successfully started', 'NestApplication');
    nest.warn('w', 'Ctx');
    nest.verbose('v', 'Ctx');

    expect(
      parsed().map(({ level, event, context, message }) => ({ level, event, context, message })),
    ).toEqual([
      {
        level: 'info',
        event: 'nest',
        context: 'NestApplication',
        message: 'Nest application successfully started',
      },
      { level: 'warn', event: 'nest', context: 'Ctx', message: 'w' },
      { level: 'debug', event: 'nest', context: 'Ctx', message: 'v' },
    ]);
  });
});

describe('requestIdMiddleware', () => {
  it('sends a fresh X-Request-Id and puts it on every line the request logs', () => {
    const { log, parsed } = capture();
    const headers: Record<string, string> = {};
    const res = { setHeader: (name: string, value: string) => (headers[name] = value) };

    requestIdMiddleware({}, res, () => log.info('in.request'));
    requestIdMiddleware({}, res, () => log.info('in.request'));

    const [first, second] = parsed();
    expect(first?.['requestId']).toMatch(/^[0-9a-f-]{36}$/);
    expect(second?.['requestId']).toBe(headers['X-Request-Id']);
    expect(first?.['requestId']).not.toBe(second?.['requestId']);
  });
});
