import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../../test/helpers/fake-clock';
import { FakeModel } from '../../../test/helpers/fake-model';
import { FIXTURE_DATA_DIR, fixtureCatalog } from '../../../test/helpers/fixture';
import { loadCatalog } from '../../catalog/load-catalog';
import { weatherDates } from '../../domain/validate';
import type { PlanRequest } from '../../domain/types';
import { FireworksModelClient } from '../../model/fireworks';
import { ModelError, type ModelClient, type ModelReply } from '../../model/model-client';
import { fileWeatherSource } from '../../weather/file-weather-source';
import {
  SMOKE_NAMES,
  SMOKE_REQUESTS,
  assertNoSecret,
  checkSmokeFiles,
  chooseConfirmation,
  finishSmoke,
  formatReport,
  runSmoke,
  smokeOutPath,
  smokePaths,
  smokeTrace,
} from './smoke-run';

// The smoke run's logic with FakeModel over the fixture: no network, no model. Only main.ts, run
// by the user, calls the real model.

const API_DIR = resolve(__dirname, '../../..');
const KEY = 'test-key-test-key-test-key-0001';

/** The fixture's places: p001 and p002 ticketed, p016 free; New Year's Day, rain at 14:00–17:00. */
const REQUEST: PlanRequest = {
  dates: ['2027-01-01'],
  dayStart: '13:00',
  dayEnd: '22:00',
  start: { placeId: 'p016' },
  groupTotalVnd: 1_000_000,
  members: [
    { label: 'm1', capVnd: 600_000, interests: ['history', 'culture'] },
    { label: 'm2', capVnd: 350_000, interests: ['food', 'cafe'] },
  ],
};

let callId = 0;
const usage = (k: number) => ({ inputTokens: k * 100, outputTokens: k * 10 });

function tools(k: number, ...calls: [string, string][]): ModelReply {
  return {
    text: null,
    toolCalls: calls.map(([name, args]) => ({ id: `call-${++callId}`, name, arguments: args })),
    finishReason: 'tool_calls',
    usage: usage(k),
  };
}

function answer(k: number, value: unknown): ModelReply {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { text, toolCalls: [], finishReason: 'stop', usage: usage(k) };
}

/** Total scores: p016 18 (free), p001 16 (ticketed), p002 14 (ticketed), …, p023 2 (lowest). */
const TOTALS: Record<string, number> = {
  p016: 18,
  p001: 16,
  p002: 14,
  p128: 12,
  p053: 10,
  p037: 8,
  p098: 6,
  p023: 2,
};

const PROPOSAL = {
  candidates: Object.entries(TOTALS).map(([placeId, total]) => ({
    placeId,
    scores: [
      { member: 'm1', score: total / 2, reason: 'Fits m1.' },
      { member: 'm2', score: total / 2, reason: 'Fits m2.' },
    ],
  })),
  frame: [{ date: '2027-01-01', timeOfDay: 'afternoon', placeIds: ['p001'] }],
};

/** Stage 2's answer, in the eval's plan format: m1's ticket, and m2's items. */
const stop = (m2: string[]) => ({
  stops: [
    {
      place: 'p001',
      date: '2027-01-01',
      // 10 minutes after dayStart: p016 (the start) → p001 takes 8.
      start: '13:10',
      end: '14:10',
      items: [{ item: 'p001-m1', for: ['m1'] }, ...m2.map((item) => ({ item, for: ['m2'] }))],
    },
  ],
});

/** The same draft as the trace writes it, in our schedule format (toScheduleJson). */
const scheduled = (m2: string[]) => ({
  stops: [
    {
      placeId: 'p001',
      date: '2027-01-01',
      start: '13:10',
      end: '14:10',
      items: { m1: ['p001-m1'], ...(m2.length > 0 && { m2 }) },
    },
  ],
});

function deps(model: ModelClient, clock = new FakeClock()) {
  const catalog = fixtureCatalog();
  const weather = fileWeatherSource(resolve(FIXTURE_DATA_DIR, 'weather.json'));
  return { model, catalog, weather, clock };
}

