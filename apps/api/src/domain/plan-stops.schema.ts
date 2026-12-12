import { z } from 'zod';
import { addDays, formatClock, parseClock } from './clock';
import { endsAfter } from './schedule.schema';
import type { MemberLabel, PlanRequest, Schedule, Stop } from './types';

// The stops in the eval's plan format (eval/README.md, "Plans (output)"), as the model writes them
// for compute_cost, validate_plan and stage 2's answer, so every tool call has the structure the
// eval scores (T1.11). Each check is eval.mjs `stopProblems`' or stricter, never looser. The HTTP
// API keeps our own format (schedule.schema.ts); this maps the model's stops onto it.

/** "HH:MM" from 00:00 to 23:59, or 24:00: the eval's times. A stop never crosses 24:00. */
export const planClockSchema = z
  .string()
  .regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/, 'expected HH:MM from 00:00 to 24:00');

const planItemSchema = z.strictObject({
  item: z.string().min(1),
  /** How many each member in `for` has: 1 if left out. */
  qty: z.int().min(1).optional(),
  /** The members who have it: every member if left out. */
  for: z
    .array(z.string().min(1))
    .min(1)
    .refine((members) => new Set(members).size === members.length, 'lists a member twice')
    .optional(),
});

export const planStopSchema = z
  .strictObject({
    date: z.iso.date(),
    place: z.string().min(1),
    start: planClockSchema,
    end: planClockSchema,
    items: z.array(planItemSchema),
  })
  .refine((s) => endsAfter(s.start, s.end), {
    message: 'end must be after start',
    path: ['end'],
  });

export const planStopsSchema = z.strictObject({
  stops: z.array(planStopSchema).max(30),
});

export type PlanStopsJson = z.output<typeof planStopsSchema>;

type ParsedSchedule = { ok: true; schedule: Schedule } | { ok: false; issues: string[] };
type RunOf = Pick<PlanRequest, 'dates' | 'dayStart' | 'dayEnd' | 'members'>;

/** Parses untrusted stops in the plan format into our schedule, or returns every issue. */
export function parsePlanStops(input: unknown, request: RunOf): ParsedSchedule {
  const result = planStopsSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  return fromPlanStops(result.data, request);
}

/**
 * Stops that passed planStopsSchema, as our schedule, in the order given (so a violation's
 * stopIndex is the model's). Each entry gives every member in `for` (everyone without it) the
 * item `qty` times; a member that is not in the run is an issue. A stop after midnight is on the
 * next date from 00:00 in the plan format, and on the evening's date past 24:00 in ours: a stop
 * that ends by `dayStart` on the date after a requested date whose day ends past 24:00 moves back
 * to that evening. One that crosses `dayStart` stays on its date, outside the request on either,
 * so a moved stop never ends at 48:00, which our format refuses. In the agent command the hours
 * end by 24:00, so no stop moves.
 */
export function fromPlanStops(json: PlanStopsJson, request: RunOf): ParsedSchedule {
  const labels = request.members.map((m) => m.label as string);
  const dayStart = parseClock(request.dayStart);
  const spills = parseClock(request.dayEnd) > 24 * 60;
  const issues: string[] = [];

  const stops = json.stops.map((s, i): Stop => {
    const items: Partial<Record<MemberLabel, string[]>> = {};
    s.items.forEach((entry, j) => {
      const unknown = (entry.for ?? []).filter((m) => !labels.includes(m));
      for (const member of unknown) {
        issues.push(
          `stops.${i}.items.${j}.for: ${member} is not a member of this run (${labels.join(', ')})`,
        );
      }
      if (unknown.length > 0) return;
      for (const member of (entry.for ?? labels) as MemberLabel[]) {
        const chosen = (items[member] ??= []);
        for (let n = 0; n < (entry.qty ?? 1); n++) chosen.push(entry.item);
      }
    });

    const start = parseClock(s.start);
    const end = parseClock(s.end);
    const evening = addDays(s.date, -1);
    const belongsToEvening = spills && end <= dayStart && request.dates.includes(evening);
    return belongsToEvening
      ? { placeId: s.place, date: evening, start: start + 24 * 60, end: end + 24 * 60, items }
      : { placeId: s.place, date: s.date, start, end, items };
  });

  return issues.length > 0 ? { ok: false, issues } : { ok: true, schedule: { stops } };
}

/**
 * Our schedule in the plan format, for the agent command's plans (T2.1): the reverse of
 * fromPlanStops, in labels (the command writes the request's ids in their place). A stop from
 * 24:00 is on the next date, 24 hours earlier, as the eval reads it. Items: one entry with no
 * `for` when every member has the item the same number of times, else one entry per member who
 * has it, with `qty` that member's count. One entry for members with different counts would cost
 * each of them the same to the eval and differently to computeCost (COST_MISMATCH). Only the
 * members given are read, as computeCost reads them.
 */
export function toPlanStops(
  schedule: Schedule,
  labels: readonly MemberLabel[],
): PlanStopsJson['stops'] {
  return schedule.stops.map((stop) => {
    const day = 24 * 60;
    if (stop.start < day && stop.end > day) {
      throw new Error(
        `A stop at ${stop.placeId} on ${stop.date} crosses 24:00: the plan format cannot hold it`,
      );
    }
    const late = stop.start >= day;
    return {
      date: late ? addDays(stop.date, 1) : stop.date,
      place: stop.placeId,
      start: formatClock(late ? stop.start - day : stop.start),
      end: formatClock(late ? stop.end - day : stop.end),
      items: planItems(stop, labels),
    };
  });
}

function planItems(
  stop: Stop,
  labels: readonly MemberLabel[],
): PlanStopsJson['stops'][number]['items'] {
  // Each item, in the order the members first have it, with each member's count.
  const counts = new Map<string, Map<MemberLabel, number>>();
  for (const label of labels) {
    for (const item of stop.items[label] ?? []) {
      const byMember = counts.get(item) ?? new Map<MemberLabel, number>();
      byMember.set(label, (byMember.get(label) ?? 0) + 1);
      counts.set(item, byMember);
    }
  }
  return [...counts].flatMap(([item, byMember]) => {
    const each = labels.map((label) => byMember.get(label) ?? 0);
    if (each.every((n) => n === each[0])) return [{ item, qty: each[0]! }];
    return labels
      .filter((label) => byMember.has(label))
      .map((label) => ({ item, qty: byMember.get(label)!, for: [label as string] }));
  });
}
