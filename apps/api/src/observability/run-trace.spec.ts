import { SpanStatusCode } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import { ProblemException } from '../problems/problem.exception';
import { currentLogContext } from './logger';
import { inRunStage, traceIdOfRun } from './run-trace';

const RUN = '3F0C9A1E-7B2D-4C58-A6E1-F0B9D8C7A6E5';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';

let telemetry: TestTelemetry;
beforeEach(() => {
  telemetry = installTestTelemetry();
});
afterEach(async () => {
  await telemetry.uninstall();
});

describe('traceIdOfRun', () => {
  it("is the run UUID's 32 hex digits, lower case", () => {
    expect(traceIdOfRun(RUN)).toBe('3f0c9a1e7b2d4c58a6e1f0b9d8c7a6e5');
  });
});

describe('inRunStage', () => {
  it('runs inside a stage span in the run trace, with runId, groupId and traceId in the log context', async () => {
    const context = await inRunStage({ runId: RUN, groupId: GROUP }, 'build', () =>
      Promise.resolve(currentLogContext()),
    );
    expect(context).toMatchObject({ runId: RUN, groupId: GROUP, traceId: traceIdOfRun(RUN) });
    const [span] = telemetry.spans.getFinishedSpans();
    expect(span?.name).toBe('stage');
    expect(span?.spanContext().traceId).toBe(traceIdOfRun(RUN));
    expect(span?.attributes).toEqual({ stage: 'build', 'run.id': RUN, 'group.id': GROUP });
    expect(span?.status.code).not.toBe(SpanStatusCode.ERROR);
  });

  it("marks the span as an error with the problem's slug, never its detail, and rethrows", async () => {
    const problem = new ProblemException('weather-unavailable', 'The weather service is down.');
    await expect(
      inRunStage({ runId: RUN, groupId: GROUP }, 'build', () => Promise.reject(problem)),
    ).rejects.toBe(problem);
    const [span] = telemetry.spans.getFinishedSpans();
    expect(span?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'weather-unavailable' });
    expect(span?.attributes['error.type']).toBe('weather-unavailable');
    expect(JSON.stringify(span?.attributes)).not.toContain('down');
  });

  it('gives a plan with no run a random trace id and no run fields', async () => {
    const context = await inRunStage({ runId: null, groupId: GROUP }, 'save', () =>
      Promise.resolve(currentLogContext()),
    );
    expect(context).toEqual({ groupId: GROUP });
    const [span] = telemetry.spans.getFinishedSpans();
    expect(span?.spanContext().traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(span?.attributes['run.id']).toBeUndefined();
  });
});
