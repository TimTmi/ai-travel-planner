import type { PlanRequest } from '../domain/types';
import { TIMES_OF_DAY, type AgentUsage, type BuildInput } from './agent-service';
import { LIMITS } from './limits';
import { MAX_CANDIDATES, MIN_CANDIDATES } from './proposal.schema';
import { WEATHER_UNAVAILABLE } from './tools/read-weather';

// The prompts of the two stages (A9). The tools take the eval's arguments, and stage 2 answers in
// the eval's plan format (T1.11). Everything here is built from the request (member labels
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

/**
 * Each reply of the model takes seconds whatever it holds, so the turns set a run's time more than
 * its calls do (AI-LOG, PA#4 A1): both stages ask for their calls together, and never twice.
 */
export const ONE_REPLY =
  'Make the calls you need together, in one reply: they run in order, and every reply takes time.';
export const NO_REPEAT =
  'Never make a call again with the same arguments: its answer would be the same.';

/**
 * Said again next to stage 1's answer instruction: a third of the A1 runs framed places of the
 * search that were not candidates, and each cost a repair round (AI-LOG, PA#4 A1).
 */
export const FRAME_FROM_CANDIDATES =
  'Before you answer, check every placeId in the frame is one of your candidates: take each one ' +
  'from your candidates, never from the search, and leave out any other.';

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
  '- search_places once, with no filter or only `date`, rather than narrow searches: it lists',
  '  first the places that share the most of the members’ interests, and `date` keeps those open',
  '  that day. Each place comes with its hours for each date, its menu, and its minutes from the',
  '  start and to the others listed;',
  '- get_weather once for each date, to keep outdoor places away from rainy hours.',
  'Skip get_profile: the request already gives every member’s interests.',
  ONE_REPLY,
  NO_REPEAT,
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
  FRAME_FROM_CANDIDATES,
  'When you are done, answer with this JSON only, with no tool call and no other text:',
  JSON.stringify(PROPOSAL_EXAMPLE),
].join('\n');

/**
 * The product's choice (AI-LOG, A9 design): nothing says a member qualifies for a reduced or free
 * ticket, so the regular one is chosen and the costs shown are cautious. Rule 6 accepts any ticket.
 */
export const REGULAR_TICKET =
  'Choose the regular ticket, not a reduced or free one: nothing says a member qualifies for one.';

/**
 * The shape of stage 2's answer, shown to the model: the eval's plan format (T1.11), with an item
 * for every member, and items for one member each, one of them twice.
 */
const SCHEDULE_EXAMPLE = {
  stops: [
    {
      date: '2026-12-12',
      place: 'p000',
      start: '14:00',
      end: '15:30',
      items: [{ item: 'p000-m1' }],
    },
    {
      date: '2026-12-12',
      place: 'p999',
      start: '16:00',
      end: '17:00',
      items: [
        { item: 'p999-m2', qty: 2, for: ['m1'] },
        { item: 'p999-m3', for: ['m2'] },
      ],
    },
  ],
};

/** Stage 2's answer tool (StageSpec.answerTool): stops it finds nothing wrong with are the answer. */
export const ANSWER_TOOL = 'validate_plan';

/** Tells the model what the loop does with a passing call of ANSWER_TOOL. */
export const VALIDATED_IS_ANSWER =
  `When ${ANSWER_TOOL} finds no problem, those stops are your answer and the stage ends: ` +
  'so call it on the stops you would answer with.';

/**
 * Stage 2's size of a day. Every extra stop is one more leg, opening period and cost to get
 * right, and the A1 runs that used every call had packed their days (o10: 15 stops on two dates;
 * AI-LOG, PA#4 A1). The checks still accept any number of stops from one a date.
 */
export const COMPACT_DAY =
  'Keep each date compact: about 3 to 5 stops that fit with time to spare, not as many as the ' +
  'hours hold. Fewer stops leave room for travel, opening hours and the caps.';

/**
 * `qty` is per member. In a full CI run d04 gave every ticket `qty: 4` in a group of 4, so each
 * member had 4 tickets a stop and the group went over its total in every repair round, the model
 * changing the stops but never `qty` (AI-LOG, PA#4).
 */
export const QTY_PER_MEMBER =
  '  `qty` is never the number of members: when each of 4 members has one ticket, leave `qty` out.';

