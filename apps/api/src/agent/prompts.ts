import type { PlanRequest } from '../domain/types';
import { TIMES_OF_DAY, type BuildInput } from './agent-service';
import { LIMITS } from './limits';
import { MAX_CANDIDATES, MIN_CANDIDATES } from './proposal.schema';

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
export const NO_MONEY = 'Never state a price, a cost or a total: code computes every cost.';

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
  '- search_places with openDuring set to the hours of the day, and the members’ interests, rather',
  '  than many narrow searches;',
  '- get_weather once, to keep outdoor places away from rainy hours.',
  '',
  `Propose ${MIN_CANDIDATES} to ${MAX_CANDIDATES} places from the search results. Score each from 0 to 10 for every member,`,
  'by how well it suits that member’s interests, with one sentence of reasoning based only on what',
  'the tools returned (category, interests, hours, indoor or outdoor, price level).',
  NO_MONEY,
  'Then sketch the frame of the day: for each date and time of day, the candidates that fit there.',
  `timeOfDay is one of ${TIMES_OF_DAY.join(', ')}.`,
  '',
  'When you are done, answer with this JSON only, with no tool call and no other text:',
  JSON.stringify(PROPOSAL_EXAMPLE),
].join('\n');

export const BUILD_SYSTEM = [
  'You build the schedule of a group day out in Ho Chi Minh City from the candidates the members kept.',
  'Every pinned place must be in the schedule and no removed place may be. Stay within the dates and',
  'the hours of the request, the opening hours, the travel times between stops and the budgets.',
  'At a ticketed place, choose a ticket item for every member.',
  'Code computes the cost and checks every answer you give, so compute_cost and validate_plan are',
  'optional. Never state a price or a total: list item ids only.',
  'When you are done, answer with JSON only, and no tool call:',
  '{"stops":[{"placeId":"p001","date":"YYYY-MM-DD","start":"09:00","end":"10:30","items":{"m1":["p001-m1"]}}]}',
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
  ].join('\n');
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