describe('runSmoke and formatReport', () => {
  it('runs both stages and reports calls, repairs, the draft code checked and tokens per stage', async () => {
    const clock = new FakeClock();
    const model = new FakeModel([
      () => {
        clock.advance(1500);
        return tools(1, ['get_profile', '{"member":"m1"}'], ['search_places', '{"type":"histry"}']);
      },
      answer(2, 'Here are my picks.'),
      answer(3, PROPOSAL),
      tools(4, ['get_menu', '{"place":"p001"}']),
      answer(5, stop([])),
      answer(6, stop(['p001-m1'])),
    ]);

    const result = await runSmoke(deps(model, clock), 'ordinary', REQUEST);

    expect(result.failure).toBeUndefined();
    expect(result.confirmation).toEqual({ pins: ['p001'], removals: ['p023'] });
    const buildOpening = model.requests[3]!.messages[1]!;
    expect(buildOpening.content).toContain('Pinned: ["p001"]');
    expect(buildOpening.content).toContain('Removed: ["p023"]');

    const lines = formatReport(result).split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        '  #1 propose 1500 ms tools offered finish tool_calls in 100 out 10 tool calls 2',
        '    answer that is not JSON: "Here are my picks."',
        '  #6 build 0 ms tools offered finish stop in 600 out 60 tool calls 0',
        '    1 get_profile ok 0 ms args {"member":"m1"}',
        'confirmation (by code): pins [p001] removals [p023]',
        '  2027-01-01 13:10-14:10 p001 (m1: p001-m1; m2: p001-m1)',
        '  cost: m1 60000, m2 60000; total 120000 VND',
        '  violations: none',
        '  stage 1: in 600 out 60',
        '  stage 2: in 1500 out 150',
        '  run: in 2100 out 210; tool calls 3, repair rounds 2, 1.5 s',
      ]),
    );
    expect(lines).toContainEqual(
      expect.stringMatching(/^ {4}2 search_places ERROR invalid arguments: type: /),
    );
    // Stage 2's refused answer: the missing ticket was found by code, not told by the model.
    const stage2 = lines.slice(lines.indexOf('stage 2 (build):'));
    expect(stage2).toContainEqual(expect.stringMatching(/^ {2}blocked answer 1: .*missing-ticket/));
    expect(stage2).toContainEqual('  this stage: 1 tool calls, 0.0 s, tokens in 1500 out 150');

    const trace = smokeTrace(result);
    expect(trace.calls.map((c) => c.stage)).toEqual([
      'propose',
      'propose',
      'propose',
      'build',
      'build',
      'build',
    ]);
    expect(trace.calls[4]!.text).toBe(JSON.stringify(stop([])));
    expect(trace.draft?.schedule).toEqual(scheduled(['p001-m1']));
    expect(trace.proposal?.trace.prompts.length).toBeGreaterThan(0);
  });

  it('reports a run at its limits: no tools left, then the repair rounds, with the violations', async () => {
    const twelve = Array.from({ length: 12 }, (): [string, string] => ['get_profile', '{}']);
    const model = new FakeModel([
      tools(1, ...twelve),
      answer(2, PROPOSAL),
      answer(3, stop([])),
      answer(4, stop([])),
      answer(5, stop([])),
    ]);

    const result = await runSmoke(deps(model), 'ordinary', REQUEST);

    const lines = formatReport(result).split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        '  #2 propose 0 ms tools none finish stop in 200 out 20 tool calls 0',
        '  #3 build 0 ms tools none finish stop in 300 out 30 tool calls 0',
        '  violation missing-ticket (stop 0 m2): ' + result.draft!.violations[0]!.detail,
        '  violation no-item (stop 0 m2): ' + result.draft!.violations[1]!.detail,
      ]),
    );
    expect(result.draft?.violations.map((v) => v.rule)).toEqual(['missing-ticket', 'no-item']);
    expect(smokeTrace(result).draft?.violations).toEqual(result.draft!.violations);
    expect(lines).toContainEqual(expect.stringMatching(/^ {2}warning: repair-rounds: /));
    expect(lines).not.toContain('  violations: none');
  });

  it('stops at a failed stage 1, with what it did and no second stage', async () => {
    const model = new FakeModel([
      tools(1, ['get_profile', '{"member":"m1"}']),
      () => {
        throw new ModelError('http', 'The model service answered HTTP 429', { status: 429 });
      },
    ]);

    const result = await runSmoke(deps(model), 'ordinary', REQUEST);

    expect(result.failure?.stage).toBe('propose');
    expect(result.confirmation).toBeUndefined();
    expect(result.draft).toBeUndefined();
    const report = formatReport(result);
    expect(report).toContain('FAILURE in propose: model http 429, retryable true');
    expect(report).toContain('#2 propose 0 ms tools offered ERROR http 429');
    expect(report).toContain('    1 get_profile ok 0 ms args {"member":"m1"}');
    expect(report).toContain('  run: in 100 out 10; tool calls 1, repair rounds 0, 0.0 s');
    expect(report).not.toContain('stage 2');
    expect(smokeTrace(result).failure?.cause).toMatchObject({ kind: 'http', status: 429 });
  });

  it('shows why the real client was refused, with the key the provider echoed redacted', async () => {
    const model = new FireworksModelClient({
      apiKey: KEY,
      fetch: () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { message: `tool schema refused for ${KEY}` } }), {
            status: 400,
          }),
        ),
    });

    const result = await runSmoke(deps(model), 'ordinary', REQUEST);

    const report = formatReport(result);
    const trace = JSON.stringify(smokeTrace(result));
    expect(report).toContain(
      'FAILURE in propose: model http 400 providerDetail "tool schema refused for [redacted]", retryable false',
    );
    expect(() => assertNoSecret(report, KEY)).not.toThrow();
    expect(() => assertNoSecret(trace, KEY)).not.toThrow();
  });
});

