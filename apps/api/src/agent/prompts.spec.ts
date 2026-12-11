import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import { parseClock } from '../domain/clock';
import { scheduleSchema } from '../domain/schedule.schema';
import { CATEGORIES, INTERESTS, type PlanRequest } from '../domain/types';
import { TIMES_OF_DAY } from './agent-service';
import { LIMITS } from './limits';
import { MAX_CANDIDATES, MIN_CANDIDATES, proposalSchema } from './proposal.schema';
import {
  BUILD_SYSTEM,
  NO_MONEY,
  PROPOSE_SYSTEM,
  PROPOSE_TOOL_CALLS,
  REGULAR_TICKET,
  TOOLS_ONLY,
  buildOpening,
} from './prompts';
import { agentTools } from './tools';
import { WEATHER_UNAVAILABLE } from './tools/read-weather';

// What the prompts must hold, checked by structure rather than wording: the JSON shape each one
// shows passes the schema the answer is checked with, every tool it names exists, and its numbers
// come from the constants code enforces.

const TOOL_NAMES = agentTools({
  catalog: fixtureCatalog(),
  weather: { hourly: () => Promise.resolve([]) },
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
  });

  it('asks for as many candidates as the check accepts, in every time of day it accepts', () => {
    expect(PROPOSE_SYSTEM).toContain(`${MIN_CANDIDATES} to ${MAX_CANDIDATES} places`);
    expect(PROPOSE_SYSTEM).toContain(TIMES_OF_DAY.join(', '));
  });

  it('states the run’s limit of tool calls, and leaves stage 2 most of it', () => {
    expect(PROPOSE_SYSTEM).toContain(`${LIMITS.toolCalls} tool calls`);
    expect(PROPOSE_SYSTEM).toContain(`at most ${PROPOSE_TOOL_CALLS}`);
    expect(PROPOSE_TOOL_CALLS).toBeLessThanOrEqual(LIMITS.toolCalls / 2);
  });
});

describe('BUILD_SYSTEM', () => {
  it('shows an answer that passes the schedule schema, with a stop past midnight on its evening', () => {
    const parsed = scheduleSchema.parse(example(BUILD_SYSTEM));
    const [first, ...rest] = parsed.stops;
    expect(rest.some((s) => s.date === first!.date && parseClock(s.end) > 24 * 60)).toBe(true);
  });

  it('states the fixed rules and the regular ticket', () => {
    expect(BUILD_SYSTEM.split('\n')).toEqual(
      expect.arrayContaining([TOOLS_ONLY, NO_MONEY, REGULAR_TICKET]),
    );
  });

  it('names only tools that exist, the ones a schedule needs among them', () => {
    const named = toolsNamed(BUILD_SYSTEM);
    expect(named).toEqual(
      expect.arrayContaining(['get_menu', 'get_travel_time', 'get_weather', 'validate_plan']),
    );
    expect(named.filter((name) => !TOOL_NAMES.includes(name))).toEqual([]);
  });

  it('names get_menu’s entry, and quotes the weather tools’ own failure', () => {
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
  });
});
