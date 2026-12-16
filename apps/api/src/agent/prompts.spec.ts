import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from '../domain/clock';
import { parsePlanStops, planStopsSchema } from '../domain/plan-stops.schema';
import { CATEGORIES, INTERESTS, type PlanRequest } from '../domain/types';
import { TIMES_OF_DAY } from './agent-service';
import { LIMITS } from './limits';
import { MAX_CANDIDATES, MIN_CANDIDATES, proposalSchema } from './proposal.schema';
import {
  ANSWER_TOOL,
  BUILD_SYSTEM,
  NO_MONEY,
  PROPOSE_SYSTEM,
  PROPOSE_TOOL_CALLS,
  REGULAR_TICKET,
  TOOLS_ONLY,
  VALIDATED_IS_ANSWER,
  buildOpening,
} from './prompts';
import { agentTools } from './tools';
import { WEATHER_UNAVAILABLE } from './tools/read-weather';

// What the prompts must hold, checked by structure rather than wording: the JSON shape each one
// shows passes the schema the answer is checked with, every tool it names exists, and its numbers
// come from the constants code enforces. The fixed-rule sentences are the exception, pinned word
// for word, so changing one takes a visible test edit.

const TOOL_NAMES = agentTools({
  catalog: fixtureCatalog(),
  weather: { hourly: () => Promise.resolve([]), holidays: () => [] },
}).map((t) => t.name);

/** The one line of the prompt that is a JSON object: the shape of the answer it shows. */
function example(prompt: string): unknown {
  const lines = prompt.split('\n').filter((line) => line.startsWith('{'));
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]!);
}

/** Every snake_case word that is not an interest or a category: the tools the prompt names. */
function toolsNamed(prompt: string): string[] {
  const others = new Set<string>([...INTERESTS, ...CATEGORIES]);
  const words = prompt.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
  return [...new Set(words)].filter((w) => !others.has(w));
}

/** The first word of each line of the plan of calls, the list after "For example:". */
function planOfCalls(prompt: string): string[] {
  const lines = prompt.split('\n');
  const start = lines.findIndex((line) => line.toLowerCase().endsWith('for example:'));
  expect(start).toBeGreaterThanOrEqual(0);
  const plan: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('- ')) plan.push(line.slice(2).split(/[\s,;.]/)[0]!);
    else if (!line.startsWith('  ')) break;
  }
  return plan;
}

describe('the fixed-rule sentences', () => {
  it('say place data comes only from the tools, no amount of money, and the regular ticket', () => {
    expect(TOOLS_ONLY).toBe(
      'The tools are the only source of place data: use what they return and nothing else you know.',
    );
    expect(NO_MONEY).toBe(
      'Never state an amount of money, such as a price, a cost, a cap or a total: code computes every cost.',
    );
    expect(REGULAR_TICKET).toBe(
      'Choose the regular ticket, not a reduced or free one: nothing says a member qualifies for one.',
    );
  });
});

describe('PROPOSE_SYSTEM', () => {
  it('shows an answer that passes the proposal schema', () => {
    expect(proposalSchema.safeParse(example(PROPOSE_SYSTEM)).success).toBe(true);
  });

  it('states the fixed rules: place data only from the tools, and no money', () => {
    expect(PROPOSE_SYSTEM.split('\n')).toEqual(expect.arrayContaining([TOOLS_ONLY, NO_MONEY]));
  });

  it('names only tools that exist, search_places among them', () => {
    const named = toolsNamed(PROPOSE_SYSTEM);
    expect(named).toContain('search_places');
    expect(named.filter((name) => !TOOL_NAMES.includes(name))).toEqual([]);
    expect(planOfCalls(PROPOSE_SYSTEM).length).toBeGreaterThan(0);
    expect(planOfCalls(PROPOSE_SYSTEM).filter((name) => !TOOL_NAMES.includes(name))).toEqual([]);
  });

  it('asks for as many candidates as the check accepts, in every time of day it accepts', () => {
    expect(PROPOSE_SYSTEM).toContain(`${MIN_CANDIDATES} to ${MAX_CANDIDATES} places`);
    expect(PROPOSE_SYSTEM).toContain(TIMES_OF_DAY.join(', '));
  });

  it('states the run’s limit of tool calls, and leaves stage 2 most of it', () => {
    expect(PROPOSE_SYSTEM).toContain(`${LIMITS.toolCalls} tool calls`);
    expect(PROPOSE_SYSTEM).toContain(`at most ${PROPOSE_TOOL_CALLS}`);
    expect(PROPOSE_TOOL_CALLS).toBeLessThan(LIMITS.toolCalls / 2);
  });
});