describe('assertNoSecret', () => {
  it('refuses a trace where the model echoed the key', async () => {
    const model = new FakeModel([
      answer(1, `the key is ${KEY}`),
      answer(2, PROPOSAL),
      () => {
        throw new ModelError('http', 'The model service answered HTTP 503', { status: 503 });
      },
    ]);
    const result = await runSmoke(deps(model), 'ordinary', REQUEST);

    expect(result.failure?.stage).toBe('build');
    expect(() => assertNoSecret(JSON.stringify(smokeTrace(result)), KEY)).toThrow(/API key/);
    expect(() => assertNoSecret(formatReport(result), KEY)).toThrow(/API key/);
  });

  it('passes when there is no key to look for', () => {
    expect(() => assertNoSecret('anything', undefined)).not.toThrow();
  });
});

describe('finishSmoke', () => {
  function writes() {
    const written: { path: string; text: string }[] = [];
    return { written, write: (path: string, text: string) => written.push({ path, text }) };
  }

  it('writes the trace, prints the report with its path, and exits 0 after a finished run', async () => {
    const model = new FakeModel([answer(1, PROPOSAL), answer(2, stop(['p001-m1']))]);
    const result = await runSmoke(deps(model), 'ordinary', REQUEST);
    const { written, write } = writes();

    const done = finishSmoke(result, '/home/someone/smoke/run.json', KEY, write);

    expect(done.exitCode).toBe(0);
    expect(done.report).toBe(`${formatReport(result)}\n\ntrace: /home/someone/smoke/run.json`);
    expect(written).toEqual([
      { path: '/home/someone/smoke/run.json', text: JSON.stringify(smokeTrace(result), null, 2) },
    ]);
  });

  it('exits 1 when a stage failed, after writing what it did', async () => {
    const model = new FakeModel([
      () => {
        throw new ModelError('http', 'The model service answered HTTP 401', { status: 401 });
      },
    ]);
    const result = await runSmoke(deps(model), 'ordinary', REQUEST);
    const { written, write } = writes();

    expect(finishSmoke(result, '/out.json', KEY, write).exitCode).toBe(1);
    expect(written).toHaveLength(1);
  });

  it('writes nothing when only the trace holds the key', async () => {
    const long = `{"note":"${'a'.repeat(250)}${KEY}"}`;
    const model = new FakeModel([
      tools(1, ['get_profile', long]),
      answer(2, PROPOSAL),
      answer(3, stop(['p001-m1'])),
    ]);
    const result = await runSmoke(deps(model), 'ordinary', REQUEST);
    const { written, write } = writes();

    expect(formatReport(result)).not.toContain(KEY);
    expect(() => finishSmoke(result, '/out.json', KEY, write)).toThrow(/API key/);
    expect(written).toEqual([]);
  });
});

