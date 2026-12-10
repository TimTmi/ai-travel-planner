import type { PlanRequest } from '../domain/types';
import type { BuildInput } from './agent-service';

// Placeholder prompts: A9 writes the real ones after the smoke run. Everything here is built from
// the request (member labels m1, m2, …, their caps and interests, dates, hours, the start) and the
// model's own stage-1 answer: never a name, an email or an account id. Each field is copied by
// name, so whatever else the objects carry (a database row's ids, a member's email) never reaches
// the model. Place data reaches the model only through the tools. The run log stores every message
// sent (AgentTrace.prompts).

export const PROPOSE_SYSTEM = [
  'You help a group plan a day out in Ho Chi Minh City. Members are labelled m1, m2, and so on.',
  'Use the tools to find places that suit the members. Propose 8 to 12 candidate places that can be',
  'scheduled, score each from 0 to 10 for every member with one sentence of reasoning based only on',
  'what the tools returned, and sketch the frame of the day.',
  'When you are done, answer with JSON only, and no tool call:',
  '{"candidates":[{"placeId":"p001","scores":[{"member":"m1","score":8,"reason":"..."}]}],',
  '"frame":[{"date":"YYYY-MM-DD","timeOfDay":"morning","placeIds":["p001"]}]}',
  'timeOfDay is one of morning, midday, afternoon, evening, night.',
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
