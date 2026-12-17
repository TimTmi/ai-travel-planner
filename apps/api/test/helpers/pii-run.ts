import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AgentFailure,
  type AgentSession,
  type Draft,
  type Proposal,
} from '../../src/agent/agent-service';
import { ModelAgentService } from '../../src/agent/model-agent.service';
import { agentTools } from '../../src/agent/tools';
import type { Interest, MemberBudget, MemberLabel, PlanRequest } from '../../src/domain/types';
import { ModelError, type ModelReply } from '../../src/model/model-client';
import type { MemberMapEntry } from '../../src/run-log/run-log.service';
import { fileWeatherSource } from '../../src/weather/file-weather-source';
import { FakeClock } from './fake-clock';
import { FakeModel } from './fake-model';
import { FIXTURE_DATA_DIR, fixtureCatalog } from './fixture';

// A whole run for the run log's no-PII check (A8): members with real-looking names and emails, run
// through ModelAgentService with FakeModel and the seven real tools over the fixture, as B7 would
// run it: stage 1, a stage 2 that fails with the model service, and its retry. The request is built
// carelessly on purpose: each member object still carries its user id, name and email, as a caller
// that spread a database row would. Nothing of it may reach the log.

interface Person {
  userId: string;
  name: string;
  email: string;
  capVnd: number | null;
  interests: Interest[];
}

/** People as the database and Supabase know them. Ids sort Le before Tran, so Le is m1. */
export const PEOPLE: readonly [Person, Person] = [
  {
    userId: '6f3b2c1d-8e4a-4b7c-9d2e-1a5f7c3e9b04',
    name: 'Trần Thị Bích Ngọc',
    email: 'bichngoc.tran92@gmail.com',
    capVnd: 1_500_000,
    interests: ['history', 'art'],
  },
  {
    userId: '2c9e4a7b-1d3f-4e8a-b6c5-0f2d8e7a1c39',
    name: 'Lê Hoàng Phúc',
    email: 'phuc.lehoang@outlook.com',
    capVnd: null,
    interests: ['food', 'street_food'],
  },
];

export const GROUP_ID = '9a4c2e8f-3b1d-4f7a-8c6e-5d0b2a9f1e73';
/** The person who starts the run: the session's userId. */
export const CREATOR = PEOPLE[0].userId;

/** What the model writes as a userId or a groupId: made up, never anyone's. */
export const MADE_UP_USER = 'not-a-real-member';
export const MADE_UP_GROUP = 'not-a-real-group';

/**
 * Everything that must never be in a stored prompt, argument, error, request or warning: the
 * people's ids, names, emails and email names, the group's id, and the run's id when it has one.
 */
export function secrets(runId?: string): string[] {
  return [
    ...PEOPLE.flatMap((p) => [p.userId, p.name, p.email, p.email.split('@')[0] ?? p.email]),
    GROUP_ID,
    ...(runId === undefined ? [] : [runId]),
  ];
}

const DATE = '2027-01-02'; // a Saturday covered by the fixture's weather file

export interface StageResult {
  stage: 'propose' | 'build';
  outcome: Proposal | Draft | AgentFailure;
}

export interface PiiRun {
  request: PlanRequest;
  memberMap: MemberMapEntry[];
  stages: StageResult[];
}

/** Members sorted by userId and labelled m1, m2, …, each still carrying its row (plan-runs.md §2). */
export function carelessRequest(): { request: PlanRequest; memberMap: MemberMapEntry[] } {
  const sorted = [...PEOPLE].sort((a, b) => a.userId.localeCompare(b.userId));
  const label = (i: number): MemberLabel => `m${i + 1}`;
  // Spread rows: the user id, name and email ride along, as a careless caller's would.
  const members: MemberBudget[] = sorted.map((person, i) => ({ ...person, label: label(i) }));
  return {
    request: {
      dates: [DATE],
      dayStart: '08:00',
      dayEnd: '21:00',
      start: { placeId: 'p001' },
      groupTotalVnd: 4_000_000,
      members,
    },
    memberMap: sorted.map((person, i) => ({ ...person, label: label(i) })),
  };
}

const PLACES = ['p001', 'p002', 'p016', 'p023', 'p037', 'p053', 'p098', 'p099', 'p128'];

