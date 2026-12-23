import { trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it } from 'vitest';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import { createLogger, emitLogRecord, headerSecrets, withLogContext } from './logger';
import { startTelemetry } from './telemetry';

const RUN_TRACE_ID = '3f0c9a1e7b2d4c58a6e1f0b9d8c7a6e5';

let telemetry: TestTelemetry | undefined;
afterEach(async () => {
  await telemetry?.uninstall();
  telemetry = undefined;
});

describe('startTelemetry', () => {
  it.each([undefined, '', '   '])(
    'registers nothing when OTEL_EXPORTER_OTLP_ENDPOINT is %j',
    (endpoint) => {
      expect(startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: endpoint })).toBe(false);
      const span = trace.getTracer('test').startSpan('stage');
      expect(span.isRecording()).toBe(false);
      span.end();
    },
  );
});

describe('installTelemetry', () => {
  it("gives a root span the trace id of its log context, so a run's requests share one trace", () => {
    telemetry = installTestTelemetry();
    const tracer = trace.getTracer('test');
    withLogContext({ traceId: RUN_TRACE_ID }, () => {
      tracer.startActiveSpan('stage', (stage) => {
        tracer.startSpan('tool_call').end();
        stage.end();
      });
    });
    const spans = telemetry.spans.getFinishedSpans();
    expect(spans.map((s) => s.spanContext().traceId)).toEqual([RUN_TRACE_ID, RUN_TRACE_ID]);
  });

  it('gives a random trace id outside a run, or when the context holds no valid one', () => {
    telemetry = installTestTelemetry();
    const tracer = trace.getTracer('test');
    tracer.startSpan('outside').end();
    withLogContext({ traceId: 'not-a-trace-id' }, () => tracer.startSpan('bad').end());
    const spans = telemetry.spans.getFinishedSpans();
    expect(spans).toHaveLength(2);
    for (const span of spans) {
      expect(span.spanContext().traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(span.spanContext().traceId).not.toBe(RUN_TRACE_ID);
    }
  });

  it('sends each log line as a log record: the line as body, its fields as attributes, in the span', () => {
    telemetry = installTestTelemetry();
    const log = createLogger({ service: 'api', write: emitLogRecord });
    withLogContext({ runId: 'r-1', traceId: RUN_TRACE_ID }, () => {
      trace.getTracer('test').startActiveSpan('stage', (span) => {
        log.warn('plan_run.failed', {
          stage: 'build',
          error: { name: 'AgentFailure', message: 'x' },
        });
        span.end();
      });
    });
    const [record] = telemetry.logs.getFinishedLogRecords();
    expect(record?.severityText).toBe('warn');
    expect(JSON.parse(String(record?.body))).toMatchObject({
      event: 'plan_run.failed',
      runId: 'r-1',
    });
    expect(record?.attributes).toMatchObject({
      service: 'api',
      event: 'plan_run.failed',
      runId: 'r-1',
      stage: 'build',
      'error.name': 'AgentFailure',
    });
    expect(record?.spanContext?.traceId).toBe(RUN_TRACE_ID);
  });
});

describe('headerSecrets', () => {
  it("covers Grafana's header: the whole value, the decoded value and the token", () => {
    // Low entropy on purpose: a made-up token that secret scanners do not take for a real one.
    const token = 'test-token-test-token-test';
    const raw = `Authorization=Basic%20${token}`;
    const lines: string[] = [];
    const log = createLogger({
      service: 'api',
      write: (line) => lines.push(line),
      secrets: () => headerSecrets(raw),
    });
    log.info('x', { a: raw, b: `Basic ${token}`, c: token });
    expect(lines[0]).not.toContain(token);
    expect(headerSecrets(undefined)).toEqual([]);
  });
});