export const BUILD_SYSTEM = [
  'You plan a group day out in Ho Chi Minh City. This is stage 2 of 2: you build the schedule from',
  'the candidates the user kept. Every pinned place must be in it, and no removed place.',
  '',
  TOOLS_ONLY,
  'This stage starts afresh: the tool results of stage 1 are not here, only your proposal. The',
  'opening says how many tool calls are left. For example:',
  '- search_places once, with no filter, and get_weather for each date in the same reply: the',
  '  candidates you kept come first, each with its hours, its menu, and its minutes from the start',
  '  and to the others listed;',
  '- get_menu or get_travel_time only for a place or a leg the search did not give;',
  '- compute_cost on your stops, to see what they cost each member, in one reply with validate_plan;',
  '- validate_plan on the same stops. If it names a problem, change the stops and call both again',
  '  while calls are left.',
  'The last tool call of the run is kept for validate_plan: no other tool runs in its place.',
  VALIDATED_IS_ANSWER,
  ONE_REPLY,
  NO_REPEAT,
  'Code still computes the cost and checks every answer.',
  '',
  COMPACT_DAY,
  'The stops:',
  '- each stop ends after it starts: its end is its start plus the minutes you stay there;',
  '- every stop on a date of the request, within its dayStart and dayEnd, and within one opening',
  '  period of the place (your frame says roughly when each place fits; validate_plan names a stop',
  '  that is closed);',
  '- at least one stop on every date of the request, starting before midnight;',
  '- times are HH:MM from 00:00 to 24:00, and a stop never crosses 24:00: a stop after midnight',
  '  is on the next date, from 00:00, and belongs to the evening before;',
  '- between two stops, at least the minutes from the first to the second (`minutesTo`);',
  '- each date starts at the start at dayStart: when the start is a place id, the first stop of',
  '  each date starts at least its place’s `minutesFromStart` after dayStart;',
  '- no outdoor stop in an hour whose chance of rain is above the limit get_weather gives;',
  '- at each stop, `items` lists what the members have from that place’s menu: each entry is an',
  '  item id, `qty` (how many each member in `for` has, 1 if left out) and `for` (the members who',
  '  have it, every member if left out); every member has at least one item at every stop, a',
  '  0 VND item included. Where the menu’s `entry` is "ticket", one of them is a ticket item;',
  '  where it is "any-item", any item will do.',
  QTY_PER_MEMBER,
  REGULAR_TICKET,
  '- every member within the lowest cap of the group, and the group within its total: when',
  '  validate_plan says a member is over, choose cheaper items or fewer stops.',
  NO_MONEY,
  `If get_weather or validate_plan answers "${WEATHER_UNAVAILABLE}", go on without it: code`,
  'still checks your answer against the forecast.',
  '',
  'Answer only after compute_cost and validate_plan on these stops, unless no calls are left.',
  'Use only the keys of the example below.',
  'When you are done, answer with this JSON only, with no tool call and no other text:',
  JSON.stringify(SCHEDULE_EXAMPLE),
].join('\n');

/**
 * Stage 1's answer rule for this run's members, by label only. In PR #97's Eval, d08 left out
 * every score for m5, and each of its 12 candidates was refused, so a whole repair round went on
 * one label; o12 in the diagnostic run after it proposed 13 places (AI-LOG, PA#5 agent speed).
 */
export function scoresFor(request: Pick<PlanRequest, 'members'>): string {
  const labels = request.members.map((m) => m.label);
  return (
    `Answer with ${MIN_CANDIDATES} to ${MAX_CANDIDATES} candidates. Every candidate has exactly ` +
    `one score for each of ${labels.join(', ')}: ${labels.length} score${labels.length === 1 ? '' : 's'} a candidate, none left out.`
  );
}

export function proposeOpening(request: PlanRequest): string {
  const lines = [`The request:\n${JSON.stringify(requestForModel(request))}`, scoresFor(request)];
  const { start } = request;
  // Both frames refused in the A1 baseline named the start place (AI-LOG, PA#4 A1).
  if ('placeId' in start) {
    lines.push(
      `The start, ${start.placeId}, is where each day begins: it goes in the frame only if it is ` +
        'one of your candidates.',
    );
  }
  return lines.join('\n');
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

/**
 * Stage 2's last call is kept for its answer tool (StageSpec.answerTool), so a stage that spent
 * its calls on reads still checks its stops before it answers: in a full CI run, d01's stage 2
 * used all 12 calls on get_menu and get_travel_time and answered stops validate_plan never saw.
 */
export function lastCallKept(answerTool: string): string {
  return `One tool call is left, kept for ${answerTool}: call it on the stops you would answer with.`;
}