describe('chooseConfirmation', () => {
  const catalog = fixtureCatalog();
  const candidates = (...totals: [string, number][]) => ({
    candidates: totals.map(([placeId, score]) => ({
      placeId,
      scores: [{ member: 'm1' as const, score, reason: 'Fits.' }],
    })),
  });

  it('pins the best ticketed place, and removes the lowest other one', () => {
    expect(chooseConfirmation(candidates(['p016', 9], ['p001', 7], ['p128', 3]), catalog)).toEqual({
      pins: ['p001'],
      removals: ['p128'],
    });
  });

  it('removes the next lowest when the pinned place is the lowest', () => {
    expect(chooseConfirmation(candidates(['p016', 9], ['p128', 5], ['p001', 2]), catalog)).toEqual({
      pins: ['p001'],
      removals: ['p128'],
    });
  });

  it('pins the best place when none is ticketed, and confirms nothing with one candidate', () => {
    expect(chooseConfirmation(candidates(['p128', 4], ['p016', 9]), catalog)).toEqual({
      pins: ['p016'],
      removals: ['p128'],
    });
    expect(chooseConfirmation(candidates(['p001', 9]), catalog)).toEqual({
      pins: [],
      removals: [],
    });
  });
});

describe('the script’s files', () => {
  it('finds data/ and the weather file from apps/api', () => {
    expect(() => checkSmokeFiles(smokePaths(API_DIR))).not.toThrow();
  });

  it('reads from the folder it runs in, never from where it was built', () => {
    expect(smokePaths('/somewhere/apps/api')).toEqual({
      dataDir: '/somewhere/data',
      weatherFile: '/somewhere/apps/api/test/fixtures/data/weather.json',
    });
  });

  it('stops when the weather file is missing', () => {
    const paths = { ...smokePaths(API_DIR), weatherFile: resolve(tmpdir(), 'no-weather.json') };
    expect(() => checkSmokeFiles(paths)).toThrow(paths.weatherFile);
  });

  it('stops with the missing paths and where to run from, elsewhere', () => {
    const paths = smokePaths(tmpdir());
    for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) {
      expect(() => checkSmokeFiles(paths)).toThrow(resolve(paths.dataDir, file));
    }
    expect(() => checkSmokeFiles(paths)).toThrow('Run the smoke script from apps/api.');
  });

  it('writes each run to its own file under ~/smoke/', () => {
    expect(smokeOutPath('long', '/home/someone', new Date('2026-12-11T15:02:03.456Z'))).toBe(
      '/home/someone/smoke/long-2026-12-11T15-02-03.json',
    );
  });

  it('asks the real data for a start place it can schedule, on dates the weather file covers', async () => {
    const catalog = loadCatalog(smokePaths(API_DIR).dataDir);
    const weather = fileWeatherSource(smokePaths(API_DIR).weatherFile);
    for (const name of SMOKE_NAMES) {
      const request = SMOKE_REQUESTS[name];
      const start = 'placeId' in request.start ? catalog.get(request.start.placeId) : undefined;
      expect(start && catalog.isCandidate(start)).toBe(true);
      const dates = weatherDates(request);
      const rows = await weather.hourly(dates, new AbortController().signal);
      for (const date of dates) expect(rows.filter((r) => r.date === date)).toHaveLength(24);
    }
  });
});
