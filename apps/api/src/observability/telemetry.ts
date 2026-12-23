import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { context, diag, DiagLogLevel, logs, metrics, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchLogRecordProcessor,
  LoggerProvider,
  type LogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
  type IMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  BatchSpanProcessor,
  RandomIdGenerator,
  TracerProvider,
  type IdGenerator,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace';
import { currentLogContext, logger } from './logger';
import { metrics as appMetrics } from './metrics';

// Traces, metrics and logs to Grafana Cloud over OTLP/HTTP (PA#5 D14). Off unless
// OTEL_EXPORTER_OTLP_ENDPOINT is set: then nothing is registered, every span, metric and log record
// goes to the API's no-op, and no test or local run without it makes a network call. The OTLP
// exporters read the endpoint and OTEL_EXPORTER_OTLP_HEADERS themselves. Spans are made by hand;
// there is no auto-instrumentation (Render's 512 MB instance).

const HEX_TRACE_ID = /^[0-9a-f]{32}$/;

/**
 * A root span takes the trace id of the log context it starts in (D15: a run's trace id is its
 * agent_runs.id), so each of a run's requests opens a span in the same trace. Elsewhere, random.
 */
export class RunTraceIdGenerator implements IdGenerator {
  private readonly random = new RandomIdGenerator();

  generateTraceId(): string {
    const traceId = currentLogContext()?.traceId;
    return traceId !== undefined && HEX_TRACE_ID.test(traceId)
      ? traceId
      : this.random.generateTraceId();
  }

  generateSpanId(): string {
    return this.random.generateSpanId();
  }
}

export interface TelemetryParts {
  spans: SpanProcessor;
  metrics: IMetricReader;
  logs: LogRecordProcessor;
  /** Deployed commit, as GET /version reports it. */
  version?: string;
}

/** Registers the three providers globally. Tests pass in-memory parts; startTelemetry, OTLP ones. */
export function installTelemetry(parts: TelemetryParts): () => Promise<void> {
  const resource = resourceFromAttributes({
    'service.name': 'api',
    'service.version': parts.version || 'dev',
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  const tracerProvider = new TracerProvider({
    resource,
    idGenerator: new RunTraceIdGenerator(),
    spanProcessors: [parts.spans],
  });
  const meterProvider = new MeterProvider({ resource, readers: [parts.metrics] });
  const loggerProvider = new LoggerProvider({ resource, processors: [parts.logs] });
  trace.setGlobalTracerProvider(tracerProvider);
  metrics.setGlobalMeterProvider(meterProvider);
  logs.setGlobalLoggerProvider(loggerProvider);

  return async () => {
    await Promise.allSettled([
      tracerProvider.shutdown(),
      meterProvider.shutdown(),
      loggerProvider.shutdown(),
    ]);
    trace.disable();
    metrics.disable();
    logs.disable();
    context.disable();
  };
}

let stop: (() => Promise<void>) | undefined;

/** Starts export to the OTLP endpoint; does nothing when OTEL_EXPORTER_OTLP_ENDPOINT is empty. */
export function startTelemetry(env: NodeJS.ProcessEnv = process.env): boolean {
  if (stop || !env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()) return false;
  // Export failures reach our own log, scrubbed like every line (the headers are a secret).
  diag.setLogger(
    {
      error: (message) => logger.warn('otel.diag', { message }),
      warn: (message) => logger.warn('otel.diag', { message }),
      info: () => {},
      debug: () => {},
      verbose: () => {},
    },
    DiagLogLevel.WARN,
  );
  stop = installTelemetry({
    spans: new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }),
    metrics: new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() }),
    logs: new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() }),
    version: env.RENDER_GIT_COMMIT,
  });
  appMetrics.startAtZero();
  logger.info('telemetry.started');
  return true;
}

/** Flushes what is buffered and stops export. */
export async function shutdownTelemetry(): Promise<void> {
  const current = stop;
  stop = undefined;
  await current?.();
}

/** Nest awaits this on SIGTERM (enableShutdownHooks), so the last spans and lines are sent. */
@Injectable()
export class TelemetryShutdown implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await shutdownTelemetry();
  }
}
