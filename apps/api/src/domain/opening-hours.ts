import { WEEKDAYS, type Place, type Weekday, type WeeklyHours } from './types';

// Opening hours, one implementation for the validator's "within opening hours" rule (A3) and the
// openAt search filter (B6). Times are minutes in Vietnam time (UTC+7). A period belongs to the day
// it opens, so a period past 24:00 is also checked from the next day, shifted back by 1440. A stop
// may also start past 24:00 on the evening's date (plan-runs.md: dayEnd up to 47:59), so the next
// day's periods are checked too, shifted forward by 1440.
// Public holidays never change hours (D9): the data's holiday notes are free text.

const DAY = 1440;

/** True when one single period covers [from, to): periods that only touch never combine. */
function covers(hours: WeeklyHours, weekday: Weekday, from: number, to: number): boolean {
  if (from >= to) return false;
  const index = WEEKDAYS.indexOf(weekday);
  // The previous day, the day itself and the next day, each in minutes from midnight of `weekday`.
  return [-1, 0, 1].some((offset) => {
    const day = WEEKDAYS[(index + offset + 7) % 7] as Weekday;
    const shift = offset * DAY;
    return hours[day].some((p) => p.opens + shift <= from && to <= p.closes + shift);
  });
}

/** The weekday of a YYYY-MM-DD calendar date, from the date itself, never the server's zone. */
export function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  // getUTCDay() counts from Sunday (0); WEEKDAYS starts on Monday.
  return WEEKDAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7] as Weekday;
}

/**
 * True when the place is open for a whole visit on `date` (YYYY-MM-DD, Vietnam), from `from` to
 * `to` in minutes from midnight of `date` (both may pass 1440). One period must cover all of it:
 * a visit across a midday break, or overnight across two all-day periods, is closed.
 */
export function isOpenDuring(place: Place, date: string, from: number, to: number): boolean {
  return covers(place.openingHours, weekdayOf(date), from, to);
}

/** The openAt filter: open at `minute` (0–1439) of `weekday`, i.e. opens <= minute < closes. */
export function isOpenAt(hours: WeeklyHours, weekday: Weekday, minute: number): boolean {
  return covers(hours, weekday, minute, minute + 1);
}
