import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';

// reports.md §3: the stop index in the path and the body of a stop report, as pure checks.

export const STOP_REPORT_REASONS = ['closed', 'wrong_price', 'too_far', 'bad_fit'] as const;
export type StopReportReason = (typeof STOP_REPORT_REASONS)[number];

export const NOTE_MAX_CODE_POINTS = 500;

/** Any C0 or C1 control character, or DEL, except the line feed a note may hold. */
function hasControlChar(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char !== '\n' && (code < 0x20 || (code >= 0x7f && code <= 0x9f))) return true;
  }
  return false;
}

const REASONS = new Set<string>(STOP_REPORT_REASONS);
const KNOWN_KEYS = new Set(['reason', 'note']);

/**
 * The stop index as written in the path: a decimal integer with no sign or leading zero, or null
 * (§3 step 2: 404). Nine digits at most, far past any schedule, so it stays a safe integer.
 */
export function parseStopIndex(raw: string): number | null {
  return /^(0|[1-9]\d{0,8})$/.test(raw) ? Number(raw) : null;
}

export interface StopReportBody {
  reason: StopReportReason;
  /** Trimmed; "" when none was sent. */
  note: string;
}

/** §3 step 6: the body's fields, else `400 validation` naming every bad one. */
export function parseStopReportBody(body: Record<string, unknown>): StopReportBody {
  const errors: ProblemErrorItem[] = [];

  for (const key of Object.keys(body)) {
    if (!KNOWN_KEYS.has(key))
      errors.push({ pointer: `/${escapePointer(key)}`, detail: 'is not allowed' });
  }

  const reason = body['reason'];
  if (typeof reason !== 'string' || !REASONS.has(reason)) {
    errors.push({ pointer: '/reason', detail: `must be one of ${STOP_REPORT_REASONS.join(', ')}` });
  }

  let note = '';
  const rawNote = body['note'];
  if (rawNote !== undefined && rawNote !== null) {
    if (typeof rawNote !== 'string') {
      errors.push({ pointer: '/note', detail: 'must be a string or null' });
    } else {
      note = rawNote.trim();
      if ([...note].length > NOTE_MAX_CODE_POINTS || hasControlChar(note)) {
        errors.push({
          pointer: '/note',
          detail: `must be at most ${NOTE_MAX_CODE_POINTS} characters, with no control character but a line break`,
        });
      }
    }
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} ${errors.length === 1 ? 'field is' : 'fields are'} invalid`,
      { errors },
    );
  }
  return { reason: reason as StopReportReason, note };
}

/** A key as a JSON Pointer token (RFC 6901): `~` and `/` escaped. */
function escapePointer(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}
