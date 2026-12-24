import { describe, expect, it } from 'vitest';
import {
  AgentFailure,
  type AgentTrace,
  type AgentUsage,
  type AgentWarning,
} from '../agent/agent-service';
import { ModelError } from '../model/model-client';
import { runLogRows, type StoredRun } from './run-log-rows';

// What the run log stores for one stage (A8), as pure data: RunLogService writes exactly these
// rows. Every value is written out here, so a mapping that drops, reorders or rewrites a record fails.

const RUN = 'a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ZERO: AgentUsage = {
  toolCalls: 0,
  repairRounds: 0,
  elapsedMs: 0,
  inputTokens: 0,
  outputTokens: 0,
};
const NOTHING_YET: StoredRun = {
  usage: ZERO,
  lastPromptSeq: 0,
  warning: null,
  violationsBlocked: [],
};

const STAGE1_USAGE: AgentUsage = {
  toolCalls: 3,
  repairRounds: 1,
  elapsedMs: 4_200,
  inputTokens: 1_500,
  outputTokens: 120,
};

const STAGE1_TRACE: AgentTrace = {
  prompts: [
    '{"role":"system","content":"Propose places."}',
    '{"role":"user","content":"The request: …"}',
    '{"role":"tool","toolCallId":"call-1","content":"[]"}',
  ],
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
  blocked: [['candidates: 7 places, expected 8 to 12']],
};

const TIME: AgentWarning = { limit: 'time', message: 'The agent reached its time limit.' };
const REPAIRS: AgentWarning = { limit: 'repair-rounds', message: 'The agent used its repairs.' };

