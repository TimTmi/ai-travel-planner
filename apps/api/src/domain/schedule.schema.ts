import { z } from 'zod';
import { isClock, parseClock } from './clock';
import type { MemberLabel, Schedule } from './types';

// The schedule as the model writes it (and as a hand edit sends it). Everything the validator
// sees has passed through this schema first: a failure here is a 'schema' violation, not a crash.
// No field carries money: the model names places, times and item ids, and code prices them.

const isoDate = z.iso.date();
const clock = z.string().refine(isClock, 'expected HH:MM (hours may pass 24 for after midnight)');
const memberLabel = z.string().regex(/^m[1-9]\d*$/, 'expected a member label such as m1');

export const stopSchema = z
  .strictObject({
    placeId: z.string().min(1),
    date: isoDate,
    start: clock,
    end: clock,
    items: z.record(memberLabel, z.array(z.string().min(1))),
  })
  .refine((s) => parseClock(s.end) > parseClock(s.start), {
    message: 'end must be after start',
    path: ['end'],
  });

export const scheduleSchema = z.strictObject({
  stops: z.array(stopSchema).max(30),
});

export type ScheduleInput = z.input<typeof scheduleSchema>;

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
  return {
    ok: true,
    schedule: {
      stops: result.data.stops.map((s) => ({
        placeId: s.placeId,
        date: s.date,
        start: parseClock(s.start),
        end: parseClock(s.end),
        items: s.items as Partial<Record<MemberLabel, string[]>>,
      })),
    },
  };
}