describe('BUILD_SYSTEM', () => {
  it('shows an answer in the eval’s plan format: an item for everyone, and items for one member', () => {
    const shown = example(BUILD_SYSTEM);
    const parsed = planStopsSchema.parse(shown);
    const entries = parsed.stops.flatMap((s) => s.items);
    expect(entries.some((e) => e.for === undefined)).toBe(true);
    expect(entries.some((e) => e.for?.length === 1)).toBe(true);
    expect(entries.some((e) => e.qty !== undefined)).toBe(true);
    // Its member labels are the ones the model sees: it maps for a run of m1 and m2.
    const request: PlanRequest = {
      dates: [...new Set(parsed.stops.map((s) => s.date))],
      dayStart: '08:00',
      dayEnd: '24:00',
      start: { placeId: 'p000' },
      groupTotalVnd: 1_000_000,
      members: [
        { label: 'm1', capVnd: null, interests: [] },
        { label: 'm2', capVnd: null, interests: [] },
      ],
    };
    expect(parsePlanStops(shown, request).ok).toBe(true);
  });

  it('writes no time past 24:00, and says a stop never crosses it', () => {
    const times = BUILD_SYSTEM.match(/\b\d\d:\d\d\b/g) ?? [];
    expect(times.length).toBeGreaterThan(0);
    expect(times.filter((t) => parseClock(t) > 24 * 60)).toEqual([]);
    expect(BUILD_SYSTEM).toMatch(/never crosses\s+24:00/);
  });

  it('names no argument of the old tools', () => {
    for (const prompt of [PROPOSE_SYSTEM, BUILD_SYSTEM]) expect(prompt).not.toContain('openDuring');
    expect(BUILD_SYSTEM).not.toContain('placeId');
  });

  it('states the fixed rules and the regular ticket', () => {
    expect(BUILD_SYSTEM.split('\n')).toEqual(
      expect.arrayContaining([TOOLS_ONLY, NO_MONEY, REGULAR_TICKET]),
    );
  });

  it('asks for an item for every member at every stop, never that items are optional (rule 7)', () => {
    expect(BUILD_SYSTEM).toMatch(/every member has at least\s+one item at every stop/);
    expect(BUILD_SYSTEM).not.toMatch(/"none"|up to the members/);
  });

  it('names only tools that exist, the ones a schedule needs among them', () => {
    const named = toolsNamed(BUILD_SYSTEM);
    expect(named).toEqual(
      expect.arrayContaining([
        'search_places',
        'get_menu',
        'get_travel_time',
        'get_weather',
        'validate_plan',
      ]),
    );
    expect(named.filter((name) => !TOOL_NAMES.includes(name))).toEqual([]);
    expect(planOfCalls(BUILD_SYSTEM).length).toBeGreaterThan(0);
    expect(planOfCalls(BUILD_SYSTEM).filter((name) => !TOOL_NAMES.includes(name))).toEqual([]);
  });

  it('starts with one search, which gives the kept candidates’ menus and minutes', () => {
    expect(planOfCalls(BUILD_SYSTEM)[0]).toBe('search_places');
  });

  it('asks for compute_cost, then validate_plan, before the answer (brief §3 step 5)', () => {
    const plan = planOfCalls(BUILD_SYSTEM);
    expect(plan).toContain('compute_cost');
    expect(plan.indexOf('compute_cost')).toBeLessThan(plan.indexOf('validate_plan'));
    expect(BUILD_SYSTEM).not.toMatch(/optional/i);
  });

  it('says stops the answer tool finds nothing wrong with end the stage, as the loop does', () => {
    expect(TOOL_NAMES).toContain(ANSWER_TOOL);
    expect(VALIDATED_IS_ANSWER).toContain(ANSWER_TOOL);
    expect(BUILD_SYSTEM).toContain(VALIDATED_IS_ANSWER);
  });

  it('repeats both checks next to the answer instruction, since a run answered without them', () => {
    const lines = BUILD_SYSTEM.split('\n');
    const answerAt = lines.findIndex((line) => line.startsWith('When you are done, answer'));
    const near = lines.slice(answerAt - 2, answerAt);
    expect(near.some((l) => l.includes('compute_cost') && l.includes('validate_plan'))).toBe(true);
  });

  it('mentions the menus’ `entry` and quotes the weather tools’ failure text (their meaning is wording, not tested)', () => {
    expect(BUILD_SYSTEM).toContain('`entry`');
    expect(BUILD_SYSTEM).toContain(`"${WEATHER_UNAVAILABLE}"`);
  });
});

describe('buildOpening', () => {
  const request: PlanRequest = {
    dates: ['2027-01-01'],
    dayStart: '13:00',
    dayEnd: '22:00',
    start: { placeId: 'p016' },
    groupTotalVnd: 1_000_000,
    members: [{ label: 'm1', capVnd: 350_000, interests: ['history'] }],
  };
  const opening = (toolCalls: number) =>
    buildOpening({
      request,
      proposal: {
        candidates: [],
        frame: [],
        usage: { toolCalls, repairRounds: 0, elapsedMs: 0, inputTokens: 0, outputTokens: 0 },
      },
      pins: [],
      removals: [],
    }).split('\n');

  it('says how many of the run’s tool calls stage 1 left', () => {
    expect(opening(0)).toContain(`Tool calls left: ${LIMITS.toolCalls}`);
    expect(opening(5)).toContain(`Tool calls left: ${LIMITS.toolCalls - 5}`);
    expect(opening(LIMITS.toolCalls)).toContain('Tool calls left: 0');
    expect(opening(LIMITS.toolCalls + 1)).toContain('Tool calls left: 0');
  });
});
