import { z } from 'zod';
import { formatClock, isClock, parseClock } from './clock';
import type { MemberLabel, Schedule } from './types';

// The schedule as the HTTP API reads and writes it (a hand edit sends it). The model writes its
// stops in the eval's plan format instead (plan-stops.schema.ts), mapped onto the same Schedule.
// Everything the validator sees has passed through one of the two schemas first: a failure there
// is a 'schema' violation, not a crash.
// No field carries money: the model names places, times and item ids, and code prices them.

const isoDate = z.iso.date();
/** "HH:MM", hours 00–47: past 24 is after midnight, on the day the visit belongs to. */
export const clockSchema = z
  .string()
  .refine(isClock, 'expected HH:MM (hours may pass 24 for after midnight)');
const memberLabel = z.string().regex(/^m[1-9]\d*$/, 'expected a member label such as m1');

/**
 * For a refine on an object with two clock fields: true when `to` is after `from`. A malformed
 * clock passes here, since zod runs an object's refine even when a field failed, and that field
 * already has its own issue: parsing it would throw instead.
 */
export function endsAfter(from: string, to: string): boolean {
  return !isClock(from) || !isClock(to) || parseClock(to) > parseClock(from);
}

export const stopSchema = z
  .strictObject({
    placeId: z.string().min(1),
    date: isoDate,
    start: clockSchema,
    end: clockSchema,
    items: z.record(memberLabel, z.array(z.string().min(1))),
  })
  .refine((s) => endsAfter(s.start, s.end), {
    message: 'end must be after start',
    path: ['end'],
  });

export const scheduleSchema = z.strictObject({
  stops: z.array(stopSchema).max(30),
});

/** A schedule as JSON: the shape the HTTP API and the agent command read and write. */
export type ScheduleJson = z.input<typeof scheduleSchema>;

/** The inverse of parseSchedule: minutes back to "HH:MM", so a response can be sent back as is. */
export function toScheduleJson(schedule: Schedule): ScheduleJson {
  return {
    stops: schedule.stops.map((s) => ({
      placeId: s.placeId,
      date: s.date,
      start: formatClock(s.start),
      end: formatClock(s.end),
      items: Object.fromEntries(
        Object.entries(s.items).filter((entry): entry is [string, string[]] => !!entry[1]),
      ),
    })),
  };
}

/** Parses untrusted schedule JSON into the domain type, or returns the schema's issues. */
export function parseSchedule(
  input: unknown,
): { ok: true; schedule: Schedule } | { ok: false; issues: string[] } {
  const result = scheduleSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  return { ok: true, schedule: fromScheduleJson(result.data) };
}

/** A schedule that passed scheduleSchema, in the domain type: times "HH:MM" become minutes. */
export function fromScheduleJson(json: z.output<typeof scheduleSchema>): Schedule {
  return {
    stops: json.stops.map((s) => ({
      placeId: s.placeId,
      date: s.date,
      start: parseClock(s.start),
      end: parseClock(s.end),
      items: s.items as Partial<Record<MemberLabel, string[]>>,
    })),
  };
}
