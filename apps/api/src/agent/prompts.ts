import type { PlanRequest } from '../domain/types';
import { TIMES_OF_DAY, type AgentUsage, type BuildInput } from './agent-service';
import { LIMITS } from './limits';
import { MAX_CANDIDATES, MIN_CANDIDATES } from './proposal.schema';
import { WEATHER_UNAVAILABLE } from './tools/read-weather';

// The prompts of the two stages (A9). Everything here is built from the request (member labels
// m1, m2, …, their caps and interests, dates, hours, the start) and the model's own stage-1 answer:
// never a name, an email or an account id. Each field is copied by name, so whatever else the
// objects carry (a database row's ids, a member's email) never reaches the model. Place data
// reaches the model only through the tools, whose descriptions say how to call them: the prompts
// give the plan of calls, not the arguments again. Code checks every answer and computes every
// cost, so no prompt asks the model for a number of money. The run log stores every message sent
// (AgentTrace.prompts).

/** Fixed rules (AGENTS.md) both prompts state: place data only from the tools, no money. */
export const TOOLS_ONLY =
  'The tools are the only source of place data: use what they return and nothing else you know.';
export const NO_MONEY =
  'Never state an amount of money, such as a price, a cost, a cap or a total: code computes every cost.';

/** The tool calls stage 1 is asked to keep to, so stage 2 has enough of the run's limit left. */
export const PROPOSE_TOOL_CALLS = 5;

/** The shape of stage 1's answer, shown to the model. A placeholder id, so it is never copied. */
const PROPOSAL_EXAMPLE = {
  candidates: [
    {
      placeId: 'p000',
      scores: [
        { member: 'm1', score: 8, reason: 'A history museum, and m1 likes history.' },
        { member: 'm2', score: 3, reason: 'No food or nightlife here, which m2 likes.' },
      ],
    },
  ],
  frame: [{ date: '2026-12-12', timeOfDay: 'afternoon', placeIds: ['p000'] }],
};

export const PROPOSE_SYSTEM = [
  'You plan a group day out in Ho Chi Minh City. This is stage 1 of 2: you choose candidate',
  'places and score them, the user keeps, pins or removes them, then stage 2 builds the schedule.',
  'Members are labelled m1, m2, and so on. The request gives their interests and caps, the dates,',
  'the hours of the day and the start.',
  '',
  TOOLS_ONLY,
  `The run has ${LIMITS.toolCalls} tool calls for both stages. Use at most ${PROPOSE_TOOL_CALLS} here, for example:`,
  '- get_profile once, for the places each member has already visited;',
  '- search_places with the members’ interests, rather than many narrow searches. Each place comes',
  '  with its hours for each date. Leave openDuring out: it keeps only places open for the whole',
  '  window you give, so the hours of the whole day would leave out most places;',
  '- get_weather once, to keep outdoor places away from rainy hours.',
  '',
  `Propose ${MIN_CANDIDATES} to ${MAX_CANDIDATES} places from the search results. Score each from 0 to 10 for every member,`,
  'by how well it suits that member’s interests, with one sentence of reasoning based only on what',
  'the tools returned (category, interests, hours, indoor or outdoor, price level).',
  NO_MONEY,
  'Then sketch the frame of the day: for each date and time of day, the candidates that fit there.',
  'The frame names only your candidates: the start is where the day begins, not a candidate unless',
  'you propose it.',
  `timeOfDay is one of ${TIMES_OF_DAY.join(', ')}.`,
  '',
  'Use only the keys of the example below: a note on hours or rain goes in the reason.',
  'When you are done, answer with this JSON only, with no tool call and no other text:',
  JSON.stringify(PROPOSAL_EXAMPLE),
].join('\n');

/**
 * The product's choice (AI-LOG, A9 design): nothing says a member qualifies for a reduced or free
 * ticket, so the regular one is chosen and the costs shown are cautious. Rule 6 accepts any ticket.
 */
export const REGULAR_TICKET =
  'Choose the regular ticket, not a reduced or free one: nothing says a member qualifies for one.';

/** The shape of stage 2's answer, shown to the model: a second stop running past midnight. */
const SCHEDULE_EXAMPLE = {
  stops: [
    {
      placeId: 'p000',
      date: '2026-12-12',
      start: '14:00',
      end: '15:30',
      items: { m1: ['p000-m1'], m2: ['p000-m1'] },
    },
    {
      placeId: 'p999',
      date: '2026-12-12',
      start: '23:30',
      end: '24:30',
      items: { m1: ['p999-m2'], m2: ['p999-m3'] },
    },
  ],
};

