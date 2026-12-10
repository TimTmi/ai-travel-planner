// Vietnamese public holidays from December 2026 to January 2027 (D9). data/ has none in a form
// code can read (only free text in opening_hours_note), so this short list is kept here.
//
// Source: Labour Code 2019 (Bộ luật Lao động, Law 45/2019/QH14), Article 112(1)(a): Tết Dương
// lịch, 1 day, 1 January. 2027-01-01 is a Friday, so there is no day off in lieu. Christmas is not
// a public holiday, and Tết Nguyên Đán 2027 begins on 6 February, outside this window. Not yet
// checked online: whether the government moved a day off around 2027-01-01.
//
// A holiday never changes opening hours in code: the agent may only mention it (get_weather).

export interface PublicHoliday {
  /** YYYY-MM-DD, Vietnam calendar date. */
  date: string;
  name: string;
}

export const PUBLIC_HOLIDAYS: readonly PublicHoliday[] = [
  { date: '2027-01-01', name: 'Tết Dương lịch (New Year’s Day)' },
];

/** The public holidays among these dates, in the list's order. */
export function holidaysOn(dates: readonly string[]): PublicHoliday[] {
  const wanted = new Set(dates);
  return PUBLIC_HOLIDAYS.filter((holiday) => wanted.has(holiday.date));
}
