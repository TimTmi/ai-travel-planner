import type { MemberMapEntry } from '../run-log/run-log.service';

const LABEL = /^m(\d+)$/;

function labelNumber(label: string): number {
  const match = LABEL.exec(label);
  return match ? Number(match[1]) : 0;
}

/** Every member label holding items in a stored schedule, read loosely: it may predate the schema. */
export function scheduleLabels(schedule: unknown): string[] {
  const stops = (schedule as { stops?: unknown } | null)?.stops;
  if (!Array.isArray(stops)) return [];
  const labels = new Set<string>();
  for (const stop of stops) {
    const items = (stop as { items?: unknown } | null)?.items;
    if (typeof items === 'object' && items !== null) {
      for (const label of Object.keys(items)) labels.add(label);
    }
  }
  return [...labels];
}

/**
 * A plan's memberMap against the group's members now (plan-runs.md §2, red-team A07). A member
 * still in the group keeps their label; one who left is dropped; one who joined is added after the
 * others, by userId, from one more than the highest label number in the map or in the schedule's
 * items, so a label that still holds items never passes to someone else.
 */
export function reconcileMemberMap(
  stored: readonly MemberMapEntry[],
  currentUserIds: readonly string[],
  labelsInSchedule: readonly string[],
): MemberMapEntry[] {
  const current = new Set(currentUserIds.map((id) => id.toLowerCase()));
  const kept = stored.filter((m) => current.has(m.userId));
  const mapped = new Set(kept.map((m) => m.userId));
  let next =
    Math.max(0, ...stored.map((m) => labelNumber(m.label)), ...labelsInSchedule.map(labelNumber)) +
    1;
  const joined = [...current]
    .filter((id) => !mapped.has(id))
    .sort()
    .map((userId) => ({ label: `m${next++}` as const, userId }));
  return [...kept, ...joined];
}