function proposal(placeIds: string[]) {
  return {
    candidates: placeIds.map((placeId) => ({
      placeId,
      scores: (['m1', 'm2'] as const).map((member) => ({
        member,
        score: 6,
        reason: 'Matches the interests the tools returned.',
      })),
    })),
    frame: [{ date: DATE, timeOfDay: 'morning', placeIds: placeIds.slice(0, 2) }],
  };
}

/** A valid Saturday for m1 and m2 in the plan format, as in model-agent.service.spec.ts. */
const SCHEDULE = {
  stops: [
    {
      date: DATE,
      place: 'p001',
      start: '09:00',
      end: '11:00',
      items: [
        { item: 'p001-m1', for: ['m1'] },
        { item: 'p001-m3', for: ['m2'] },
      ],
    },
    {
      date: DATE,
      place: 'p128',
      start: '11:15',
      end: '12:00',
      items: [
        { item: 'p128-m1', for: ['m1'] },
        { item: 'p128-m3', for: ['m2'] },
      ],
    },
    {
      date: DATE,
      place: 'p098',
      start: '18:00',
      end: '19:30',
      items: [
        { item: 'p098-m3', for: ['m1'] },
        { item: 'p098-m4', for: ['m2'] },
      ],
    },
  ],
};

let callId = 0;
const usage = { inputTokens: 100, outputTokens: 10 };

function answer(value: unknown): ModelReply {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return { text, toolCalls: [], finishReason: 'stop', usage };
}

function toolCalls(...calls: [name: string, args: string][]): ModelReply {
  return {
    text: null,
    toolCalls: calls.map(([name, args]) => ({ id: `call-${++callId}`, name, arguments: args })),
    finishReason: 'tool_calls',
    usage,
  };
}

/** Runs the three stages for `runId`; the session is the creator's, as B7 builds it. */
export async function runWithPeople(runId: string): Promise<PiiRun> {
  const { request, memberMap } = carelessRequest();
  const model = new FakeModel([
    // Stage 1: the profile, a search, two calls with ids the model made up (refused), a proposal
    // with too few places (one repair round), then a good one.
    toolCalls(
      ['get_profile', '{"member":"m1"}'],
      ['search_places', '{}'],
      ['get_profile', JSON.stringify({ userId: MADE_UP_USER })],
      ['search_places', JSON.stringify({ groupId: MADE_UP_GROUP })],
    ),
    answer(proposal(PLACES.slice(0, 7))),
    answer(proposal(PLACES.slice(0, 8))),
    // Stage 2: a menu, then the model service fails.
    toolCalls(['get_menu', '{"place":"p001"}']),
    () => {
      throw new ModelError('http', 'HTTP 503', { status: 503 });
    },
    // Its retry: the weather, a schedule that fails the schema (blocked), then a check of a good
    // one, which ends the stage with it.
    toolCalls(['get_weather', JSON.stringify({ date: DATE })]),
    answer('{"stops":"none"}'),
    toolCalls(['validate_plan', JSON.stringify(SCHEDULE)]),
  ]);
  const catalog = fixtureCatalog();
  const weather = fileWeatherSource(resolve(FIXTURE_DATA_DIR, 'weather.json'));
  const service = new ModelAgentService({
    model,
    catalog,
    weather,
    tools: agentTools({ catalog, weather }),
    clock: new FakeClock(),
  });
  const session: AgentSession = { userId: CREATOR, groupId: GROUP_ID, runId };

  const proposed = await service.propose(session, request);
  const input = (from: { usage: Proposal['usage'] }) => ({
    request,
    proposal: { candidates: proposed.candidates, frame: proposed.frame, usage: from.usage },
    pins: [],
    removals: [],
  });
  const failure = await service.build(session, input(proposed)).catch((e: unknown) => e);
  if (!(failure instanceof AgentFailure)) throw new Error('stage 2 was scripted to fail');
  // The retry continues from the failure's usage: the counts the run holds once the failure is
  // recorded. B7 reads them from the run, and record refuses a usage that does not continue them.
  const draft = await service.build(session, input(failure));

  return {
    request,
    memberMap,
    stages: [
      { stage: 'propose', outcome: proposed },
      { stage: 'build', outcome: failure },
      { stage: 'build', outcome: draft },
    ],
  };
}

/** The fixture's own text: a secret found in it would make the check meaningless. */
export function fixtureText(): string {
  return ['places.json', 'menu_items.json']
    .map((file) => readFileSync(resolve(FIXTURE_DATA_DIR, file), 'utf8'))
    .join('\n');
}
