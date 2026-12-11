import { describe, expect, it } from 'vitest';
import { PUBLIC_HOLIDAYS, holidaysOn } from './holidays';

describe('public holidays (D9)', () => {
  it('lists New Year’s Day 2027, the only one from December 2026 to January 2027', () => {
    expect(PUBLIC_HOLIDAYS).toEqual([
      { date: '2027-01-01', name: 'Tết Dương lịch (New Year’s Day)' },
    ]);
  });

  it('keeps the list in date order, so holidaysOn answers in date order', () => {
    const dates = PUBLIC_HOLIDAYS.map((holiday) => holiday.date);
    expect(dates).toEqual([...dates].sort());
  });

  it('gives the holidays among the dates asked, and none for other dates', () => {
    expect(holidaysOn(['2026-12-31', '2027-01-01', '2027-01-02'])).toEqual([
      { date: '2027-01-01', name: 'Tết Dương lịch (New Year’s Day)' },
    ]);
    expect(holidaysOn(['2026-12-24', '2026-12-25', '2027-01-02'])).toEqual([]);
    expect(holidaysOn([])).toEqual([]);
  });
});
