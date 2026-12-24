// Our own domain types. The published field names of data/ (ticket_price_vnd, item_id, …) are
// mapped onto these only in the catalog loader; every other module works on these types.
// Money is integer VND. Times inside the domain are minutes from midnight of the opening day.

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const CATEGORIES = [
  'museum',
  'landmark',
  'religious_site',
  'park_nature',
  'entertainment',
  'art_culture',
  'shopping_mall',
  'market',
  'street_food',
  'restaurant',
  'cafe',
  'nightlife',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const INTERESTS = [
  'history',
  'culture',
  'art',
  'architecture',
  'religion',
  'nature',
  'photography',
  'food',
  'street_food',
  'cafe',
  'nightlife',
  'shopping',
  'entertainment',
  'local_life',
  'family',
  'music',
  'view',
] as const;
export type Interest = (typeof INTERESTS)[number];

export const MENU_ITEM_KINDS = ['ticket', 'food', 'drink', 'service'] as const;
export type MenuItemKind = (typeof MENU_ITEM_KINDS)[number];

export type IndoorOutdoor = 'indoor' | 'outdoor';
export type PriceLevel = 1 | 2 | 3 | 4;

/**
 * One opening period, in minutes from midnight of the day it opens. `closes` may pass 1440:
 * the data's ["17:00","26:00"] is { opens: 1020, closes: 1560 } and belongs to the opening day.
 */
export interface OpeningPeriod {
  opens: number;
  closes: number;
}

/** An empty list means closed that day. */
export type WeeklyHours = Record<Weekday, OpeningPeriod[]>;

export interface PlaceSource {
  url: string;
  covers: string[];
}

export interface PlaceImage {
  url: string;
  author: string;
  license: string;
  licenseUrl: string | null;
  page: string;
}

export interface Place {
  id: string;
  name: string;
  nameEn: string | null;
  category: Category;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  description: string;
  indoorOutdoor: IndoorOutdoor;
  /** For display and filtering only. Never added to spending: the ticket is a menu item. */
  ticketPriceVnd: number;
  priceLevel: PriceLevel;
  typicalDurationMin: number;
  openingHours: WeeklyHours;
  openingHoursNote: string | null;
  interests: Interest[];
  images: PlaceImage[];
  sources: PlaceSource[];
}

export interface MenuItem {
  id: string;
  placeId: string;
  name: string;
  kind: MenuItemKind;
  priceVnd: number;
}

/** Chance of rain for one hour, Vietnam time. `date` is YYYY-MM-DD, `hour` 0–23. */
export interface HourlyWeather {
  date: string;
  hour: number;
  rainChancePct: number;
}

/**
 * Members are never named in the domain: they are labelled m1, m2, … Names and emails stay in
 * the database, so nothing built from these types can carry them to the model.
 */
export type MemberLabel = `m${number}`;

export interface MemberBudget {
  label: MemberLabel;
  /** The member's own cap, or null when they set none (still held to the lowest cap of others). */
  capVnd: number | null;
  interests: Interest[];
}

/** Where the day starts: a place of the catalog, or a point. Only used to choose and order stops. */
export type StartPoint = { placeId: string } | { lat: number; lon: number };

/**
 * What the user asks the agent for. An individual budget is a group of one whose total is that
 * amount. `dayStart`/`dayEnd` are HH:MM, Vietnam time.
 */
export interface PlanRequest {
  dates: string[];
  dayStart: string;
  dayEnd: string;
  start: StartPoint;
  groupTotalVnd: number;
  members: MemberBudget[];
}

/** One stop of a schedule. `start`/`end` are minutes from midnight of `date` (end may pass 1440). */
export interface Stop {
  placeId: string;
  date: string;
  start: number;
  end: number;
  /** Menu item ids chosen for each member at this stop. Prices always come from the catalog. */
  items: Partial<Record<MemberLabel, string[]>>;
}

export interface Schedule {
  stops: Stop[];
}

export interface CostSummary {
  perMemberVnd: Partial<Record<MemberLabel, number>>;
  totalVnd: number;
}

export const VIOLATION_RULES = [
  'schema',
  'unknown-place',
  'not-candidate',
  'unknown-item',
  'closed',
  'travel-time',
  'over-member-cap',
  'over-group-total',
  'rain',
  'missing-ticket',
  'no-item',
  // Agent drafts only: the user may edit the schedule by hand. Save (and an edit of a SAVED plan)
  // uses `no-stops` only for a schedule with no stop at all (plan-runs.md §7, red-team A08).
  'pin-missing',
  'removed-present',
  'no-stops',
  'outside-request',
] as const;
export type ViolationRule = (typeof VIOLATION_RULES)[number];

export interface Violation {
  rule: ViolationRule;
  /** Index into schedule.stops, when the violation is about one stop. */
  stopIndex?: number;
  member?: MemberLabel;
  detail: string;
}
