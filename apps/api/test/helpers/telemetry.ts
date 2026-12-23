import { InMemoryLogRecordExporter, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { MetricReader } from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { installTelemetry } from '../../src/observability/telemetry';

// Telemetry for tests: the app's own providers (installTelemetry, the run trace id generator
// included) over in-memory exporters, so a test reads every span, metric and log record and
// nothing leaves the process.

/** A metric reader that only collects when asked. */
class TestMetricReader extends MetricReader {
  protected async onShutdown(): Promise<void> {}
  protected async onForceFlush(): Promise<void> {}
}

export interface TestTelemetry {
  spans: InMemorySpanExporter;
  logs: InMemoryLogRecordExporter;
  metrics: TestMetricReader;
  /** Empties the span and log exporters (metrics are cumulative). */
  reset(): void;
  uninstall(): Promise<void>;
}

export function installTestTelemetry(): TestTelemetry {
  const spans = new InMemorySpanExporter();
  const logs = new InMemoryLogRecordExporter();
  const metrics = new TestMetricReader();
  const uninstall = installTelemetry({
    spans: new SimpleSpanProcessor({ exporter: spans }),
    metrics,
    logs: new SimpleLogRecordProcessor({ exporter: logs }),
  });
  return {
    spans,
    logs,
    metrics,
    reset: () => {
      spans.reset();
      logs.reset();
    },
    uninstall,
  };
}
