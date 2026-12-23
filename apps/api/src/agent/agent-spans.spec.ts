import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FakeClock } from '../../test/helpers/fake-clock';
import { FakeModel, type FakeModelEntry } from '../../test/helpers/fake-model';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { installTestTelemetry, type TestTelemetry } from '../../test/helpers/telemetry';
import type { PlanRequest } from '../domain/types';
import { ModelError, type ModelReply } from '../model/model-client';
import { inRunStage, traceIdOfRun } from '../observability/run-trace';
import { AgentFailure, type AgentSession, type BuildInput } from './agent-service';
import { ModelAgentService } from './model-agent.service';
import { defineTool } from './tool';

// PA#5 A1: the trace of one stage, as a FakeModel run makes it. Every model call, every tool call
// (with its structure), each repair round and each backend validator run is its own span, in the
// run's trace and under the request's `stage` span.

const RUN = '3f0c9a1e-7b2d-4c58-a6e1-f0b9d8c7a6e5';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const SESSION: AgentSession = { userId: 'user-from-auth', groupId: GROUP, runId: RUN };
const SAT = '2026-12-12';
const TOKENS = { inputTokens: 100, outputTokens: 10 };
const REQUEST: PlanRequest = {
  dates: [SAT],
  dayStart: '08:00',
  dayEnd: '21:00',
  start: { placeId: 'p001' },
  groupTotalVnd: 10_000_000,
  members: [
    { label: 'm1', capVnd: null, interests: ['history'] },
    { label: 'm2', capVnd: null, interests: ['food'] },
  ],
};
const PLACES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p128'];

const each = (m1: string, m2: string) => [
  { item: m1, for: ['m1'] },
  { item: m2, for: ['m2'] },
];
const STOPS = {
  p001: {
    place: 'p001',
    date: SAT,
    start: '09:00',
    end: '11:00',
    items: each('p001-m1', 'p001-m3'),
  },
  p128: {
    place: 'p128',
    date: SAT,
    start: '11:15',
    end: '12:00',
    items: each('p128-m1', 'p128-m3'),
  },
  p098: {
    place: 'p098',
    date: SAT,
    start: '18:00',
    end: '19:30',
    items: each('p098-m3', 'p098-m4'),
  },
};
const day = (...places: (keyof typeof STOPS)[]) => ({ stops: places.map((p) => STOPS[p]) });

let callId = 0;
const answer = (value: unknown): ModelReply => ({
  text: JSON.stringify(value),
  toolCalls: [],
  finishReason: 'stop',
  usage: TOKENS,
});
const toolCall = (name: string, args: string): ModelReply => ({
  text: null,
  toolCalls: [{ id: `call-${++callId}`, name, arguments: args }],
  finishReason: 'tool_calls',
  usage: TOKENS,
});

const look = defineTool({
  name: 'look',
  description: 'Looks at a place.',
  args: z.strictObject({ placeId: z.string() }),
  run: (args) => ({ placeId: args.placeId }),
});

const input: BuildInput = {
  request: REQUEST,
  proposal: {
    candidates: PLACES.map((placeId) => ({ placeId, scores: [] })),
    frame: [],
    usage: { toolCalls: 0, repairRounds: 0, elapsedMs: 0, inputTokens: 0, outputTokens: 0 },
  },
  pins: ['p001', 'p128', 'p098'],
  removals: [],
};

function build(script: FakeModelEntry[]) {
  const service = new ModelAgentService({
    model: new FakeModel(script),
    catalog: fixtureCatalog(),
    weather: { hourly: () => Promise.resolve([]), holidays: () => [] },
    tools: [look],
    clock: new FakeClock(),
  });
  return inRunStage({ runId: RUN, groupId: GROUP }, 'build', () => service.build(SESSION, input));
}

/** The spans as a tree of names, children in the order they ended. */
interface Node {
  span: ReadableSpan;
  children: Node[];
}
function tree(spans: readonly ReadableSpan[]): Node[] {
  const nodes = new Map(
    spans.map((span) => [span.spanContext().spanId, { span, children: [] as Node[] }]),
  );
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.span.parentSpanContext && nodes.get(node.span.parentSpanContext.spanId);
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}
const names = (nodes: Node[]) => nodes.map((n) => n.span.name);

let telemetry: TestTelemetry;
beforeEach(() => {
  telemetry = installTestTelemetry();
});
afterEach(async () => {
  await telemetry.uninstall();
});

