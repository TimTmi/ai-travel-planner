import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../test/helpers/fake-clock';
import { FakeModel, type FakeModelEntry } from '../../../test/helpers/fake-model';
import { FIXTURE_DATA_DIR } from '../../../test/helpers/fixture';
import { ModelError, type ModelClient, type ModelReply } from '../../model/model-client';
import { parseCommandArgs, runAgentCommand, type AgentCommandDeps } from './agent-command';

// The agent command (T2.1) end to end with FakeModel, never the real model: our own requests in the
// kit's format (test/fixtures/requests.jsonl) over the test data, which is in the product owners'
// format with the kit's weather. eval.mjs itself scores the output. eval/fixtures/ cannot be used:
// its data is in the kit's fixture format, which loadCatalog does not read.

const REPO = resolve(__dirname, '../../../../..');
const EVAL = resolve(REPO, 'eval/eval.mjs');
const REQUESTS = resolve(FIXTURE_DATA_DIR, '../requests.jsonl');
const CANDIDATES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p128'];
const THU = '2026-12-31';
const SAT = '2027-01-02';

let callId = 0;
function calls(...made: [name: string, args: unknown][]): ModelReply {
  return {
    text: null,
    toolCalls: made.map(([name, args]) => ({
      id: `call-${++callId}`,
      name,
      arguments: typeof args === 'string' ? args : JSON.stringify(args),
    })),
    finishReason: 'tool_calls',
    usage: { inputTokens: 100, outputTokens: 10 },
  };
}
function answer(value: unknown): ModelReply {
  return {
    text: JSON.stringify(value),
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 200, outputTokens: 20 },
  };
}
const ZERO = { inputTokens: 0, outputTokens: 0 };
function proposal(labels: string[], date: string) {
  return {
    candidates: CANDIDATES.map((placeId) => ({
      placeId,
      scores: labels.map((member) => ({ member, score: 5, reason: 'From the tools.' })),
    })),
    frame: [{ date, timeOfDay: 'morning', placeIds: ['p001', 'p128'] }],
  };
}

/** k01, one member: the museum's full ticket, then one coffee. 95,000 VND. */
const K01_STOPS = [
  { date: THU, place: 'p001', start: '09:00', end: '11:00', items: [{ item: 'p001-m1' }] },
  { date: THU, place: 'p128', start: '11:15', end: '12:00', items: [{ item: 'p128-m1' }] },
];
/**
 * k02, b (m1) and a (m2): each their own ticket; at the café m1 has the same coffee twice and m2
 * once, so the plan needs one entry per member; on Saturday the same drink for both.
 */
const K02_STOPS = [
  {
    date: THU,
    place: 'p001',
    start: '09:00',
    end: '11:00',
    items: [
      { item: 'p001-m1', for: ['m1'] },
      { item: 'p001-m2', for: ['m2'] },
    ],
  },
  {
    date: THU,
    place: 'p128',
    start: '11:15',
    end: '12:00',
    items: [
      { item: 'p128-m1', qty: 2, for: ['m1'] },
      { item: 'p128-m1', for: ['m2'] },
    ],
  },
  { date: SAT, place: 'p128', start: '09:00', end: '10:00', items: [{ item: 'p128-m2' }] },
];

