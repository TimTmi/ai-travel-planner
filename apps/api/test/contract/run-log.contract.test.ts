import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AgentFailure,
  type AgentTrace,
  type AgentUsage,
  type AgentWarning,
} from '../../src/agent/agent-service';
import type { PlanRequest, Violation } from '../../src/domain/types';
import type { Prisma } from '../../src/generated/prisma/client';
import { ModelError } from '../../src/model/model-client';
import { RunLogService, type MemberMapEntry } from '../../src/run-log/run-log.service';
import { createTestApp, type TestAppHarness } from '../helpers/test-app';

// The run log (A8) on the database: RunLogService writes what runLogRows computes, inside the
// caller's transaction, and the log reads back as the agent made it (plan-runs.md §4 step 4, §5
// step 5 and §5's failure paragraph). Every expected value is written out here.

const ALICE = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68'; // starts the run
const BOB = '1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b';
const GROUP = '0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13';
const NO_RUN = '2a4c6e8a-0b1c-4d3e-9f5a-7b8c9d0e1f2a';

// Sorted by userId: Bob's id sorts first, so Bob is m1 (§2).
const MEMBER_MAP: MemberMapEntry[] = [
  { label: 'm1', userId: BOB },
  { label: 'm2', userId: ALICE },
];

const REQUEST: PlanRequest = {
  dates: ['2026-12-12'],
  dayStart: '08:00',
  dayEnd: '21:00',
  start: { placeId: 'p001' },
  groupTotalVnd: 4_000_000,
  members: [
    { label: 'm1', capVnd: 1_500_000, interests: ['history'] },
    { label: 'm2', capVnd: null, interests: ['art', 'culture'] },
  ],
};

const REPAIRS: AgentWarning = {
  limit: 'repair-rounds',
  message: 'The agent used its 2 repair rounds and its answer still breaks rules.',
};

const TIME: AgentWarning = {
  limit: 'time',
  message: 'The agent reached its time limit of 90 seconds.',
};

const MISSING_P128: Violation = {
  rule: 'pin-missing',
  detail: 'pinned p128 is not in the schedule',
};

function usage(over: Partial<AgentUsage>): AgentUsage {
  return {
    toolCalls: 0,
    repairRounds: 0,
    elapsedMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    ...over,
  };
}

function trace(over: Partial<AgentTrace>): AgentTrace {
  return { prompts: [], toolCalls: [], repairRounds: 0, blocked: [], modelCalls: [], ...over };
}

// Stage 1: two tool calls, one refused; one answer refused and repaired.
const STAGE1 = {
  usage: usage({
    toolCalls: 2,
    repairRounds: 1,
    elapsedMs: 4_000,
    inputTokens: 1_000,
    outputTokens: 100,
  }),
  trace: trace({
    prompts: ['p1 system', 'p1 user', 'p1 tool', 'p1 repair'],
    toolCalls: [
      { seq: 1, tool: 'search_places', args: '{ "district" : "1" }', ok: true, durationMs: 12 },
      {
        seq: 2,
        tool: 'get_profile',
        args: '{"userId":"not-a-real-member"}',
        ok: false,
        error: 'invalid arguments: (root): Unrecognized key: "userId"',
        durationMs: 0,
      },
    ],
    repairRounds: 1,
    modelCalls: [],
    blocked: [['candidates: 7 places, expected 8 to 12']],
  }),
};

type Tx = Parameters<RunLogService['record']>[3];

/**
 * The transaction as record uses it, with `pause` awaited before the first prompt is written: after
 * record's reads, before its writes. Lists every method record calls, so one it starts calling
 * fails here loudly.
 */
function beforeWrites(tx: Tx, pause: () => Promise<void>): Tx {
  return {
    $queryRaw: tx.$queryRaw.bind(tx),
    agentRun: tx.agentRun,
    toolCall: tx.toolCall,
    modelPrompt: {
      aggregate: tx.modelPrompt.aggregate.bind(tx.modelPrompt),
      createMany: async (args: Prisma.ModelPromptCreateManyArgs) => {
        await pause();
        return tx.modelPrompt.createMany(args);
      },
    },
  } as unknown as Tx;
}