describe('the spans of a stage', () => {
  it('shows each model call, each tool call with its structure, the repair round and each validator run', async () => {
    const draft = await build([
      toolCall('look', '{"placeId":'), // rejected: not JSON
      toolCall('look', '{"placeId":"p001"}'),
      answer(day('p001', 'p128')), // p098 is pinned: one repair round
      answer(day('p001', 'p128', 'p098')),
    ]);
    expect(draft.violations).toEqual([]);
    expect(draft.trace.repairRounds).toBe(1);

    const spans = telemetry.spans.getFinishedSpans();
    for (const span of spans) expect(span.spanContext().traceId).toBe(traceIdOfRun(RUN));

    const [stage, ...otherRoots] = tree(spans);
    expect(otherRoots).toEqual([]);
    expect(stage?.span.name).toBe('stage');
    expect(names(stage!.children)).toEqual([
      'model_call',
      'tool_call',
      'model_call',
      'tool_call',
      'model_call',
      'validate_plan',
      'repair_round',
    ]);
    const [call1, rejected, , accepted, , refused, round] = stage!.children.map((n) => n.span);

    expect(call1?.attributes).toEqual({
      stage: 'build',
      'model.id': 'fake',
      outcome: 'ok',
      'tokens.input': 100,
      'tokens.output': 10,
      cost_usd: (100 * 0.15 + 10 * 0.5) / 1_000_000,
    });
    expect(rejected?.attributes).toEqual({
      stage: 'build',
      'tool.name': 'look',
      'tool.seq': 1,
      duration_ms: 0,
      ok: false,
      structure_ok: false,
      'error.code': 'not-json',
    });
    expect(rejected?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'not-json' });
    expect(accepted?.attributes).toMatchObject({ 'tool.seq': 2, ok: true, structure_ok: true });
    expect(accepted?.attributes['error.code']).toBeUndefined();
    expect(refused?.attributes).toEqual({
      stage: 'build',
      violations: 1,
      'violations.pin-missing': 1,
    });
    expect(round?.attributes).toEqual({
      stage: 'build',
      round: 1,
      problems: 1,
      rules: ['pin-missing'],
    });

    // The round holds what was made in it: the model's fix, and the check that passed it.
    const roundNode = stage!.children.at(-1)!;
    expect(names(roundNode.children)).toEqual(['model_call', 'validate_plan']);
    expect(roundNode.children[1]?.span.attributes['violations']).toBe(0);
  });

  it("marks a failed model call as an error with the service's kind and status, never its detail", async () => {
    const failure = build([
      () => {
        throw new ModelError('http', 'The model service answered 503', { status: 503 });
      },
    ]);
    await expect(failure).rejects.toBeInstanceOf(AgentFailure);

    const call = telemetry.spans.getFinishedSpans().find((s) => s.name === 'model_call');
    expect(call?.attributes).toEqual({
      stage: 'build',
      'model.id': 'fake',
      outcome: 'error',
      'error.type': 'model.http',
      'http.status': 503,
    });
    expect(call?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'model.http' });
  });
});

describe('the metrics of a stage', () => {
  /** Each data point as `attributes → value`, for a counter. */
  async function counts(name: string) {
    const points = await telemetry.points(name);
    return Object.fromEntries(points.map((p) => [JSON.stringify(p.attributes), p.value]));
  }

  it('counts the tool calls by structure, the repair round, the problems blocked and each model call', async () => {
    await build([
      toolCall('look', '{"placeId":'),
      toolCall('look', '{"placeId":"p001"}'),
      toolCall('get_secrets', '{}'), // a tool that is not there: counted as unknown
      answer(day('p001', 'p128')),
      answer(day('p001', 'p128', 'p098')),
    ]);

    expect(await counts('agent_tool_calls')).toEqual({
      '{"tool":"look","structure_ok":false}': 1,
      '{"tool":"look","structure_ok":true}': 1,
      '{"tool":"unknown","structure_ok":false}': 1,
    });
    expect(await counts('agent_repair_rounds')).toEqual({ '{"stage":"build"}': 1 });
    expect(await counts('validator_violations_blocked')).toEqual({
      '{"stage":"build","rule":"pin-missing"}': 1,
    });
    expect(await counts('model_calls')).toEqual({ '{"outcome":"ok"}': 5 });
    expect(await counts('model_tokens')).toEqual({
      '{"direction":"input"}': 500,
      '{"direction":"output"}': 50,
    });
    const [spend] = await telemetry.points('model_spend');
    expect(spend?.value).toBeCloseTo((5 * (100 * 0.15 + 10 * 0.5)) / 1_000_000, 12);
    expect(await counts('agent_runs_stopped_by_limit')).toEqual({});
  });

  it('counts a stage stopped by a limit, by the limit, and a failed model call as an error', async () => {
    await build([
      answer(day('p001')),
      answer(day('p001', 'p128')),
      answer(day('p001', 'p128')), // still breaks a rule after 2 repair rounds
    ]);
    expect(await counts('agent_runs_stopped_by_limit')).toEqual({ '{"limit":"repair_rounds"}': 1 });

    await expect(
      build([
        () => {
          throw new ModelError('http', 'The model service answered 503', { status: 503 });
        },
      ]),
    ).rejects.toBeInstanceOf(AgentFailure);
    expect((await counts('model_calls'))['{"outcome":"error"}']).toBe(1);
  });
});
