// "HH:MM" ↔ minutes from midnight. Hours may pass 24 (the data's "26:00" closes at 02:00 the next
// day but belongs to the opening day), so this accepts 00:00–47:59.

const CLOCK = /^([0-4]\d):([0-5]\d)$/;

export function parseClock(text: string): number {
  const match = CLOCK.exec(text);
  if (!match || Number(match[1]) > 47) throw new Error(`Not a time: ${text}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isClock(text: string): boolean {
  const match = CLOCK.exec(text);
  return match !== null && Number(match[1]) <= 47;
}

export function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Vietnam is UTC+7 all year: it has no daylight saving time. */
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Vietnam's calendar date (YYYY-MM-DD) at an instant, whatever the server's own zone. */
export function vietnamDate(epochMs: number): string {
  return new Date(epochMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Days since 1970-01-01 of a YYYY-MM-DD calendar date, never through the server's zone. As
 * eval.mjs counts them: Date.parse reads 0050 as the year 50, where Date.UTC would read 1950.
 */
export function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

/** The calendar date `days` after `date` (YYYY-MM-DD). */
export function addDays(date: string, days: number): string {
  if (days === 0) return date;
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}
