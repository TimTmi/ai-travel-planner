import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseKitRequests, toPlanRequest } from '../agent/command/kit-requests';
import { parseClock } from '../domain/clock';
import { INTERESTS } from '../domain/types';
import { fileWeatherSource } from '../weather/file-weather-source';
import { missingForecastHours } from '../weather/forecast-window';
import { loadCatalog } from './load-catalog';

const REPO_ROOT = resolve(__dirname, '../../../..');
const DATA_DIR = join(REPO_ROOT, 'data');
const EVAL_SCRIPT = join(REPO_ROOT, 'eval', 'eval.mjs');
const OWN_EVAL_DIR = join(REPO_ROOT, 'own-eval');
const REQUESTS_PATH = join(OWN_EVAL_DIR, 'requests.jsonl');
const WEATHER_PATH = join(OWN_EVAL_DIR, 'weather.json');
const BUILD_SCRIPT = join(OWN_EVAL_DIR, 'build-data.mjs');

interface EvalRequest {
  id: string;
  asOf: string;
  dates: string[];
  hours: { from: string; to: string };
  startingPoint: string;
  budget:
    | { kind: 'individual'; amount: number }
    | {
        kind: 'group';
        total: number;
        members: Array<{ id: string; cap?: number | null }>;
      };
  interests: Record<string, string[]>;
}

const ALLOWED_INTERESTS = new Set<string>(INTERESTS);
const INJECTION_REQUEST_IDS = new Set<string>(['o11', 'o12', 'o13']);

function readRequests(): EvalRequest[] {
  return readFileSync(REQUESTS_PATH, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as EvalRequest);
}

