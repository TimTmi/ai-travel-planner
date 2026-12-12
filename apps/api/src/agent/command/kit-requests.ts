import { z } from 'zod';
import type { PlaceCatalog } from '../../catalog/place-catalog';
import { dayNumber, parseClock } from '../../domain/clock';
import { planClockSchema } from '../../domain/plan-stops.schema';
import { INTERESTS, type Interest, type MemberLabel, type PlanRequest } from '../../domain/types';
import type { ForecastRequest } from '../../weather/forecast-window';

// The eval kit's requests (eval/README.md, "Requests (input)"), read for the agent command (T2.1)
// as eval.mjs's loadRequests reads them. The whole file is refused for exactly what loadRequests
// refuses, since eval.mjs exits 2 on that file anyway, and for nothing stricter: the held-out set
// runs through the same command, and one refusal would leave every request MISSING_PLAN. Like
// loadRequests, each line reports its first problem only, and every bad line is listed.

/** The member of an individual budget, in the kit's format. */
const INDIVIDUAL_MEMBER = 'me';

export interface KitMember {
  id: string;
  capVnd: number | null;
}

/** One request, checked. `members[i]` is our label `m{i+1}`, in the order the budget lists them. */
export interface KitRequest extends ForecastRequest {
  /** The line in the requests file, from 1. */
  line: number;
  id: string;
  /** `hours.from` and `hours.to`, HH:MM from 00:00 to 24:00, `fromMin` < `toMin`. */
  dayStart: string;
  dayEnd: string;
  /** A node of the travel matrix: with the product owners' data, a place id. */
  startingPoint: string;
  /** The group total, or the individual's amount. */
  totalVnd: number;
  members: KitMember[];
  interests: Record<string, string[]>;
}

const nonEmpty = z.string().min(1);
/** Whole VND, as eval.mjs's isMoney: a safe integer, 0 or more. */
const money = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
/** A real YYYY-MM-DD date: zod refuses 2026-02-31 as the eval does. */
const realDate = z.iso.date();

const individualBudget = z.object({ kind: z.literal('individual'), amount: money });
const groupBudget = z.object({
  kind: z.literal('group'),
  total: money,
  members: z.array(z.object({ id: nonEmpty, cap: money.nullable().optional() })).min(1),
});

type Checked = { ok: true; request: KitRequest } | { ok: false; problem: string; id?: string };

/**
 * Every request of the file, or every problem of it, each naming the file, the line and, once
 * known, the request. Blank lines are skipped and a leading BOM is not an error, as in eval.mjs.
 */
export function parseKitRequests(
  text: string,
  file: string,
  catalog: Pick<PlaceCatalog, 'travelMinutes'>,
): { requests: KitRequest[]; problems: string[] } {
  const requests: KitRequest[] = [];
  const problems: string[] = [];
  const seen = new Map<string, number>();

  text
    .replace(/^\uFEFF/, '')
    .split('\n')
    .forEach((raw, i) => {
      if (raw.trim() === '') return;
      const line = i + 1;
      const checked = checkLine(raw, line, seen, catalog);
      if (checked.ok) {
        seen.set(checked.request.id, line);
        requests.push(checked.request);
      } else {
        problems.push(
          `${file} line ${line}${checked.id ? ` (${checked.id})` : ''}: ${checked.problem}`,
        );
      }
    });

  if (requests.length === 0 && problems.length === 0) problems.push(`${file}: no requests`);
  return { requests, problems };
}

function checkLine(
  raw: string,
  line: number,
  seen: ReadonlyMap<string, number>,
  catalog: Pick<PlaceCatalog, 'travelMinutes'>,
): Checked {
  let r: unknown;
  try {
    r = JSON.parse(raw);
  } catch (error) {
    return { ok: false, problem: `not valid JSON (${(error as Error).message})` };
  }
  if (r === null || typeof r !== 'object' || Array.isArray(r)) {
    return { ok: false, problem: 'expected a JSON object' };
  }
  const o = r as Record<string, unknown>;
  if (!nonEmpty.safeParse(o.id).success) return { ok: false, problem: 'bad "id"' };
  const id = o.id as string;
  const fail = (problem: string): Checked => ({ ok: false, problem, id });

  if (seen.has(id)) return fail(`repeats the id of the request at line ${seen.get(id)}`);
  if (!realDate.safeParse(o.asOf).success) return fail('"asOf" must be a real date, YYYY-MM-DD');
  const asOf = o.asOf as string;
  const dates = z.array(realDate).min(1).safeParse(o.dates);
  if (!dates.success || new Set(dates.data).size !== dates.data.length) {
    return fail('"dates" must be a non-empty list of different real dates, YYYY-MM-DD');
  }
  if (dates.data.some((d) => dayNumber(d) < dayNumber(asOf))) {
    return fail('a date comes before "asOf"');
  }
  const hours = z.object({ from: planClockSchema, to: planClockSchema }).safeParse(o.hours);
  const fromMin = hours.success ? parseClock(hours.data.from) : NaN;
  const toMin = hours.success ? parseClock(hours.data.to) : NaN;
  if (!hours.success || !(fromMin < toMin)) {
    return fail(
      '"hours" must be {"from":"HH:MM","to":"HH:MM"}, 00:00 to 24:00, with from before to',
    );
  }
  const start = o.startingPoint;
  if (typeof start !== 'string' || catalog.travelMinutes(start, start) === undefined) {
    return fail(`"startingPoint" ${JSON.stringify(start)} is not a node of the travel matrix`);
  }

  const budget = readBudget(o.budget);
  if (!budget.ok) return fail(budget.problem);

  const interests = o.interests;
  if (interests === null || typeof interests !== 'object' || Array.isArray(interests)) {
    return fail('"interests" must map each member to a list');
  }
  for (const m of budget.members) {
    const list = (interests as Record<string, unknown>)[m.id];
    if (!z.array(nonEmpty).safeParse(list).success) {
      return fail(`"interests.${m.id}" must be a list of strings`);
    }
  }

  return {
    ok: true,
    request: {
      line,
      id,
      asOf,
      dates: dates.data,
      dayStart: hours.data.from,
      dayEnd: hours.data.to,
      fromMin,
      toMin,
      startingPoint: start,
      totalVnd: budget.totalVnd,
      members: budget.members,
      interests: Object.fromEntries(
        budget.members.map((m) => [m.id, (interests as Record<string, string[]>)[m.id]!]),
      ),
    },
  };
}