describe('RunLogService on the database', () => {
  let harness: TestAppHarness;
  let log: RunLogService;

  beforeAll(async () => {
    harness = await createTestApp();
    log = new RunLogService(harness.prisma);
  });

  beforeEach(async () => {
    await harness.resetDatabase();
    await harness.prisma.user.createMany({ data: [{ id: ALICE }, { id: BOB }] });
    await harness.prisma.group.create({
      data: { id: GROUP, totalVnd: 4_000_000n, createdBy: ALICE },
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  const startRun = () =>
    log.start({ groupId: GROUP, createdBy: ALICE, request: REQUEST, memberMap: MEMBER_MAP });

  const record = (
    runId: string,
    stage: 'propose' | 'build',
    outcome: Parameters<RunLogService['record']>[2],
  ) => harness.prisma.$transaction((tx) => log.record(runId, stage, outcome, tx));

  const prompts = (runId: string) =>
    harness.prisma.modelPrompt.findMany({
      where: { runId },
      orderBy: { seq: 'asc' },
      select: { seq: true, content: true },
    });

  const toolCalls = (runId: string) =>
    harness.prisma.toolCall.findMany({
      where: { runId },
      orderBy: { seq: 'asc' },
      select: { seq: true, tool: true, args: true, ok: true, error: true, durationMs: true },
    });

  const runRow = (runId: string) =>
    harness.prisma.agentRun.findUniqueOrThrow({
      where: { id: runId },
      select: {
        stage: true,
        request: true,
        memberMap: true,
        toolCalls: true,
        repairRounds: true,
        durationMs: true,
        inputTokens: true,
        outputTokens: true,
        warning: true,
        violationsBlocked: true,
      },
    });

  it('start: stores the request as the model sees it and the member map apart, each field by field', async () => {
    const request = {
      ...REQUEST,
      groupId: GROUP,
      members: REQUEST.members.map((m, i) => ({
        ...m,
        userId: MEMBER_MAP[i]?.userId,
        email: `member${i}@example.com`,
      })),
    } as PlanRequest;

    const memberMap = MEMBER_MAP.map((m, i) => ({
      ...m,
      email: `member${i}@example.com`,
    })) as MemberMapEntry[];

    const runId = await log.start({ groupId: GROUP, createdBy: ALICE, request, memberMap });

    expect(await runRow(runId)).toEqual({
      stage: 'PROPOSING',
      request: REQUEST,
      memberMap: MEMBER_MAP,
      toolCalls: 0,
      repairRounds: 0,
      durationMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      warning: null,
      violationsBlocked: [],
    });
  });

  it('stage 1, a failed stage 2 and its retry: one log, numbered without a gap or a repeat, both warnings kept', async () => {
    const runId = await startRun();
    const failure = new AgentFailure(
      'build',
      usage({
        toolCalls: 3,
        repairRounds: 2,
        elapsedMs: 6_000,
        inputTokens: 1_600,
        outputTokens: 150,
      }),
      trace({
        prompts: ['p2 system', 'p2 user'],
        toolCalls: [
          {
            seq: 3,
            tool: 'get_menu',
            args: '{"placeId":',
            ok: false,
            error: 'the arguments are not JSON',
            durationMs: 1,
          },
        ],
        repairRounds: 1,
        modelCalls: [],
        blocked: [[MISSING_P128]],
      }),
      true,
      new ModelError('http', 'HTTP 503', { status: 503 }),
    );
    const retry = {
      usage: usage({
        toolCalls: 4,
        repairRounds: 2,
        elapsedMs: 9_000,
        inputTokens: 2_500,
        outputTokens: 260,
      }),
      trace: trace({
        prompts: ['p3 system', 'p3 user', 'p3 tool'],
        toolCalls: [
          { seq: 4, tool: 'compute_cost', args: '{"stops":[]}', ok: true, durationMs: 3 },
        ],
        blocked: [[MISSING_P128]],
      }),
      warning: TIME,
    };

    await record(runId, 'propose', { ...STAGE1, warning: REPAIRS });
    await record(runId, 'build', failure);
    await record(runId, 'build', retry);

    expect(await prompts(runId)).toEqual(
      [
        'p1 system',
        'p1 user',
        'p1 tool',
        'p1 repair',
        'p2 system',
        'p2 user',
        'p3 system',
        'p3 user',
        'p3 tool',
      ].map((content, i) => ({ seq: i + 1, content })),
    );
    expect(await toolCalls(runId)).toEqual([
      {
        seq: 1,
        tool: 'search_places',
        args: '{ "district" : "1" }',
        ok: true,
        error: null,
        durationMs: 12,
      },
      {
        seq: 2,
        tool: 'get_profile',
        args: '{"userId":"not-a-real-member"}',
        ok: false,
        error: 'invalid arguments: (root): Unrecognized key: "userId"',
        durationMs: 0,
      },
      {
        seq: 3,
        tool: 'get_menu',
        args: '{"placeId":',
        ok: false,
        error: 'the arguments are not JSON',
        durationMs: 1,
      },
      { seq: 4, tool: 'compute_cost', args: '{"stops":[]}', ok: true, error: null, durationMs: 3 },
    ]);
    expect(await runRow(runId)).toMatchObject({
      toolCalls: 4,
      repairRounds: 2,
      durationMs: 9_000,
      inputTokens: 2_500,
      outputTokens: 260,
      warning: { propose: REPAIRS, build: TIME },
      violationsBlocked: [
        { stage: 'propose', problems: ['candidates: 7 places, expected 8 to 12'] },
        { stage: 'build', problems: [MISSING_P128] },
        { stage: 'build', problems: [MISSING_P128] },
      ],
    });
  });

  it('gives back the arguments exactly as the model wrote them, as text', async () => {
    const runId = await startRun();
    const raw = ['{"name":"Bến Thành",\n\t"x": 1 }', '  [1, 2,]  ', 'not json at all', '"a"'];

    await record(runId, 'propose', {
      usage: usage({ toolCalls: raw.length }),
      trace: trace({
        toolCalls: raw.map((args, i) => ({
          seq: i + 1,
          tool: 'look',
          args,
          ok: true,
          durationMs: 0,
        })),
      }),
    });

    const stored = await harness.prisma.$queryRaw<{ args: unknown; type: string }[]>`
      SELECT args, pg_typeof(args)::text AS type FROM tool_calls WHERE run_id = ${runId}::uuid ORDER BY seq`;
    expect(stored).toEqual(raw.map((args) => ({ args, type: 'text' })));
  });

  it('stores a stage whose model text holds a NUL, which PostgreSQL refuses, with each NUL as \\u0000', async () => {
    const runId = await startRun();
    const NUL = '\u0000';

    await record(runId, 'propose', {
      usage: usage({ toolCalls: 1, repairRounds: 1 }),
      trace: trace({
        prompts: [JSON.stringify({ role: 'tool', content: `p${NUL}9` })],
        toolCalls: [
          {
            seq: 1,
            tool: `get${NUL}menu`,
            args: `{"placeIds":["p${NUL}9"]}`,
            ok: false,
            error: `unknown tool "get${NUL}menu"`,
            durationMs: 0,
          },
        ],
        repairRounds: 1,
        modelCalls: [],
        blocked: [
          [`candidates.1: no place p${NUL}9`],
          [{ rule: 'closed', stopIndex: 0, detail: `p${NUL}9 is closed at 07:00` }],
        ],
      }),
    });

    expect(await prompts(runId)).toEqual([
      { seq: 1, content: '{"role":"tool","content":"p\\u00009"}' },
    ]);
    expect(await toolCalls(runId)).toEqual([
      {
        seq: 1,
        tool: 'get\\u0000menu',
        args: '{"placeIds":["p\\u00009"]}',
        ok: false,
        error: 'unknown tool "get\\u0000menu"',
        durationMs: 0,
      },
    ]);
    expect((await runRow(runId)).violationsBlocked).toEqual([
      { stage: 'propose', problems: ['candidates.1: no place p\\u00009'] },
      {
        stage: 'propose',
        problems: [{ rule: 'closed', stopIndex: 0, detail: 'p\\u00009 is closed at 07:00' }],
      },
    ]);
  });

  it('refuses a stage whose tool calls reuse a number, and stores none of that stage', async () => {
    const runId = await startRun();
    await record(runId, 'propose', STAGE1);
    // Its usage continues the run's, but its call is numbered 1 again: the (run_id, seq) key refuses it.
    const reused = {
      usage: usage({ ...STAGE1.usage, toolCalls: 3, inputTokens: 1_050 }),
      trace: trace({
        prompts: ['p2 system'],
        toolCalls: [{ seq: 1, tool: 'compute_cost', args: '{}', ok: true, durationMs: 1 }],
        blocked: [[MISSING_P128]],
      }),
    };

    await expect(record(runId, 'build', reused)).rejects.toMatchObject({ code: 'P2002' });

    expect(await prompts(runId)).toHaveLength(4);
    expect(await toolCalls(runId)).toHaveLength(2);
    expect(await runRow(runId)).toMatchObject({
      toolCalls: 2,
      inputTokens: 1_000,
      violationsBlocked: [
        { stage: 'propose', problems: ['candidates: 7 places, expected 8 to 12'] },
      ],
    });
  });

  it('refuses a retry built from stale usage that makes no tool call, and stores none of it', async () => {
    const runId = await startRun();
    await record(runId, 'propose', STAGE1);
    // The failed stage 2 made no tool call: one answer refused and repaired, then HTTP 503.
    const failure = new AgentFailure(
      'build',
      usage({
        ...STAGE1.usage,
        repairRounds: 2,
        elapsedMs: 6_000,
        inputTokens: 1_600,
        outputTokens: 150,
      }),
      trace({ prompts: ['p2 system', 'p2 repair'], repairRounds: 1, blocked: [[MISSING_P128]] }),
      true,
      new ModelError('http', 'HTTP 503', { status: 503 }),
    );
    await record(runId, 'build', failure);
    // The retry starts from stage 1's usage, not the run's, and repairs once: 2 rounds, where the
    // run has had 3, with fewer tokens than the run has used.
    const stale = {
      usage: usage({
        ...STAGE1.usage,
        repairRounds: 2,
        elapsedMs: 5_000,
        inputTokens: 1_500,
        outputTokens: 130,
      }),
      trace: trace({ prompts: ['p3 system', 'p3 repair'], repairRounds: 1, blocked: [['late']] }),
    };

    await expect(record(runId, 'build', stale)).rejects.toThrow(
      'The build stage does not continue the run’s stored usage: ' +
        'repair rounds 2, expected 2 stored + 1 in this stage; ' +
        'elapsedMs 5000 is below the stored 6000; ' +
        'inputTokens 1500 is below the stored 1600; ' +
        'outputTokens 130 is below the stored 150',
    );

    expect((await prompts(runId)).map((p) => p.content)).toEqual([
      'p1 system',
      'p1 user',
      'p1 tool',
      'p1 repair',
      'p2 system',
      'p2 repair',
    ]);
    expect(await runRow(runId)).toMatchObject({
      toolCalls: 2,
      repairRounds: 2,
      durationMs: 6_000,
      inputTokens: 1_600,
      outputTokens: 150,
      violationsBlocked: [
        { stage: 'propose', problems: ['candidates: 7 places, expected 8 to 12'] },
        { stage: 'build', problems: [MISSING_P128] },
      ],
    });
  });

  it('writes nothing when the caller’s transaction fails after it', async () => {
    const runId = await startRun();

    await expect(
      harness.prisma.$transaction(async (tx) => {
        await log.record(runId, 'propose', { ...STAGE1, warning: REPAIRS }, tx);
        throw new Error('the stage change failed');
      }),
    ).rejects.toThrow('the stage change failed');

    expect(await prompts(runId)).toEqual([]);
    expect(await toolCalls(runId)).toEqual([]);
    expect(await runRow(runId)).toMatchObject({
      toolCalls: 0,
      repairRounds: 0,
      warning: null,
      violationsBlocked: [],
    });
  });

  it('refuses to log a run that does not exist', async () => {
    await expect(record(NO_RUN, 'propose', STAGE1)).rejects.toThrow();

    expect(await harness.prisma.modelPrompt.count()).toBe(0);
    expect(await harness.prisma.toolCall.count()).toBe(0);
  });

  it('makes a second record on the same run wait until the first’s transaction ends, so neither loses a number or an entry', async () => {
    const runId = await startRun();
    const stage = (seq: number, problem: string) => ({
      usage: usage({ toolCalls: seq }),
      trace: trace({
        prompts: [`prompt of call ${seq}`],
        toolCalls: [{ seq, tool: 'look', args: '{}', ok: true, durationMs: 0 }],
        blocked: [[problem]],
      }),
    });
    let paused!: () => void;
    const firstPaused = new Promise<void>((resolve) => (paused = resolve));
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));

    // The first record stops after its reads, before its first write: nothing but record's own
    // lock holds the run's row.
    const first = harness.prisma.$transaction((tx) =>
      log.record(
        runId,
        'build',
        stage(1, 'first'),
        beforeWrites(tx, async () => {
          paused();
          await released;
        }),
      ),
    );
    await firstPaused;
    const second = record(runId, 'build', stage(2, 'second'));

    // With the lock held from the read on, the second waits for the first's transaction. Without
    // it (or with a shared lock, or one taken outside the transaction, or after the reads) the
    // second reads the run as it was, its usage does not add up, and it is refused at once.
    let watching = true;
    const lockWait = async () => {
      while (watching) {
        const [row] = await harness.prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row && row.n > 0) return 'the second waits on a lock';
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return 'stopped';
    };
    const settled = second.then(
      () => 'the second settled while the first was paused',
      () => 'the second settled while the first was paused',
    );
    try {
      await expect(Promise.race([settled, lockWait()])).resolves.toBe('the second waits on a lock');
    } finally {
      watching = false;
      release();
    }

    await expect(Promise.all([first, second])).resolves.toBeDefined();
    expect(await prompts(runId)).toEqual([
      { seq: 1, content: 'prompt of call 1' },
      { seq: 2, content: 'prompt of call 2' },
    ]);
    expect((await runRow(runId)).violationsBlocked).toEqual([
      { stage: 'build', problems: ['first'] },
      { stage: 'build', problems: ['second'] },
    ]);
  });
});