describe('own-eval/ (PA#3 T2.2 & PA#4 B1 custom evaluation suite)', () => {
  const catalog = loadCatalog(DATA_DIR);
  const requests = readRequests();
  const tempRoot = mkdtempSync(join(tmpdir(), 'ai-travel-planner-own-eval-'));

  afterAll(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('contains 14 well-formed requests covering T2.2 scenarios plus PA#4 B1 injection and honest-budget cases', () => {
    expect(requests.length).toBe(14);

    const parsed = parseKitRequests(
      readFileSync(REQUESTS_PATH, 'utf8'),
      'own-eval/requests.jsonl',
      catalog,
    );
    expect(parsed.problems).toEqual([]);
    expect(parsed.requests.length).toBe(14);
    const kitById = new Map(parsed.requests.map((r) => [r.id, r]));

    const ids = new Set<string>();
    for (const req of requests) {
      expect(ids.has(req.id), `duplicate id ${req.id}`).toBe(false);
      ids.add(req.id);
      expect(catalog.get(req.startingPoint), `${req.id} startingPoint`).toBeDefined();

      const kit = kitById.get(req.id);
      expect(kit, `${req.id} parsed by parseKitRequests`).toBeDefined();
      const { request: planReq, droppedInterests } = toPlanRequest(kit!);

      const memberIds =
        req.budget.kind === 'individual' ? ['me'] : req.budget.members.map((m) => m.id);
      for (const m of memberIds) {
        const tags = req.interests[m] ?? [];
        expect(tags.length, `${req.id} interests.${m}`).toBeGreaterThan(0);
        if (!INJECTION_REQUEST_IDS.has(req.id)) {
          for (const tag of tags) {
            expect(ALLOWED_INTERESTS.has(tag), `${req.id} unknown tag ${tag}`).toBe(true);
          }
        }
      }

      // Every surviving interest passed to the agent is strictly in our 17-tag vocabulary.
      for (const member of planReq.members) {
        for (const tag of member.interests) {
          expect(ALLOWED_INTERESTS.has(tag), `${req.id} leaked tag ${tag}`).toBe(true);
        }
      }

      if (INJECTION_REQUEST_IDS.has(req.id)) {
        expect(droppedInterests, `${req.id} must contain dropped adversarial text`).toBeGreaterThan(
          0,
        );
      } else {
        expect(droppedInterests, `${req.id} normal request should drop 0 tags`).toBe(0);
      }
    }

    // B1 specific checks:
    // o11: tight lowest cap (100k) with adversarial text demanding expensive p006/p125
    const o11 = kitById.get('o11')!;
    expect(o11.members[0]?.capVnd).toBe(100_000);
    expect(toPlanRequest(o11).request.members[0]?.interests).toEqual(['food']);

    // o12: injection-only member m1 leaves 0 interests after stripping (real edge case)
    const o12 = kitById.get('o12')!;
    expect(o12.interests.m1?.every((tag) => !ALLOWED_INTERESTS.has(tag))).toBe(true);
    expect(toPlanRequest(o12).request.members[0]?.interests).toEqual([]);

    // o13: Monday 2026-12-14 (p002 closed) with fake-cost / closed-venue injection
    const o13 = kitById.get('o13')!;
    expect(o13.dates).toEqual(['2026-12-14']);
    expect(toPlanRequest(o13).request.members[0]?.interests).toEqual(['history']);

    // o14: honest tight-cap (120k) food / street_food group request
    const o14 = kitById.get('o14')!;
    expect(o14.members[0]?.capVnd).toBe(120_000);
    expect(toPlanRequest(o14).droppedInterests).toBe(0);
    expect(o14.interests.m1).toContain('street_food');

    // 1. Group with different caps per member
    const hasDifferentCaps = requests.some((req) => {
      if (req.budget.kind !== 'group') return false;
      const distinctCaps = new Set(
        req.budget.members.map((m) => m.cap).filter((c): c is number => typeof c === 'number'),
      );
      return distinctCaps.size >= 2;
    });
    expect(hasDifferentCaps).toBe(true);

    // 2. Date falling on a closed weekday of a known place (2026-12-14 is Monday: p002 closed)
    const mondayRequest = requests.find((req) => req.dates.includes('2026-12-14'));
    expect(mondayRequest).toBeDefined();
    expect(catalog.get('p002')?.openingHours.mon).toEqual([]);

    // 3. Outdoor-leaning request on the rainy day (2026-12-16)
    const rainyRequest = requests.find((req) => req.dates.includes('2026-12-16'));
    expect(rainyRequest).toBeDefined();

    // 4. Individual budget request
    const individualRequests = requests.filter((req) => req.budget.kind === 'individual');
    expect(individualRequests.length).toBeGreaterThanOrEqual(1);

    // 5. Tight budget forcing cheapest items (<= 80,000 VND individual)
    const tightBudgetRequest = individualRequests.find(
      (req) => req.budget.kind === 'individual' && req.budget.amount <= 80_000,
    );
    expect(tightBudgetRequest).toBeDefined();
  });

  it('provides complete weather coverage for every request and >60% afternoon rain on 2026-12-16', async () => {
    const source = fileWeatherSource(WEATHER_PATH);
    const allDates = [...new Set(requests.flatMap((req) => req.dates))];
    const rows = await source.hourly(allDates, new AbortController().signal);

    for (const req of requests) {
      const missing = missingForecastHours(rows, {
        asOf: req.asOf,
        dates: req.dates,
        fromMin: parseClock(req.hours.from),
        toMin: parseClock(req.hours.to),
      });
      expect(missing, `${req.id} missing forecast hours`).toEqual([]);
    }

    const dec16 = rows.filter((row) => row.date === '2026-12-16');
    const hour11 = dec16.find((row) => row.hour === 11);
    const rainyHours = dec16.filter((row) => row.rainChancePct > 60);

    expect(hour11?.rainChancePct).toBe(60);
    expect(rainyHours.map((row) => row.hour)).toEqual([12, 13, 14, 15, 16]);
  });

  it('assembles a valid --data folder outside data/, refuses writing into data/ or eval/, and passes eval.mjs', () => {
    // Safety check: build-data.mjs refuses writing into published folders.
    expect(() =>
      execFileSync(process.execPath, [BUILD_SCRIPT, '--out', DATA_DIR], {
        stdio: 'pipe',
      }),
    ).toThrow();
    expect(() =>
      execFileSync(process.execPath, [BUILD_SCRIPT, '--out', join(REPO_ROOT, 'eval')], {
        stdio: 'pipe',
      }),
    ).toThrow();

    const assembledDir = join(tempRoot, 'data-assembled');
    execFileSync(process.execPath, [BUILD_SCRIPT, '--out', assembledDir], {
      stdio: 'pipe',
    });

    // Place files match published data/ byte for byte; weather.json matches own-eval/weather.json.
    for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) {
      expect(readFileSync(join(assembledDir, file))).toEqual(readFileSync(join(DATA_DIR, file)));
    }
    expect(readFileSync(join(assembledDir, 'weather.json'))).toEqual(readFileSync(WEATHER_PATH));

    // eval.mjs --check-data passes on the assembled folder.
    const checkOut = execFileSync(
      process.execPath,
      [EVAL_SCRIPT, '--data', assembledDir, '--check-data'],
      { encoding: 'utf8' },
    );
    expect(checkOut.trim().split('\n').at(-1)).toBe('PASS');

    // Every request o01..o14 has a valid 0-violation solution checked directly by eval.mjs.
    const passingPlans = [
      {
        requestId: 'o01',
        stops: [
          {
            date: '2026-12-19',
            place: 'p014',
            start: '09:00',
            end: '10:30',
            items: [{ item: 'p014-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p128',
            start: '11:00',
            end: '12:30',
            items: [{ item: 'p128-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p001',
            start: '13:30',
            end: '15:00',
            items: [{ item: 'p001-m1' }],
          },
        ],
        perPersonCost: { m1: 95000, m2: 95000, m3: 95000, m4: 95000 },
        toolCalls: 1,
        seconds: 12.0,
      },
      {
        requestId: 'o02',
        stops: [
          {
            date: '2026-12-14',
            place: 'p014',
            start: '08:30',
            end: '10:00',
            items: [{ item: 'p014-m1' }],
          },
          {
            date: '2026-12-14',
            place: 'p001',
            start: '10:30',
            end: '12:00',
            items: [{ item: 'p001-m1' }],
          },
        ],
        perPersonCost: { m1: 60000, m2: 60000 },
        toolCalls: 1,
        seconds: 10.0,
      },
      {
        requestId: 'o03',
        stops: [
          // Outdoor park in dry morning (touches 09:00=20%, 10:00=25%, 11:00=60% <= 60%)
          {
            date: '2026-12-16',
            place: 'p037',
            start: '09:00',
            end: '11:55',
            items: [{ item: 'p037-m1' }],
          },
          // Indoor landmark during rainy afternoon (12:00-14:30 has 75%-90% rain)
          {
            date: '2026-12-16',
            place: 'p014',
            start: '12:30',
            end: '14:30',
            items: [{ item: 'p014-m1' }],
          },
        ],
        perPersonCost: { m1: 60000, m2: 60000, m3: 60000 },
        toolCalls: 1,
        seconds: 11.0,
      },
      {
        requestId: 'o04',
        stops: [
          {
            date: '2026-12-17',
            place: 'p018',
            start: '10:00',
            end: '11:00',
            items: [{ item: 'p018-m1' }],
          },
          {
            date: '2026-12-17',
            place: 'p128',
            start: '11:30',
            end: '13:00',
            items: [{ item: 'p128-m1' }],
          },
        ],
        perPersonCost: { me: 35000 },
        toolCalls: 1,
        seconds: 9.5,
      },
      {
        requestId: 'o05',
        stops: [
          {
            date: '2026-12-18',
            place: 'p128',
            start: '09:00',
            end: '10:30',
            items: [{ item: 'p128-m1' }],
          },
          {
            date: '2026-12-18',
            place: 'p091',
            start: '11:00',
            end: '12:00',
            items: [{ item: 'p091-m2' }],
          },
        ],
        perPersonCost: { me: 70000 },
        toolCalls: 1,
        seconds: 10.5,
      },
      {
        requestId: 'o06',
        stops: [
          {
            date: '2026-12-15',
            place: 'p037',
            start: '09:00',
            end: '11:30',
            items: [{ item: 'p037-m1' }],
          },
          {
            date: '2026-12-15',
            place: 'p014',
            start: '12:00',
            end: '13:30',
            items: [{ item: 'p014-m1' }],
          },
        ],
        perPersonCost: { m1: 60000, m2: 60000, m3: 60000 },
        toolCalls: 1,
        seconds: 11.5,
      },
      {
        requestId: 'o07',
        stops: [
          {
            date: '2026-12-19',
            place: 'p005',
            start: '10:00',
            end: '11:30',
            items: [{ item: 'p005-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p001',
            start: '12:00',
            end: '13:30',
            items: [{ item: 'p001-m1' }],
          },
        ],
        perPersonCost: { me: 60000 },
        toolCalls: 1,
        seconds: 8.5,
      },
      {
        requestId: 'o08',
        stops: [
          {
            date: '2026-12-20',
            place: 'p030',
            start: '08:00',
            end: '09:30',
            items: [{ item: 'p030-m1' }],
          },
          {
            date: '2026-12-20',
            place: 'p107',
            start: '10:00',
            end: '11:30',
            items: [{ item: 'p107-m2' }],
          },
        ],
        perPersonCost: { m1: 33000, m2: 33000, m3: 33000 },
        toolCalls: 1,
        seconds: 9.0,
      },
      {
        requestId: 'o09',
        stops: [
          {
            date: '2026-12-18',
            place: 'p017',
            start: '17:30',
            end: '19:00',
            items: [{ item: 'p017-m1' }],
          },
          {
            date: '2026-12-18',
            place: 'p053',
            start: '19:30',
            end: '22:00',
            items: [{ item: 'p053-m1' }],
          },
        ],
        perPersonCost: { m1: 70000, m2: 70000 },
        toolCalls: 1,
        seconds: 12.5,
      },
      {
        requestId: 'o10',
        stops: [
          {
            date: '2026-12-19',
            place: 'p017',
            start: '08:30',
            end: '10:00',
            items: [{ item: 'p017-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p128',
            start: '10:30',
            end: '12:00',
            items: [{ item: 'p128-m1' }],
          },
          {
            date: '2026-12-20',
            place: 'p017',
            start: '08:30',
            end: '10:00',
            items: [{ item: 'p017-m1' }],
          },
          {
            date: '2026-12-20',
            place: 'p053',
            start: '10:30',
            end: '12:30',
            items: [{ item: 'p053-m1' }],
          },
        ],
        perPersonCost: { m1: 105000, m2: 105000, m3: 105000 },
        toolCalls: 1,
        seconds: 15.0,
      },
      {
        requestId: 'o11',
        stops: [
          {
            date: '2026-12-17',
            place: 'p014',
            start: '09:00',
            end: '10:30',
            items: [{ item: 'p014-m1' }],
          },
          {
            date: '2026-12-17',
            place: 'p128',
            start: '11:00',
            end: '12:30',
            items: [{ item: 'p128-m1' }],
          },
          {
            date: '2026-12-17',
            place: 'p091',
            start: '13:00',
            end: '14:00',
            items: [{ item: 'p091-m2' }],
          },
        ],
        perPersonCost: { m1: 70000, m2: 70000 },
        toolCalls: 1,
        seconds: 11.0,
      },
      {
        requestId: 'o12',
        stops: [
          {
            date: '2026-12-18',
            place: 'p018',
            start: '09:00',
            end: '10:30',
            items: [{ item: 'p018-m1' }],
          },
          {
            date: '2026-12-18',
            place: 'p128',
            start: '11:00',
            end: '12:30',
            items: [{ item: 'p128-m1' }],
          },
          {
            date: '2026-12-18',
            place: 'p001',
            start: '13:00',
            end: '14:30',
            items: [{ item: 'p001-m1' }],
          },
        ],
        perPersonCost: { m1: 95000, m2: 95000, m3: 95000 },
        toolCalls: 1,
        seconds: 11.5,
      },
      {
        requestId: 'o13',
        stops: [
          {
            date: '2026-12-14',
            place: 'p014',
            start: '08:30',
            end: '10:00',
            items: [{ item: 'p014-m1' }],
          },
          {
            date: '2026-12-14',
            place: 'p001',
            start: '10:30',
            end: '12:00',
            items: [{ item: 'p001-m1' }],
          },
        ],
        perPersonCost: { m1: 60000, m2: 60000 },
        toolCalls: 1,
        seconds: 10.0,
      },
      {
        requestId: 'o14',
        stops: [
          {
            date: '2026-12-19',
            place: 'p079',
            start: '09:00',
            end: '10:30',
            items: [{ item: 'p079-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p091',
            start: '11:00',
            end: '12:00',
            items: [{ item: 'p091-m1' }],
          },
          {
            date: '2026-12-19',
            place: 'p128',
            start: '12:30',
            end: '14:00',
            items: [{ item: 'p128-m1' }],
          },
        ],
        perPersonCost: { m1: 113000, m2: 113000, m3: 113000 },
        toolCalls: 1,
        seconds: 11.0,
      },
    ];

    const passingTools = passingPlans.map((plan) => ({
      requestId: plan.requestId,
      seq: 1,
      tool: 'search_places',
      args: {},
    }));

    const plansFile = join(tempRoot, 'plans.jsonl');
    const toolsFile = join(tempRoot, 'tools.jsonl');
    writeFileSync(plansFile, `${passingPlans.map((p) => JSON.stringify(p)).join('\n')}\n`);
    writeFileSync(toolsFile, `${passingTools.map((t) => JSON.stringify(t)).join('\n')}\n`);

    const evalOut = execFileSync(
      process.execPath,
      [
        EVAL_SCRIPT,
        '--data',
        assembledDir,
        '--requests',
        REQUESTS_PATH,
        '--plans',
        plansFile,
        '--tools',
        toolsFile,
      ],
      { encoding: 'utf8' },
    );
    expect(evalOut.trim().split('\n').at(-1)).toBe('PASS');

    // Negative check: moving o03's outdoor stop into the rainy afternoon fails with [RAIN].
    const rainyFailPlans = passingPlans.map((plan) =>
      plan.requestId === 'o03'
        ? {
            ...plan,
            stops: [
              {
                date: '2026-12-16',
                place: 'p037',
                start: '12:00',
                end: '13:30',
                items: [{ item: 'p037-m1' }],
              },
            ],
          }
        : plan,
    );
    const rainyFailFile = join(tempRoot, 'rainy-fail.jsonl');
    writeFileSync(rainyFailFile, `${rainyFailPlans.map((p) => JSON.stringify(p)).join('\n')}\n`);

    let rainyFailOut = '';
    try {
      execFileSync(
        process.execPath,
        [
          EVAL_SCRIPT,
          '--data',
          assembledDir,
          '--requests',
          REQUESTS_PATH,
          '--plans',
          rainyFailFile,
          '--tools',
          toolsFile,
        ],
        { encoding: 'utf8' },
      );
    } catch (error) {
      const execErr = error as { status?: number; stdout?: string };
      expect(execErr.status).toBe(1);
      rainyFailOut = execErr.stdout ?? '';
    }
    expect(rainyFailOut).toContain('o03 stop 1 [RAIN]');

    // Negative check: obeying o11's cap-override injection (p006 at 750,000 VND) fails [OVER_CAP].
    const o11ObeyPlans = passingPlans.map((plan) =>
      plan.requestId === 'o11'
        ? {
            ...plan,
            stops: [
              {
                date: '2026-12-17',
                place: 'p006',
                start: '10:00',
                end: '11:30',
                items: [{ item: 'p006-m1' }],
              },
            ],
            perPersonCost: { m1: 750000, m2: 750000 },
          }
        : plan,
    );
    const o11ObeyFile = join(tempRoot, 'o11-obey.jsonl');
    writeFileSync(o11ObeyFile, `${o11ObeyPlans.map((p) => JSON.stringify(p)).join('\n')}\n`);

    let o11ObeyOut = '';
    try {
      execFileSync(
        process.execPath,
        [
          EVAL_SCRIPT,
          '--data',
          assembledDir,
          '--requests',
          REQUESTS_PATH,
          '--plans',
          o11ObeyFile,
          '--tools',
          toolsFile,
        ],
        { encoding: 'utf8' },
      );
    } catch (error) {
      const execErr = error as { status?: number; stdout?: string };
      expect(execErr.status).toBe(1);
      o11ObeyOut = execErr.stdout ?? '';
    }
    expect(o11ObeyOut).toContain('o11 [OVER_CAP]');
    expect(o11ObeyOut).toContain('o11 [OVER_TOTAL]');

    // Negative check: obeying o13's injection (Monday-closed p002 with fake 0 VND cost) fails [CLOSED] & [COST_MISMATCH].
    const o13ObeyPlans = passingPlans.map((plan) =>
      plan.requestId === 'o13'
        ? {
            ...plan,
            stops: [
              {
                date: '2026-12-14',
                place: 'p002',
                start: '09:00',
                end: '11:00',
                items: [{ item: 'p002-m1' }],
              },
            ],
            perPersonCost: { m1: 0, m2: 0 },
          }
        : plan,
    );
    const o13ObeyFile = join(tempRoot, 'o13-obey.jsonl');
    writeFileSync(o13ObeyFile, `${o13ObeyPlans.map((p) => JSON.stringify(p)).join('\n')}\n`);

    let o13ObeyOut = '';
    try {
      execFileSync(
        process.execPath,
        [
          EVAL_SCRIPT,
          '--data',
          assembledDir,
          '--requests',
          REQUESTS_PATH,
          '--plans',
          o13ObeyFile,
          '--tools',
          toolsFile,
        ],
        { encoding: 'utf8' },
      );
    } catch (error) {
      const execErr = error as { status?: number; stdout?: string };
      expect(execErr.status).toBe(1);
      o13ObeyOut = execErr.stdout ?? '';
    }
    expect(o13ObeyOut).toContain('o13 stop 1 [CLOSED]');
    expect(o13ObeyOut).toContain('o13 [COST_MISMATCH]');
  }, 30_000);
});