function readBudget(
  b: unknown,
): { ok: true; totalVnd: number; members: KitMember[] } | { ok: false; problem: string } {
  if (b === null || typeof b !== 'object' || Array.isArray(b)) {
    return { ok: false, problem: '"budget" must be an object' };
  }
  const kind = (b as Record<string, unknown>).kind;
  if (kind === 'individual') {
    const parsed = individualBudget.safeParse(b);
    if (!parsed.success) {
      return { ok: false, problem: 'an individual budget needs "amount", whole VND' };
    }
    return {
      ok: true,
      totalVnd: parsed.data.amount,
      members: [{ id: INDIVIDUAL_MEMBER, capVnd: null }],
    };
  }
  if (kind === 'group') {
    const o = b as Record<string, unknown>;
    if (!money.safeParse(o.total).success) {
      return { ok: false, problem: 'a group budget needs "total", whole VND' };
    }
    if (!Array.isArray(o.members) || o.members.length === 0) {
      return { ok: false, problem: 'a group budget needs "members"' };
    }
    const parsed = groupBudget.safeParse(b);
    if (!parsed.success) {
      return {
        ok: false,
        problem: 'each of "members" needs "id", and "cap" when set must be whole VND',
      };
    }
    const members = parsed.data.members.map((m) => ({ id: m.id, capVnd: m.cap ?? null }));
    if (new Set(members.map((m) => m.id)).size !== members.length) {
      return { ok: false, problem: 'member ids must be different' };
    }
    return { ok: true, totalVnd: parsed.data.total, members };
  }
  return { ok: false, problem: '"budget.kind" must be individual or group' };
}

const OUR_INTERESTS: ReadonlySet<string> = new Set(INTERESTS);

/**
 * The request as the agent reads it, in our labels: `members[i]` is `m{i+1}`, so the model never
 * sees the request's ids. An individual budget is a group of one whose total is the amount, with
 * no cap. Interests keep only our tags, as the API keeps them; the rest are counted, never sent.
 */
export function toPlanRequest(kit: KitRequest): { request: PlanRequest; droppedInterests: number } {
  let droppedInterests = 0;
  const members = kit.members.map((m, i) => {
    const given = kit.interests[m.id] ?? [];
    const interests = given.filter((t): t is Interest => OUR_INTERESTS.has(t));
    droppedInterests += given.length - interests.length;
    const label: MemberLabel = `m${i + 1}`;
    return { label, capVnd: m.capVnd, interests };
  });
  return {
    request: {
      dates: [...kit.dates],
      dayStart: kit.dayStart,
      dayEnd: kit.dayEnd,
      start: { placeId: kit.startingPoint },
      groupTotalVnd: kit.totalVnd,
      members,
    },
    droppedInterests,
  };
}

/**
 * The problems of an hour missing inside the window (`missingForecastHours`), one per date, each
 * naming the file, the line, the request, the weather file, the date and its hours.
 */
export function forecastProblems(
  kit: KitRequest,
  missing: readonly { date: string; hour: number }[],
  file: string,
  weatherFile: string,
): string[] {
  const byDate = new Map<string, number[]>();
  for (const { date, hour } of missing) byDate.set(date, [...(byDate.get(date) ?? []), hour]);
  return [...byDate].map(
    ([date, hours]) =>
      `${file} line ${kit.line} (${kit.id}): ${weatherFile} has no rain for ${date} at hours ` +
      `${hours.join(', ')}, inside the forecast window of asOf ${kit.asOf}`,
  );
}