function k01Script(clock?: FakeClock): FakeModelEntry[] {
  return [
    () => {
      clock?.advance(1500);
      return calls(
        ['get_profile', { member: 'm1' }],
        ['search_places', {}],
        ['get_weather', { date: THU }],
      );
    },
    answer(proposal(['m1'], THU)),
    calls(['search_places', {}]),
    // validate_plan finds nothing wrong with the stops: they are stage 2's answer.
    calls(['compute_cost', { stops: K01_STOPS }], ['validate_plan', { stops: K01_STOPS }]),
  ];
}
function k02Script(): FakeModelEntry[] {
  return [
    calls(['search_places', {}]),
    answer(proposal(['m1', 'm2'], THU)),
    calls(['compute_cost', { stops: K02_STOPS }]),
    answer({ stops: K02_STOPS }),
  ];
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-command-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface Run {
  exitCode: number;
  stdout: string[];
  stderr: string[];
  model: FakeModel;
  makeModel: ReturnType<typeof vi.fn<() => ModelClient>>;
  out: string;
}

async function run(
  script: FakeModelEntry[],
  opts: {
    requests?: string;
    clock?: FakeClock;
    data?: string;
    out?: string;
    makeModel?: () => ModelClient;
  } = {},
): Promise<Run> {
  const model = new FakeModel(script);
  const makeModel = vi.fn<() => ModelClient>(opts.makeModel ?? (() => model));
  const stdout: string[] = [];
  const stderr: string[] = [];
  const out = opts.out ?? join(dir, 'out');
  const deps: AgentCommandDeps = {
    model: makeModel,
    clock: opts.clock ?? new FakeClock(),
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
  };
  const exitCode = await runAgentCommand(deps, {
    dataDir: opts.data ?? FIXTURE_DATA_DIR,
    requestsPath: opts.requests ?? REQUESTS,
    outDir: out,
  });
  return { exitCode, stdout, stderr, model, makeModel, out };
}

function requestsFile(...requests: unknown[]): string {
  const path = join(dir, 'requests.jsonl');
  writeFileSync(path, requests.map((r) => JSON.stringify(r)).join('\n'));
  return path;
}

const readLines = (path: string) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const plans = (r: Run) => readLines(join(r.out, 'plans.jsonl'));
const toolLog = (r: Run) => readLines(join(r.out, 'tool-log.jsonl'));
const runs = (r: Run) => readLines(join(r.out, 'runs.jsonl'));

const k01 = {
  id: 'k01',
  asOf: THU,
  dates: [THU],
  hours: { from: '09:00', to: '18:00' },
  startingPoint: 'p001',
  budget: { kind: 'individual', amount: 300_000 },
  interests: { me: ['history'] },
};

describe('the agent command on our fixture requests, scored by eval.mjs', () => {
  it('writes one plan, its tool calls and its run per request, and eval.mjs passes them', async () => {
    const clock = new FakeClock();
    const r = await run([...k01Script(clock), ...k02Script()], { clock });

    expect(r.exitCode).toBe(0);
    expect(r.makeModel).toHaveBeenCalledTimes(1);

    const summary = join(dir, 'summary.json');
    const scored = spawnSync(
      process.execPath,
      [
        EVAL,
        ...['--data', FIXTURE_DATA_DIR, '--requests', REQUESTS],
        ...['--plans', join(r.out, 'plans.jsonl'), '--tools', join(r.out, 'tool-log.jsonl')],
        ...['--json', summary],
      ],
      { encoding: 'utf8' },
    );
    expect(scored.status, scored.stdout + scored.stderr).toBe(0);
    const report = JSON.parse(readFileSync(summary, 'utf8')) as Record<string, unknown>;
    expect(report).toMatchObject({ plansRead: 2, violations: [], toolProblems: [], pass: true });
  });

  it('writes the plan in the request’s ids: me for m1, b and a for m1 and m2, and qty with for', async () => {
    const clock = new FakeClock();
    const r = await run([...k01Script(clock), ...k02Script()], { clock });
    const [one, two] = plans(r);

    expect(one).toEqual({
      requestId: 'k01',
      stops: [
        {
          date: THU,
          place: 'p001',
          start: '09:00',
          end: '11:00',
          items: [{ item: 'p001-m1', qty: 1 }],
        },
        {
          date: THU,
          place: 'p128',
          start: '11:15',
          end: '12:00',
          items: [{ item: 'p128-m1', qty: 1 }],
        },
      ],
      perPersonCost: { me: 95_000 },
      toolCalls: 6,
      seconds: 1.5,
    });
    expect(two).toMatchObject({
      requestId: 'k02',
      stops: [
        {
          place: 'p001',
          items: [
            { item: 'p001-m1', qty: 1, for: ['b'] },
            { item: 'p001-m2', qty: 1, for: ['a'] },
          ],
        },
        {
          place: 'p128',
          items: [
            { item: 'p128-m1', qty: 2, for: ['b'] },
            { item: 'p128-m1', qty: 1, for: ['a'] },
          ],
        },
        { date: SAT, place: 'p128', items: [{ item: 'p128-m2', qty: 1 }] },
      ],
      perPersonCost: { b: 169_000, a: 104_000 },
      toolCalls: 2,
      seconds: 0,
    });
  });

  it('logs each call as the model made it, in our labels, and counts the same calls in the plan', async () => {
    const r = await run([...k01Script(), ...k02Script()]);
    const log = toolLog(r);

    expect(log.slice(0, 3)).toEqual([
      { requestId: 'k01', seq: 1, tool: 'get_profile', args: { member: 'm1' } },
      { requestId: 'k01', seq: 2, tool: 'search_places', args: {} },
      { requestId: 'k01', seq: 3, tool: 'get_weather', args: { date: THU } },
    ]);
    expect(log.map((l) => [l.requestId, l.seq])).toEqual([
      ...[1, 2, 3, 4, 5, 6].map((seq) => ['k01', seq]),
      ['k02', 1],
      ['k02', 2],
    ]);
    for (const plan of plans(r)) {
      expect(plan.toolCalls).toBe(log.filter((l) => l.requestId === plan.requestId).length);
    }
    // The model never saw the request's ids: no message names me, b, a or a request id.
    const sent = r.model.requests
      .flatMap((req) => req.messages)
      .flatMap((m) => [
        m.content ?? '',
        ...(m.role === 'assistant' ? m.toolCalls.map((c) => c.arguments) : []),
      ])
      .join('\n');
    expect(sent).toMatch(/"m1"/);
    expect(sent).not.toMatch(/"(me|b|a)"|k01|k02/);
  });

  /** A model call that answered at once, in round 0, asking for `toolCalls` tool calls. */
  const ok = (stage: string, toolCalls: number, inputTokens = 100, outputTokens = 10) => ({
    stage,
    round: 0,
    ms: 0,
    outcome: 'ok',
    inputTokens,
    outputTokens,
    toolCalls,
  });

  it('writes each run’s tokens, repair rounds and time to runs.jsonl, and the dropped interests to stderr', async () => {
    const clock = new FakeClock();
    const r = await run([...k01Script(clock), ...k02Script()], { clock });

    expect(runs(r)).toEqual([
      {
        requestId: 'k01',
        inputTokens: 3 * 100 + 1 * 200,
        outputTokens: 3 * 10 + 1 * 20,
        repairRounds: 0,
        elapsedMs: 1500,
        warning: null,
        violations: [],
        blocked: [],
        // Each model call, both stages in order: numbers and labels, never a prompt or a reply.
        modelCalls: [
          { ...ok('propose', 3), ms: 1500 },
          ok('propose', 0, 200, 20),
          ok('build', 1),
          ok('build', 2),
        ],
        failure: null,
      },
      {
        requestId: 'k02',
        inputTokens: 2 * 100 + 2 * 200,
        outputTokens: 2 * 10 + 2 * 20,
        repairRounds: 0,
        elapsedMs: 0,
        warning: null,
        violations: [],
        blocked: [],
        modelCalls: [
          ok('propose', 1),
          ok('propose', 0, 200, 20),
          ok('build', 1),
          ok('build', 0, 200, 20),
        ],
        failure: null,
      },
    ]);
    // k01's "coffee" is not one of our tags: dropped, counted, never sent.
    expect(r.stderr.filter((l) => l.includes('k01'))).toEqual([
      expect.stringMatching(/1 interest/),
    ]);
    expect(r.stderr.some((l) => l.includes('k02'))).toBe(false);
    expect(r.stdout.filter((l) => /k01|k02/.test(l))).toHaveLength(2);
  });
});

describe('the agent command: a limit, a failure or a bug still gives the request its line', () => {
  it('writes the best draft when a limit is hit, with the warning and its violations in runs.jsonl', async () => {
    const late = [K01_STOPS[0], { ...K01_STOPS[1], start: '17:30', end: '18:30' }];
    const r = await run(
      [
        calls(['search_places', {}]),
        answer(proposal(['m1'], THU)),
        answer({ stops: late }),
        answer({ stops: late }),
        answer({ stops: late }),
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(0);
    expect(plans(r)[0]).toMatchObject({
      requestId: 'k01',
      stops: [{ place: 'p001' }, { place: 'p128', start: '17:30', end: '18:30' }],
      perPersonCost: { me: 95_000 },
      toolCalls: 1,
    });
    const late18: unknown = expect.objectContaining({ rule: 'outside-request', stopIndex: 1 });
    expect(runs(r)[0]).toMatchObject({
      repairRounds: 2,
      warning: 'repair-rounds',
      violations: [late18],
      // Every answer the checks refused, the last one included, so a run shows what cost it repairs.
      blocked: [
        { stage: 'build', problems: [late18] },
        { stage: 'build', problems: [late18] },
        { stage: 'build', problems: [late18] },
      ],
      failure: null,
    });
  });

  it('writes each answer the checks refused to runs.jsonl, stage 1’s before stage 2’s', async () => {
    const r = await run(
      [
        { text: 'Here are my places.', toolCalls: [], finishReason: 'stop', usage: ZERO },
        answer(proposal(['m1'], THU)),
        answer({ stops: [{ ...K01_STOPS[0], end: '08:30' }, K01_STOPS[1]] }),
        answer({ stops: K01_STOPS }),
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(0);
    expect(runs(r)[0]).toMatchObject({
      repairRounds: 2,
      warning: null,
      violations: [],
      blocked: [
        { stage: 'propose', problems: ['the answer is not JSON, nor has a ```json block'] },
        {
          stage: 'build',
          problems: [{ rule: 'schema', detail: 'stops.0.end: end must be after start' }],
        },
      ],
    });
  });

  it('keeps stage 1’s refused answers when stage 2 fails', async () => {
    const r = await run(
      [
        answer({
          ...proposal(['m1'], THU),
          candidates: proposal(['m1'], THU).candidates.slice(0, 7),
        }),
        answer(proposal(['m1'], THU)),
        () => {
          throw new ModelError('network', 'No answer from the model service');
        },
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(1);
    expect(runs(r)[0]).toMatchObject({
      blocked: [
        {
          stage: 'propose',
          problems: [
            'candidates: 7 places, expected 8 to 12',
            'frame.0: p128 is not one of the candidates kept',
          ],
        },
      ],
      // Stage 1's two calls, the second in repair round 1, then the call that failed.
      modelCalls: [
        {
          stage: 'propose',
          round: 0,
          ms: 0,
          outcome: 'ok',
          inputTokens: 200,
          outputTokens: 20,
          toolCalls: 0,
        },
        {
          stage: 'propose',
          round: 1,
          ms: 0,
          outcome: 'ok',
          inputTokens: 200,
          outputTokens: 20,
          toolCalls: 0,
        },
        { stage: 'build', round: 1, ms: 0, outcome: 'error' },
      ],
      failure: { stage: 'build', kind: 'network' },
    });
  });

  it('writes an empty plan when stage 1 fails, with the calls it made, and exits 1', async () => {
    const r = await run(
      [
        calls(['search_places', {}]),
        () => {
          throw new ModelError('http', 'The model service answered 503', { status: 503 });
        },
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(1);
    expect(plans(r)).toEqual([
      { requestId: 'k01', stops: [], perPersonCost: { me: 0 }, toolCalls: 1, seconds: 0 },
    ]);
    expect(toolLog(r)).toEqual([{ requestId: 'k01', seq: 1, tool: 'search_places', args: {} }]);
    expect(runs(r)[0]).toMatchObject({
      warning: null,
      violations: [],
      failure: { stage: 'propose', kind: 'http', status: 503 },
    });
  });

  it('logs stage 1’s calls, then the failed stage 2’s, when stage 2 fails', async () => {
    const r = await run(
      [
        calls(['get_profile', { member: 'm1' }]),
        answer(proposal(['m1'], THU)),
        calls(['search_places', {}]),
        () => {
          throw new ModelError('network', 'No answer from the model service');
        },
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(1);
    expect(toolLog(r).map((l) => [l.seq, l.tool])).toEqual([
      [1, 'get_profile'],
      [2, 'search_places'],
    ]);
    expect(plans(r)[0]).toMatchObject({ stops: [], perPersonCost: { me: 0 }, toolCalls: 2 });
    expect(runs(r)[0]).toMatchObject({ failure: { stage: 'build', kind: 'network' } });
  });

  it('logs rejected calls and arguments that are not JSON as the model sent them', async () => {
    const r = await run(
      [
        calls(
          ['get_menu', '{"place": "p001"'],
          ['book_taxi', { to: 'p001' }],
          ['get_profile', { member: 'me' }],
        ),
        answer(proposal(['m1'], THU)),
        answer({ stops: K01_STOPS }),
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(0);
    expect(toolLog(r)).toEqual([
      { requestId: 'k01', seq: 1, tool: 'get_menu', args: '{"place": "p001"' },
      { requestId: 'k01', seq: 2, tool: 'book_taxi', args: { to: 'p001' } },
      { requestId: 'k01', seq: 3, tool: 'get_profile', args: { member: 'me' } },
    ]);
    expect(plans(r)[0]).toMatchObject({ toolCalls: 3, perPersonCost: { me: 95_000 } });
  });

  it('writes an empty plan for a request that hits a bug, runs the next one, and exits 3', async () => {
    const r = await run([
      () => {
        throw new Error('boom');
      },
      ...k02Script(),
    ]);

    expect(r.exitCode).toBe(3);
    expect(plans(r).map((p) => [p.requestId, (p.stops as unknown[]).length])).toEqual([
      ['k01', 0],
      ['k02', 3],
    ]);
    expect(plans(r)[0]).toMatchObject({ perPersonCost: { me: 0 }, toolCalls: 0 });
    expect(runs(r)[0]).toMatchObject({ failure: { kind: 'bug' } });
    expect(r.stderr.some((l) => l.includes('k01') && l.includes('boom'))).toBe(true);
  });

  it('keeps stage 1’s calls, time and tokens for a bug in stage 2, and counts the calls it logs', async () => {
    const r = await run(
      [
        calls(['get_profile', { member: 'm1' }]),
        answer(proposal(['m1'], THU)),
        calls(['search_places', {}]),
        () => {
          throw new Error('boom');
        },
      ],
      { requests: requestsFile(k01) },
    );

    expect(r.exitCode).toBe(3);
    // Stage 2's own calls are lost with its run (AI-LOG, T2.1 review): the log and the count agree.
    expect(toolLog(r).map((l) => [l.seq, l.tool])).toEqual([[1, 'get_profile']]);
    expect(plans(r)[0]).toMatchObject({ stops: [], perPersonCost: { me: 0 }, toolCalls: 1 });
    expect(runs(r)[0]).toMatchObject({
      inputTokens: 300,
      outputTokens: 30,
      failure: { stage: 'build', kind: 'bug' },
    });
  });

  it('exits 3 over 1 when one request hits a bug and another fails', async () => {
    const r = await run([
      () => {
        throw new Error('boom');
      },
      () => {
        throw new ModelError('http', 'The model service answered 429', { status: 429 });
      },
    ]);
    expect(r.exitCode).toBe(3);
    expect(plans(r)).toHaveLength(2);
  });
});

describe('the agent command reads the weather through each request’s forecast window', () => {
  it('shows every reader of the run no rain past the window: get_weather, validate_plan and the stage-2 check', async () => {
    // The test weather has 80% rain at 14:00–17:00 on 2027-01-01. With asOf 2026-12-20 that date
    // is outside the window (asOf + 12), where the eval's rain rule does not apply.
    const FRI = '2027-01-01';
    const outdoor = [
      { date: FRI, place: 'p016', start: '14:00', end: '15:00', items: [{ item: 'p016-m1' }] },
    ];
    // A second stop past the day's end, so validate_plan has a problem to name and the stage goes
    // on: its result is sent to the model, and must name no rain at the first.
    const late = {
      date: FRI,
      place: 'p016',
      start: '18:30',
      end: '19:00',
      items: [{ item: 'p016-m1' }],
    };
    const requests = requestsFile({
      ...k01,
      asOf: '2026-12-20',
      dates: [FRI],
      hours: { from: '13:00', to: '18:00' },
    });
    const r = await run(
      [
        calls(['get_weather', { date: FRI }]),
        answer(proposal(['m1'], FRI)),
        calls(['validate_plan', { stops: [...outdoor, late] }]),
        answer({ stops: outdoor }),
      ],
      { requests },
    );

    /** What the tool sent the model for the call before model call `n` (from 0). */
    const told = (n: number): unknown => {
      const last = r.model.requests[n]?.messages.at(-1);
      return JSON.parse(last?.role === 'tool' ? last.content : 'null');
    };
    expect(told(1)).toMatchObject({
      date: FRI,
      rainChancePct: Array.from({ length: 24 }, () => null),
    });
    const checked = told(3) as { ok: boolean; violations: { rule: string; stopIndex?: number }[] };
    expect(checked.ok).toBe(false);
    expect(checked.violations.map((v) => [v.rule, v.stopIndex])).toEqual([['outside-request', 1]]);
    expect(r.exitCode).toBe(0);
    expect(runs(r)[0]).toMatchObject({ warning: null, violations: [], failure: null });
  });
});

describe('the agent command refuses bad input before any model call', () => {
  it('stops on an hour missing inside the forecast window, naming the file, request, date and hours', async () => {
    const requests = requestsFile(k01, {
      ...k01,
      id: 'k03',
      asOf: '2027-01-01',
      dates: ['2027-01-03'],
      hours: { from: '09:00', to: '10:30' },
    });
    const r = await run([], { requests });

    expect(r.exitCode).toBe(2);
    expect(r.makeModel).not.toHaveBeenCalled();
    expect(r.stderr).toContainEqual(
      expect.stringMatching(
        new RegExp(
          `^${requests} line 2 \\(k03\\): .*weather\\.json has no rain for 2027-01-03 at hours 9, 10,`,
        ),
      ),
    );
    expect(existsSync(r.out) ? readdirSync(r.out) : []).toEqual([]);
  });

  it('runs when the missing hour is outside the window: the rain rule does not read it', async () => {
    const requests = requestsFile({ ...k01, asOf: '2026-12-20', dates: ['2027-01-03'] });
    const r = await run(
      [
        () => {
          throw new ModelError('http', 'The model service answered 500', { status: 500 });
        },
      ],
      { requests },
    );

    expect(r.makeModel).toHaveBeenCalledTimes(1);
    expect(r.model.requests).toHaveLength(1);
    expect(r.exitCode).toBe(1);
    expect(plans(r)).toHaveLength(1);
  });

  it('lists every problem of a bad requests file, writes nothing and never makes the model', async () => {
    const requests = requestsFile(
      k01,
      { ...k01, id: 'k01' },
      { ...k01, id: 'k04', startingPoint: 'start-a' },
    );
    const r = await run([], { requests });

    expect(r.exitCode).toBe(2);
    expect(r.makeModel).not.toHaveBeenCalled();
    expect(r.stderr).toEqual(
      expect.arrayContaining([
        expect.stringMatching(new RegExp(`^${requests} line 2 \\(k01\\)`)),
        expect.stringMatching(new RegExp(`^${requests} line 3 \\(k04\\)`)),
      ]),
    );
    expect(existsSync(r.out) ? readdirSync(r.out) : []).toEqual([]);
  });

  it('refuses an output folder that already holds a run, so a committed run is never overwritten', async () => {
    const first = await run([...k01Script(), ...k02Script()]);
    expect(first.exitCode).toBe(0);
    const before = readFileSync(join(first.out, 'plans.jsonl'), 'utf8');

    const again = await run([]);
    expect(again.exitCode).toBe(2);
    expect(again.makeModel).not.toHaveBeenCalled();
    expect(again.stderr).toContainEqual(expect.stringMatching(/plans\.jsonl/));
    expect(readFileSync(join(first.out, 'plans.jsonl'), 'utf8')).toBe(before);
  });

  it('refuses an output folder that is a file, or lies under one, and never calls the model', async () => {
    const file = join(dir, 'a-file');
    writeFileSync(file, 'ours');
    for (const out of [file, join(file, 'out')]) {
      const r = await run([], { requests: requestsFile(k01), out });
      expect(r.exitCode).toBe(2);
      expect(r.model.requests).toHaveLength(0);
      expect(r.stderr.join('\n')).toContain(out);
    }
    expect(readFileSync(file, 'utf8')).toBe('ours');
  });

  it('exits 2 and writes nothing when the model client cannot start (no key)', async () => {
    const r = await run([], {
      requests: requestsFile(k01),
      makeModel: () => {
        throw new Error('FIREWORKS_API_KEY is not set');
      },
    });
    expect(r.exitCode).toBe(2);
    expect(r.stderr.join('\n')).toMatch(/FIREWORKS_API_KEY/);
    expect(existsSync(r.out)).toBe(false);
  });

  it('refuses a data folder or a requests file that is not there', async () => {
    const noData = await run([], { data: join(dir, 'no-data') });
    expect(noData.exitCode).toBe(2);
    expect(noData.stderr.join('\n')).toMatch(/no-data/);

    const noFile = await run([], { requests: join(dir, 'none.jsonl') });
    expect(noFile.exitCode).toBe(2);
    expect(noFile.stderr.join('\n')).toMatch(/none\.jsonl/);
    expect(noFile.makeModel).not.toHaveBeenCalled();
  });
});

describe('parseCommandArgs', () => {
  it('takes the three options, all required', () => {
    expect(
      parseCommandArgs(['--data', 'data', '--requests', 'r.jsonl', '--out', 'runs/x']),
    ).toEqual({
      ok: true,
      options: { dataDir: 'data', requestsPath: 'r.jsonl', outDir: 'runs/x' },
    });
    const missing = parseCommandArgs(['--data', 'data', '--requests', 'r.jsonl']);
    expect(missing.ok).toBe(false);
    expect(missing.ok ? '' : missing.error).toMatch(/--out/);
  });

  it('refuses an option it does not know and an argument without an option', () => {
    const base = ['--data', 'data', '--requests', 'r.jsonl', '--out', 'runs/x'];
    expect(parseCommandArgs([...base, '--fast'])).toMatchObject({ ok: false });
    expect(parseCommandArgs([...base, 'extra'])).toMatchObject({ ok: false });
  });
});
