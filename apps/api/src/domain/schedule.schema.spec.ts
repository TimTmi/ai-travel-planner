import { describe, expect, it } from 'vitest';
import { formatClock, parseClock } from './clock';
import { parseSchedule, toScheduleJson } from './schedule.schema';

describe('clock', () => {
  it('reads times past midnight as minutes of the opening day', () => {
    expect(parseClock('07:30')).toBe(450);
    expect(parseClock('26:00')).toBe(1560);
    expect(formatClock(1560)).toBe('26:00');
    expect(() => parseClock('7:30')).toThrow();
    expect(() => parseClock('48:00')).toThrow();
  });
});

describe('parseSchedule', () => {
  const stop = {
    placeId: 'p098',
    date: '2026-12-12',
    start: '22:00',
    end: '25:00',
    items: { m1: ['p098-m1'], m2: [] },
  };

  it('maps a valid schedule onto domain stops', () => {
    expect(parseSchedule({ stops: [stop] })).toEqual({
      ok: true,
      schedule: {
        stops: [{ ...stop, start: 1320, end: 1500 }],
      },
    });
  });

  it('rejects a money field the model tries to supply', () => {
    const result = parseSchedule({ stops: [{ ...stop, costVnd: 1 }] });
    expect(result.ok).toBe(false);
  });

  it('rejects an unknown top-level key, a bad member label and end before start', () => {
    expect(parseSchedule({ stops: [stop], totalVnd: 0 }).ok).toBe(false);
    expect(parseSchedule({ stops: [{ ...stop, items: { alice: [] } }] }).ok).toBe(false);
    expect(parseSchedule({ stops: [{ ...stop, end: '21:00' }] }).ok).toBe(false);
  });

  it('turns a parsed schedule back into the same JSON', () => {
    const json = { stops: [stop, { ...stop, start: '00:30', end: '01:15' }] };
    const parsed = parseSchedule(json);
    if (!parsed.ok) throw new Error(parsed.issues.join('; '));
    expect(toScheduleJson(parsed.schedule)).toEqual(json);
  });

  it('reports a malformed time as an issue of its field instead of throwing', () => {
    expect(parseSchedule({ stops: [{ ...stop, start: '9:00' }] })).toEqual({
      ok: false,
      issues: ['stops.0.start: expected HH:MM (hours may pass 24 for after midnight)'],
    });
    expect(parseSchedule({ stops: [{ ...stop, end: '48:00' }] })).toEqual({
      ok: false,
      issues: ['stops.0.end: expected HH:MM (hours may pass 24 for after midnight)'],
    });
  });

  it('reports issues with their path instead of throwing', () => {
    const result = parseSchedule({ stops: [{ ...stop, date: '12/12/2026' }] });
    expect(result).toMatchObject({ ok: false, issues: [expect.stringContaining('stops.0.date')] });
  });
});
