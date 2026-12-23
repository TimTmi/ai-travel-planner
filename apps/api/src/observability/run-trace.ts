import { SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';
import type { AgentUsage } from '../agent/agent-service';
import { ProblemException } from '../problems/problem.exception';
import { withLogContext, type LogFields } from './logger';

// One trace per plan run (PA#5 D15). A run spans three HTTP requests (start, confirm, Save) with a
// person waiting between them, so no span stays open across them: each request opens its own
// `stage` span once the run row exists, and its trace id is the run's UUID without dashes
// (RunTraceIdGenerator reads it from the log context). Every line logged inside carries runId,
// groupId and traceId. Never a user id, a name or an email: not in a field, not in an attribute.

export type RunStageName = 'propose' | 'build' | 'save';

/**
 * The API's tracer, taken on each use: a tracer kept from before the provider is replaced (a test
 * installing telemetry again) would keep sending spans to the old one.
 */
export function tracer(): Tracer {
  return trace.getTracer('api');
}

/** agent_runs.id as a trace id: its 32 hex digits, lower case. */
export function traceIdOfRun(runId: string): string {
  return runId.replace(/-/g, '').toLowerCase();
}

export interface RunRef {
  /** Null for a plan with no run (A2's manual mode): its span gets a random trace id. */
  runId: string | null;
  groupId: string;
}

/**
 * Runs one request's stage of a run inside its `stage` span and log context. A failure marks the
 * span as an error with the problem's slug or the error's class, never its message, and rethrows.
 */
export function inRunStage<T>(
  run: RunRef,
  stage: RunStageName,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const fields: LogFields = run.runId
    ? { runId: run.runId, groupId: run.groupId, traceId: traceIdOfRun(run.runId) }
    : { groupId: run.groupId };
  return withLogContext(fields, () =>
    tracer().startActiveSpan(
      'stage',
      {
        attributes: {
          stage,
          'group.id': run.groupId,
          ...(run.runId && { 'run.id': run.runId }),
        },
      },
      async (span) => {
        try {
          return await fn(span);
        } catch (error) {
          const type = errorType(error);
          span.setAttribute('error.type', type);
          span.setStatus({ code: SpanStatusCode.ERROR, message: type });
          throw error;
        } finally {
          span.end();
        }
      },
    ),
  );
}

/** A problem's slug (`weather-unavailable`), or the error's class name. */
export function errorType(error: unknown): string {
  if (error instanceof ProblemException) return error.slug;
  return error instanceof Error ? error.name : 'NonError';
}

/** A run's usage so far, as log fields. */
export function usageFields(usage: AgentUsage): LogFields {
  return {
    toolCalls: usage.toolCalls,
    repairRounds: usage.repairRounds,
    durationMs: usage.elapsedMs,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  };
}
