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
const NOTHING_YET: StoredRun = { lastPromptSeq: 0, warning: null, violationsBlocked: [] };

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
    const before: StoredRun = { lastPromptSeq: 7, warning: null, violationsBlocked: [] };
    const trace: AgentTrace = {
      prompts: ['{"role":"system","content":"Build."}', '{"role":"user","content":"Go."}'],
      toolCalls: [{ seq: 4, tool: 'compute_cost', args: '{}', ok: true, durationMs: 2 }],
      repairRounds: 0,
      blocked: [],
    };

    const rows = runLogRows(RUN, 'build', { usage: STAGE1_USAGE, trace }, before);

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
      lastPromptSeq: 3,
      warning: { propose: TIME },
      violationsBlocked: [],
    };
    const usage: AgentUsage = { ...STAGE1_USAGE, toolCalls: 4, elapsedMs: 6_000 };
    const trace: AgentTrace = {
      prompts: ['{"role":"system","content":"Build."}'],
      toolCalls: [{ seq: 4, tool: 'get_weather', args: '{}', ok: true, durationMs: 5 }],
      repairRounds: 0,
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

  it('leaves what it was given as it was', () => {
    const before: StoredRun = {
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
