import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCatalog, fixtureDataWithMatrix } from '../../../test/helpers/fixture';
import { loadCatalog } from '../../catalog/load-catalog';
import { addDays } from '../../domain/clock';
import { fileWeatherSource } from '../../weather/file-weather-source';
import { forecastWindowSource, missingForecastHours } from '../../weather/forecast-window';
import { forecastProblems, parseKitRequests, toPlanRequest } from './kit-requests';

// The kit's request format (eval/README.md, "Requests (input)"), read as eval.mjs's loadRequests
// reads it: the agent command refuses the whole file for exactly what loadRequests refuses, since
// eval.mjs exits 2 on that file anyway, and nothing stricter (T2.1).

const REPO = resolve(__dirname, '../../../../..');
const FILE = 'requests.jsonl';
const catalog = fixtureCatalog();

const individual = {
  id: 'k01',
  asOf: '2026-12-31',
  dates: ['2026-12-31'],
  hours: { from: '09:00', to: '18:00' },
  startingPoint: 'p001',
  budget: { kind: 'individual', amount: 300_000 },
  interests: { me: ['history', 'coffee'] },
};
const group = {
  id: 'k02',
  asOf: '2026-12-31',
  dates: ['2026-12-31', '2027-01-02'],
  hours: { from: '08:00', to: '20:00' },
  startingPoint: 'p001',
  budget: {
    kind: 'group',
    total: 1_000_000,
    members: [{ id: 'b', cap: 300_000 }, { id: 'a' }, { id: 'c', cap: null }],
  },
  interests: { b: ['food'], a: ['art', 'history'], c: [] },
};

const lines = (...requests: unknown[]) =>
  requests.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n');
const parse = (...requests: unknown[]) => parseKitRequests(lines(...requests), FILE, catalog);

/** The one problem of a file whose second line is `bad` (the first is valid). */
function problemOf(bad: unknown): string {
  const { problems } = parse(individual, bad);
  expect(problems).toHaveLength(1);
  return problems[0]!;
}
const withField = (over: Record<string, unknown>) => ({ ...group, id: 'k09', ...over });