describe('runLogRows: one stage of a run, as rows', () => {
  it('keeps every prompt and every tool call exactly as the trace has them, rejected ones included', () => {
    const rows = runLogRows(
      RUN,
      'propose',
      { usage: STAGE1_USAGE, trace: STAGE1_TRACE },
      NOTHING_YET,
    );

    expect(rows.prompts).toEqual([
      { runId: RUN, seq: 1, content: '{"role":"system","content":"Propose places."}' },
      { runId: RUN, seq: 2, content: '{"role":"user","content":"The request: …"}' },
      { runId: RUN, seq: 3, content: '{"role":"tool","toolCallId":"call-1","content":"[]"}' },
    ]);
    expect(rows.toolCalls).toEqual([
      {
        runId: RUN,
        seq: 1,
        tool: 'search_places',
        args: '{ "district" : "1" }',
        ok: true,
        error: null,
        durationMs: 12,
      },
      {
        runId: RUN,
        seq: 2,
        tool: 'get_profile',
        args: '{"userId":"not-a-real-member"}',
        ok: false,
        error: 'invalid arguments: (root): Unrecognized key: "userId"',
        durationMs: 0,
      },
      {
        runId: RUN,
        seq: 3,
        tool: 'get_menu',
        args: '{"placeId":',
        ok: false,
        error: 'the arguments are not JSON',
        durationMs: 1,
      },
    ]);
  });

  it('sets the run’s counters to the usage, which already covers the whole run', () => {
    const rows = runLogRows(
      RUN,
      'propose',
      { usage: STAGE1_USAGE, trace: STAGE1_TRACE },
      NOTHING_YET,
    );

    expect(rows.run).toMatchObject({
      toolCalls: 3,
      repairRounds: 1,
      durationMs: 4_200,
      inputTokens: 1_500,
      outputTokens: 120,
    });
  });

  it('tags each blocked answer with its stage, after those already stored', () => {
    const before: StoredRun = {
      usage: { ...ZERO, toolCalls: 3 },
      lastPromptSeq: 3,
      warning: null,
      violationsBlocked: [
        { stage: 'propose', problems: ['candidates: 7 places, expected 8 to 12'] },
      ],
    };
    const trace: AgentTrace = {
      prompts: [],
      toolCalls: [],
      repairRounds: 1,
      modelCalls: [],
      blocked: [
        [
          { rule: 'pin-missing', detail: 'pinned p128 is not in the schedule' },
          { rule: 'closed', stopIndex: 0, detail: 'p001 is closed at 07:00' },
        ],
        [{ rule: 'over-member-cap', member: 'm2', detail: 'm2 spends 900000 over 800000' }],
      ],
    };

    const rows = runLogRows(RUN, 'build', { usage: STAGE1_USAGE, trace }, before);

    expect(rows.run.violationsBlocked).toEqual([
      { stage: 'propose', problems: ['candidates: 7 places, expected 8 to 12'] },
      {
        stage: 'build',
        problems: [
          { rule: 'pin-missing', detail: 'pinned p128 is not in the schedule' },
          { rule: 'closed', stopIndex: 0, detail: 'p001 is closed at 07:00' },
        ],
      },
      {
        stage: 'build',
        problems: [
          { rule: 'over-member-cap', member: 'm2', detail: 'm2 spends 900000 over 800000' },
        ],
      },
    ]);
  });

  it('numbers prompts after the run’s last one, so a later stage never reuses a number', () => {
    const before: StoredRun = { ...NOTHING_YET, usage: STAGE1_USAGE, lastPromptSeq: 7 };
    const trace: AgentTrace = {
      prompts: ['{"role":"system","content":"Build."}', '{"role":"user","content":"Go."}'],
      toolCalls: [{ seq: 4, tool: 'compute_cost', args: '{}', ok: true, durationMs: 2 }],
      repairRounds: 0,
      modelCalls: [],
      blocked: [],
    };
    const usage = { ...STAGE1_USAGE, toolCalls: 4 };

    const rows = runLogRows(RUN, 'build', { usage, trace }, before);

    expect(rows.prompts.map((p) => p.seq)).toEqual([8, 9]);
    expect(rows.toolCalls.map((c) => c.seq)).toEqual([4]);
  });

  describe('the warning: one per stage, and a later stage never clears an earlier one', () => {
    it('stores a stage’s warning under its stage', () => {
      const rows = runLogRows(
        RUN,
        'propose',
        { usage: STAGE1_USAGE, trace: STAGE1_TRACE, warning: TIME },
        NOTHING_YET,
      );

      expect(rows.run.warning).toEqual({ propose: TIME });
    });

    it('keeps stage 1’s warning beside stage 2’s', () => {
      const before: StoredRun = { ...NOTHING_YET, warning: { propose: REPAIRS } };

      const rows = runLogRows(
        RUN,
        'build',
        { usage: STAGE1_USAGE, trace: STAGE1_TRACE, warning: TIME },
        before,
      );

      expect(rows.run.warning).toEqual({ propose: REPAIRS, build: TIME });
    });

    it('keeps what is stored when the stage has no warning', () => {
      const before: StoredRun = { ...NOTHING_YET, warning: { propose: REPAIRS } };

      const rows = runLogRows(RUN, 'build', { usage: STAGE1_USAGE, trace: STAGE1_TRACE }, before);

      expect(rows.run.warning).toEqual({ propose: REPAIRS });
    });

    it('stays empty when no stage had one', () => {
      const rows = runLogRows(
        RUN,
        'propose',
        { usage: STAGE1_USAGE, trace: STAGE1_TRACE },
        NOTHING_YET,
      );

      expect(rows.run.warning).toBeNull();
    });
  });

  it('logs a failed stage from its AgentFailure: its trace and the run’s usage, no warning', () => {
    const before: StoredRun = {
      usage: STAGE1_USAGE,
      lastPromptSeq: 3,
      warning: { propose: TIME },
      violationsBlocked: [],
    };
    const usage: AgentUsage = { ...STAGE1_USAGE, toolCalls: 4, elapsedMs: 6_000 };
    const trace: AgentTrace = {
      prompts: ['{"role":"system","content":"Build."}'],
      toolCalls: [{ seq: 4, tool: 'get_weather', args: '{}', ok: true, durationMs: 5 }],
      repairRounds: 0,
      modelCalls: [],
      blocked: [[{ rule: 'rain', stopIndex: 1, detail: 'outdoor p053 at 14:00, 80% rain' }]],
    };
    const failure = new AgentFailure(
      'build',
      usage,
      trace,
      true,
      new ModelError('http', 'HTTP 503', { status: 503 }),
    );

    const rows = runLogRows(RUN, 'build', failure, before);

    expect(rows.prompts).toEqual([
      { runId: RUN, seq: 4, content: '{"role":"system","content":"Build."}' },
    ]);
    expect(rows.toolCalls).toEqual([
      { runId: RUN, seq: 4, tool: 'get_weather', args: '{}', ok: true, error: null, durationMs: 5 },
    ]);
    expect(rows.run).toEqual({
      toolCalls: 4,
      repairRounds: 1,
      durationMs: 6_000,
      inputTokens: 1_500,
      outputTokens: 120,
      warning: { propose: TIME },
      violationsBlocked: [
        {
          stage: 'build',
          problems: [{ rule: 'rain', stopIndex: 1, detail: 'outdoor p053 at 14:00, 80% rain' }],
        },
      ],
    });
  });

  describe('a stage must continue the usage the run has stored, or nothing of it is logged', () => {
    // After stage 1 (2 calls, 1 repair round) and a failed stage 2 (1 repair round, no call).
    const stored: StoredRun = {
      ...NOTHING_YET,
      usage: {
        toolCalls: 2,
        repairRounds: 2,
        elapsedMs: 6_000,
        inputTokens: 1_600,
        outputTokens: 150,
      },
      lastPromptSeq: 6,
    };
    const retry = (usage: Partial<AgentUsage>, trace: Partial<AgentTrace> = {}) => ({
      usage: { ...stored.usage, ...usage },
      trace: { prompts: [], toolCalls: [], repairRounds: 0, blocked: [], modelCalls: [], ...trace },
    });

    it('refuses a retry built from stale usage that makes no tool call: its repair rounds do not add up', () => {
      // Built from stage 1's usage (1 repair round), the retry repairs once more: 2, where the run
      // has had 3. Its tokens are below the run's too.
      const stale = retry(
        { repairRounds: 2, elapsedMs: 5_000, inputTokens: 1_500, outputTokens: 130 },
        { repairRounds: 1 },
      );

      expect(() => runLogRows(RUN, 'build', stale, stored)).toThrow(
        'The build stage does not continue the run’s stored usage: ' +
          'repair rounds 2, expected 2 stored + 1 in this stage; ' +
          'elapsedMs 5000 is below the stored 6000; ' +
          'inputTokens 1500 is below the stored 1600; ' +
          'outputTokens 130 is below the stored 150',
      );
    });

    it('refuses tool calls that do not add up, even with no call in the stage', () => {
      const stale = retry({ toolCalls: 1 });

      expect(() => runLogRows(RUN, 'build', stale, stored)).toThrow(
        'The build stage does not continue the run’s stored usage: ' +
          'tool calls 1, expected 2 stored + 0 in this stage',
      );
    });

    it('refuses a count one too many as well as one too few', () => {
      const call = { seq: 3, tool: 'look', args: '{}', ok: true, durationMs: 0 };

      expect(() =>
        runLogRows(RUN, 'build', retry({ toolCalls: 4 }, { toolCalls: [call] }), stored),
      ).toThrow('tool calls 4, expected 2 stored + 1 in this stage');
      expect(() =>
        runLogRows(RUN, 'build', retry({ repairRounds: 4 }, { repairRounds: 1 }), stored),
      ).toThrow('repair rounds 4, expected 2 stored + 1 in this stage');
    });

    it.each(['elapsedMs', 'inputTokens', 'outputTokens'] as const)(
      'refuses %s below what the run has stored',
      (key) => {
        const stale = retry({ [key]: stored.usage[key] - 1 });

        expect(() => runLogRows(RUN, 'build', stale, stored)).toThrow(
          `${key} ${stored.usage[key] - 1} is below the stored ${stored.usage[key]}`,
        );
      },
    );

    it('accepts a stage that continues it, and one that added no time or token (no answer came)', () => {
      const call = { seq: 3, tool: 'look', args: '{}', ok: true, durationMs: 0 };
      const next = retry(
        { toolCalls: 3, repairRounds: 3, elapsedMs: 7_000, inputTokens: 1_700, outputTokens: 160 },
        { toolCalls: [call], repairRounds: 1 },
      );

      expect(runLogRows(RUN, 'build', next, stored).run).toMatchObject({
        toolCalls: 3,
        repairRounds: 3,
        durationMs: 7_000,
      });
      expect(runLogRows(RUN, 'build', retry({}), stored).run).toMatchObject({
        toolCalls: 2,
        repairRounds: 2,
        durationMs: 6_000,
        inputTokens: 1_600,
      });
    });
  });

  describe('a NUL the model wrote, which PostgreSQL refuses in text and jsonb, is stored as \\u0000', () => {
    const NUL = '\u0000';
    const ESCAPED = '\\u0000'; // the six characters \u0000

    it('in a tool call’s name, raw arguments and error', () => {
      const trace: AgentTrace = {
        prompts: [],
        toolCalls: [
          {
            seq: 1,
            tool: `get${NUL}menu`,
            args: `{"placeIds":["p0${NUL}01"]}`,
            ok: false,
            error: `unknown tool "get${NUL}menu"`,
            durationMs: 0,
          },
        ],
        repairRounds: 0,
        modelCalls: [],
        blocked: [],
      };

      const rows = runLogRows(
        RUN,
        'propose',
        { usage: { ...ZERO, toolCalls: 1 }, trace },
        NOTHING_YET,
      );

      expect(rows.toolCalls).toEqual([
        {
          runId: RUN,
          seq: 1,
          tool: `get${ESCAPED}menu`,
          args: `{"placeIds":["p0${ESCAPED}01"]}`,
          ok: false,
          error: `unknown tool "get${ESCAPED}menu"`,
          durationMs: 0,
        },
      ]);
    });

    it('in every one, not only the first', () => {
      const trace: AgentTrace = {
        prompts: [],
        toolCalls: [{ seq: 1, tool: 'look', args: `${NUL}a${NUL}${NUL}`, ok: true, durationMs: 0 }],
        repairRounds: 0,
        modelCalls: [],
        blocked: [],
      };

      const rows = runLogRows(
        RUN,
        'propose',
        { usage: { ...ZERO, toolCalls: 1 }, trace },
        NOTHING_YET,
      );

      expect(rows.toolCalls[0]?.args).toBe(`${ESCAPED}a${ESCAPED}${ESCAPED}`);
    });

    it('in the problems of a blocked answer, issues and violations alike', () => {
      const trace: AgentTrace = {
        prompts: [],
        toolCalls: [],
        repairRounds: 1,
        modelCalls: [],
        blocked: [
          [`candidates.1: no place p${NUL}9`],
          [{ rule: 'closed', stopIndex: 0, detail: `p${NUL}9 is closed at 07:00` }],
        ],
      };

      const rows = runLogRows(
        RUN,
        'propose',
        { usage: { ...ZERO, repairRounds: 1 }, trace },
        NOTHING_YET,
      );

      expect(rows.run.violationsBlocked).toEqual([
        { stage: 'propose', problems: [`candidates.1: no place p${ESCAPED}9`] },
        {
          stage: 'propose',
          problems: [{ rule: 'closed', stopIndex: 0, detail: `p${ESCAPED}9 is closed at 07:00` }],
        },
      ]);
    });

    it('leaves prompts as they are: they are JSON, which already writes a NUL as \\u0000', () => {
      const prompt = JSON.stringify({ role: 'tool', content: `p${NUL}9` });
      const trace: AgentTrace = {
        prompts: [prompt],
        toolCalls: [],
        repairRounds: 0,
        blocked: [],
        modelCalls: [],
      };

      const rows = runLogRows(RUN, 'propose', { usage: ZERO, trace }, NOTHING_YET);

      expect(prompt).not.toContain(NUL);
      expect(rows.prompts).toEqual([{ runId: RUN, seq: 1, content: prompt }]);
    });
  });

  it('leaves what it was given as it was', () => {
    const before: StoredRun = {
      usage: ZERO,
      lastPromptSeq: 3,
      warning: { propose: REPAIRS },
      violationsBlocked: [{ stage: 'propose', problems: ['an issue'] }],
    };
    const copy = structuredClone(before);
    const trace = structuredClone(STAGE1_TRACE);

    runLogRows(RUN, 'build', { usage: STAGE1_USAGE, trace, warning: TIME }, before);

    expect(before).toEqual(copy);
    expect(trace).toEqual(STAGE1_TRACE);
  });
});
