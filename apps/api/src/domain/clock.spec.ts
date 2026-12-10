import { afterEach, describe, expect, it } from 'vitest';
import { vietnamDate } from './clock';

describe('vietnamDate: Vietnam’s calendar date at an instant (UTC+7, no daylight saving)', () => {
  const saved = process.env.TZ;
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  for (const zone of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh']) {
    it(`turns at 17:00 UTC, whatever the server’s zone (TZ=${zone})`, () => {
      process.env.TZ = zone;
      expect(vietnamDate(Date.UTC(2026, 11, 25, 16, 59, 59, 999))).toBe('2026-12-25');
      expect(vietnamDate(Date.UTC(2026, 11, 25, 17, 0, 0, 0))).toBe('2026-12-26');
      expect(vietnamDate(Date.UTC(2026, 11, 31, 17, 30))).toBe('2027-01-01');
    });
  }
});