export const BUILD_SYSTEM = [
  'You plan a group day out in Ho Chi Minh City. This is stage 2 of 2: you build the schedule from',
  'the candidates the user kept. Every pinned place must be in it, and no removed place.',
  '',
  TOOLS_ONLY,
  'This stage starts afresh: the tool results of stage 1 are not here, only your proposal. The',
  'opening says how many tool calls are left. For example:',
  '- get_menu once, with every place you may schedule;',
  '- get_travel_time once, with the same places and the start, when it is a place id;',
  '- get_weather once, if you schedule an outdoor place;',
  '- compute_cost once on your schedule, to see what it costs each member;',
  '- validate_plan once on it before you answer. If it names a problem, fix the schedule and call',
  '  validate_plan again while calls are left.',
  'Code still computes the cost and checks every answer.',
  '',
  'The schedule:',
  '- every stop on a date of the request, within its dayStart and dayEnd, and within one opening',
  '  period of the place (your frame says roughly when each place fits; validate_plan names a stop',
  '  that is closed);',
  '- at least one stop on every date of the request that starts on it before 24:00; a stop from',
  '  24:00 is the next morning and does not count for either date;',
  '- times are HH:MM. A stop after midnight keeps the date of the evening it belongs to and runs',
  '  past 24:00 (24:30 is 00:30 the next morning), never the next date;',
  '- between two stops, at least the minutes get_travel_time gives from the first to the second;',
  '- each date starts at the start at dayStart: when the start is a place id, the first stop of',
  '  each date starts at least the minutes from the start to its place after dayStart;',
  '- no outdoor stop in an hour whose chance of rain is above the limit get_weather gives;',
  '- at each stop, the item ids each member has, from that place’s menu: every member has at least',
  '  one item at every stop, a 0 VND item included. Where get_menu’s `entry` is "ticket", one of',
  '  them is a ticket item; where it is "any-item", any item will do.',
  REGULAR_TICKET,
  '- every member within the lowest cap of the group, and the group within its total: when',
  '  validate_plan says a member is over, choose cheaper items or fewer stops.',
  NO_MONEY,
  `If get_weather or validate_plan answers "${WEATHER_UNAVAILABLE}", go on without it: code`,
  'still checks your answer against the forecast.',
  '',
  'Answer only after compute_cost and validate_plan on this schedule, unless no calls are left.',
  'Use only the keys of the example below.',
  'When you are done, answer with this JSON only, with no tool call and no other text:',
  JSON.stringify(SCHEDULE_EXAMPLE),
].join('\n');

export function proposeOpening(request: PlanRequest): string {
  return `The request:\n${JSON.stringify(requestForModel(request))}`;
}

export function buildOpening(input: BuildInput): string {
  const { request, proposal, pins, removals } = input;
  const answer = {
    candidates: proposal.candidates.map((c) => ({
      placeId: c.placeId,
      scores: c.scores.map((s) => ({ member: s.member, score: s.score, reason: s.reason })),
    })),
    frame: proposal.frame.map((f) => ({
      date: f.date,
      timeOfDay: f.timeOfDay,
      placeIds: f.placeIds,
    })),
  };
  return [
    `The request:\n${JSON.stringify(requestForModel(request))}`,
    `Your proposal:\n${JSON.stringify(answer)}`,
    `Pinned: ${JSON.stringify(pins)}`,
    `Removed: ${JSON.stringify(removals)}`,
    `Tool calls left: ${toolCallsLeft(proposal.usage)}`,
  ].join('\n');
}

/** What the run's limit leaves stage 2 after stage 1's calls. */
function toolCallsLeft(usage: Pick<AgentUsage, 'toolCalls'>): number {
  return Math.max(0, LIMITS.toolCalls - usage.toolCalls);
}

/**
 * The request as the model sees it, copied field by field, so nothing else a caller's object may
 * carry reaches a prompt. The run log stores the same copy (RunLogService.start).
 */
export function requestForModel(request: PlanRequest): PlanRequest {
  const { start } = request;
  return {
    dates: request.dates,
    dayStart: request.dayStart,
    dayEnd: request.dayEnd,
    start: 'placeId' in start ? { placeId: start.placeId } : { lat: start.lat, lon: start.lon },
    groupTotalVnd: request.groupTotalVnd,
    members: request.members.map((m) => ({
      label: m.label,
      capVnd: m.capVnd,
      interests: m.interests,
    })),
  };
}

export function repairNote(problems: readonly unknown[]): string {
  return `Your answer breaks these rules. Fix them and answer again:\n${JSON.stringify(problems)}`;
}

export const NO_TOOLS_LEFT = 'You have no tool calls left. Give your final answer now.';
