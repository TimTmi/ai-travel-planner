import { SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';
import type { AgentUsage } from '../agent/agent-service';
import type { Violation } from '../domain/types';
import { ProblemException } from '../problems/problem.exception';
import { withLogContext, type LogFields } from './logger';

// One trace per plan run (PA#5 D15). A run spans three HTTP requests (start, confirm, Save) with a
// person waiting between them, so no span stays open across them: each request opens its own
// `stage` span once the run row exists, and its trace id is the run's UUID without dashes
// (RunTraceIdGenerator reads it from the log context). Every line logged inside carries runId,
// groupId and traceId. Never a user id, a name or an email: not in a field, not in an attribute.

/** `report`: a stop of the run's plan reported (reports.md §1), a request of its own. */
export type RunStageName = 'propose' | 'build' | 'save' | 'report';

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

/** The rules of a check's problems, each once: stage 1's issues (strings) are rule `proposal`. */
export function problemRules(problems: readonly (string | Violation)[]): string[] {
  return [...new Set(problems.map(problemRule))];
}

/** A problem's rule: a violation's own, or `proposal` for an issue of stage 1. */
export function problemRule(problem: string | Violation): string {
  return typeof problem === 'string' ? 'proposal' : problem.rule;
}

/**
 * The backend validator's run on a schedule (at build, on each answer and the final draft; at
 * Save) inside a `validate_plan` span: how many violations, and how many of each rule.
 */
export function validatePlanSpan<T extends { problems: readonly Violation[] }>(
  stage: RunStageName,
  validate: () => T,
): T {
  return tracer().startActiveSpan('validate_plan', { attributes: { stage } }, (span) => {
    try {
      const result = validate();
      const byRule: Record<string, number> = {};
      for (const v of result.problems)
        byRule[`violations.${v.rule}`] = (byRule[`violations.${v.rule}`] ?? 0) + 1;
      span.setAttributes({ violations: result.problems.length, ...byRule });
      return result;
    } finally {
      span.end();
    }
  });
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