describe('parseKitRequests: a valid file', () => {
  it('reads every request, with its line, its minutes and its members in the listed order', () => {
    const { requests, problems } = parse(individual, '', '   ', group);
    expect(problems).toEqual([]);
    expect(requests).toMatchObject([
      {
        line: 1,
        id: 'k01',
        asOf: '2026-12-31',
        dates: ['2026-12-31'],
        dayStart: '09:00',
        dayEnd: '18:00',
        fromMin: 540,
        toMin: 1080,
        startingPoint: 'p001',
        totalVnd: 300_000,
        members: [{ id: 'me', capVnd: null }],
      },
      {
        line: 4,
        id: 'k02',
        dates: ['2026-12-31', '2027-01-02'],
        fromMin: 480,
        toMin: 1200,
        totalVnd: 1_000_000,
        members: [
          { id: 'b', capVnd: 300_000 },
          { id: 'a', capVnd: null },
          { id: 'c', capVnd: null },
        ],
      },
    ]);
  });

  it('takes dates in any order and any number of them, as eval.mjs does', () => {
    const dates = Array.from({ length: 10 }, (_, i) => addDays('2026-12-31', 9 - i));
    const { requests, problems } = parse({ ...individual, dates });
    expect(problems).toEqual([]);
    expect(requests[0]?.dates).toEqual(dates);
  });

  it('reads the years 0000–0099 as written, as eval.mjs does', () => {
    const { problems } = parse({ ...individual, asOf: '0050-01-01', dates: ['1949-06-01'] });
    expect(problems).toEqual([]);
  });

  it('takes 24:00 as the end of the hours, a leading BOM, and fields the eval ignores', () => {
    const { requests, problems } = parseKitRequests(
      `\uFEFF${lines({ ...individual, hours: { from: '00:00', to: '24:00' }, note: 'ours' })}`,
      FILE,
      catalog,
    );
    expect(problems).toEqual([]);
    expect(requests[0]).toMatchObject({ fromMin: 0, toMin: 1440, dayEnd: '24:00' });
  });

  it('takes as the start a node of the travel matrix whose minutes are all null, as eval.mjs does', () => {
    const dir = fixtureDataWithMatrix((set) => {
      for (const id of ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099', 'p128']) {
        set('p001', id, null);
      }
    });
    try {
      const { problems } = parseKitRequests(lines(individual), FILE, loadCatalog(dir));
      expect(problems).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts every request of the dev set on the product owners’ data, weather included', async () => {
    const data = resolve(REPO, 'data');
    const file = resolve(REPO, 'eval/dev-set/requests.jsonl');
    const { requests, problems } = parseKitRequests(
      readFileSync(file, 'utf8'),
      file,
      loadCatalog(data),
    );
    expect(problems).toEqual([]);
    expect(requests).toHaveLength(12);
    const weather = fileWeatherSource(resolve(data, 'weather.json'));
    for (const request of requests) {
      const rows = await forecastWindowSource(weather, request.asOf).hourly(
        request.dates,
        new AbortController().signal,
      );
      expect(missingForecastHours(rows, request)).toEqual([]);
    }
  });
});

describe('parseKitRequests: what loadRequests refuses, refused', () => {
  it.each<[string, unknown, RegExp]>([
    ['a line that is not JSON', '{"id": "k09",', /line 2: not valid JSON/],
    ['a line that is not an object', '["k09"]', /line 2: expected a JSON object/],
    ['a missing id', { ...group, id: undefined }, /line 2: .*"id"/],
    ['an empty id', { ...group, id: '' }, /line 2: .*"id"/],
    ['a repeated id', { ...group, id: 'k01' }, /line 2 \(k01\): .*repeat/],
    ['an asOf that is not a real date', withField({ asOf: '2026-02-31' }), /\(k09\): .*"asOf"/],
    ['a date that is not a real date', withField({ dates: ['2027-02-29'] }), /\(k09\): .*"dates"/],
    ['a date not written YYYY-MM-DD', withField({ dates: ['2027-1-2'] }), /\(k09\): .*"dates"/],
    ['an empty dates list', withField({ dates: [] }), /\(k09\): .*"dates"/],
    ['a date twice', withField({ dates: ['2027-01-02', '2027-01-02'] }), /\(k09\): .*"dates"/],
    ['a date before asOf', withField({ dates: ['2026-12-30'] }), /\(k09\): .*before "asOf"/],
    [
      'hours past 24:00',
      withField({ hours: { from: '20:00', to: '24:30' } }),
      /\(k09\): .*"hours"/,
    ],
    [
      'hours from 24:00',
      withField({ hours: { from: '24:00', to: '24:00' } }),
      /\(k09\): .*"hours"/,
    ],
    ['hours with from at to', withField({ hours: { from: '09:00', to: '09:00' } }), /"hours"/],
    ['hours with from after to', withField({ hours: { from: '18:00', to: '09:00' } }), /"hours"/],
    ['hours not HH:MM', withField({ hours: { from: '9am', to: '18:00' } }), /"hours"/],
    ['missing hours', withField({ hours: undefined }), /\(k09\): .*"hours"/],
    ['a start that is not a node', withField({ startingPoint: 'start-a' }), /"startingPoint"/],
    ['a budget of another kind', withField({ budget: { kind: 'shared', total: 1 } }), /"budget/],
    ['no budget', withField({ budget: undefined }), /\(k09\): .*"budget"/],
    [
      'an individual amount that is not whole VND',
      withField({ budget: { kind: 'individual', amount: 1.5 }, interests: { me: [] } }),
      /\(k09\): .*"amount"/,
    ],
    [
      'a negative group total',
      withField({ budget: { ...group.budget, total: -1 } }),
      /\(k09\): .*"total"/,
    ],
    [
      'a group with no members',
      withField({ budget: { kind: 'group', total: 1, members: [] } }),
      /\(k09\): .*"members"/,
    ],
    [
      'a member with no id',
      withField({ budget: { kind: 'group', total: 1, members: [{ cap: 1 }] } }),
      /\(k09\): .*"members"/,
    ],
    [
      'a cap that is not whole VND',
      withField({ budget: { kind: 'group', total: 1, members: [{ id: 'a', cap: '5' }] } }),
      /\(k09\): .*cap/,
    ],
    [
      'a member id twice',
      withField({ budget: { kind: 'group', total: 1, members: [{ id: 'a' }, { id: 'a' }] } }),
      /\(k09\): .*member ids/,
    ],
    ['no interests', withField({ interests: undefined }), /\(k09\): .*"interests"/],
    [
      'a member with no list of interests',
      withField({ interests: { b: ['food'], a: ['art'] } }),
      /\(k09\): .*"interests\.c"/,
    ],
    [
      'interests that are not strings',
      withField({ interests: { b: ['food'], a: [1], c: [] } }),
      /\(k09\): .*"interests\.a"/,
    ],
  ])('%s', (_, bad, expected) => {
    const problem = problemOf(bad);
    expect(problem.startsWith(`${FILE} line 2`)).toBe(true);
    expect(problem).toMatch(expected);
  });

  it('lists every problem of the file, not only the first, and keeps no request of a bad line', () => {
    const { requests, problems } = parse(individual, withField({ asOf: '2026-02-31' }), group, {
      ...group,
      id: 'k10',
      dates: [],
    });
    expect(problems.map((p) => p.slice(0, `${FILE} line 2`.length))).toEqual([
      `${FILE} line 2`,
      `${FILE} line 4`,
    ]);
    expect(requests.map((r) => r.id)).toEqual(['k01', 'k02']);
  });

  it('refuses a file with no request, as loadRequests does', () => {
    expect(parse('', ' ').problems).toEqual([expect.stringMatching(/no requests/)]);
  });
});

describe('toPlanRequest: the request as the agent reads it, in our labels', () => {
  it('makes an individual budget m1, with no cap, the amount as the group total', () => {
    const [kit] = parse(individual).requests;
    expect(toPlanRequest(kit!)).toEqual({
      request: {
        dates: ['2026-12-31'],
        dayStart: '09:00',
        dayEnd: '18:00',
        start: { placeId: 'p001' },
        groupTotalVnd: 300_000,
        members: [{ label: 'm1', capVnd: null, interests: ['history'] }],
      },
      droppedInterests: 1,
    });
  });

  it('labels a group m1, m2, … in the order the budget lists the members, never their ids', () => {
    const [kit] = parse(group).requests;
    const { request, droppedInterests } = toPlanRequest(kit!);
    expect(request.members).toEqual([
      { label: 'm1', capVnd: 300_000, interests: ['food'] },
      { label: 'm2', capVnd: null, interests: ['art', 'history'] },
      { label: 'm3', capVnd: null, interests: [] },
    ]);
    expect(request.groupTotalVnd).toBe(1_000_000);
    expect(request.dates).toEqual(['2026-12-31', '2027-01-02']);
    expect(droppedInterests).toBe(0);
    expect(JSON.stringify(request)).not.toMatch(/"(a|b|c|k02)"/);
  });
});

describe('forecastProblems: an hour missing inside the window', () => {
  it('names the file, the line, the request, the weather file, each date and its hours', () => {
    const [kit] = parse(individual).requests;
    const missing = [
      { date: '2026-12-31', hour: 9 },
      { date: '2026-12-31', hour: 10 },
      { date: '2027-01-01', hour: 17 },
    ];
    expect(forecastProblems(kit!, missing, FILE, 'data/weather.json')).toEqual([
      `${FILE} line 1 (k01): data/weather.json has no rain for 2026-12-31 at hours 9, 10, inside the forecast window of asOf 2026-12-31`,
      `${FILE} line 1 (k01): data/weather.json has no rain for 2027-01-01 at hours 17, inside the forecast window of asOf 2026-12-31`,
    ]);
    expect(forecastProblems(kit!, [], FILE, 'data/weather.json')).toEqual([]);
  });
});
