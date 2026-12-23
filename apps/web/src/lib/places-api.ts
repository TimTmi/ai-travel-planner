import { apiFetch, type ApiFetchOptions } from './api-client';
import { INTEREST_OPTIONS } from './profile-api';

export type WeekdayCode = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type MenuItemKind = 'ticket' | 'food' | 'drink' | 'service';
export type PriceLevel = 1 | 2 | 3 | 4;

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

export interface PlaceMenuItem {
  id: string;
  name: string;
  kind: MenuItemKind;
  priceVnd: number;
}

export interface PlaceSummary {
  id: string;
  name: string;
  nameEn: string | null;
  category: string;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  indoorOutdoor: 'indoor' | 'outdoor';
  ticketPriceVnd: number;
  priceLevel: PriceLevel;
  typicalDurationMin: number;
  openingHours: Record<WeekdayCode, [string, string][]>;
  interests: string[];
  isCandidate: boolean;
}

export interface PlaceDetail extends PlaceSummary {
  description: string;
  openingHoursNote: string | null;
  images: PlaceImage[];
  sources: PlaceSource[];
  menu: PlaceMenuItem[];
}

export interface PlaceFiltersMeta {
  categories: { value: string; labelVi: string }[];
  districts: string[];
  priceLevels: PriceLevel[];
}

export interface PlacesSearchResponse {
  places: PlaceSummary[];
  filters: PlaceFiltersMeta;
}

export interface PlaceQueryParams {
  category?: string;
  district?: string;
  priceLevel?: number | '';
  openAt?: string;
}

export type PlacesApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export const WEEKDAY_OPTIONS: { code: WeekdayCode; label: string }[] = [
  { code: 'mon', label: 'Thứ 2' },
  { code: 'tue', label: 'Thứ 3' },
  { code: 'wed', label: 'Thứ 4' },
  { code: 'thu', label: 'Thứ 5' },
  { code: 'fri', label: 'Thứ 6' },
  { code: 'sat', label: 'Thứ 7' },
  { code: 'sun', label: 'Chủ nhật' },
];

const INTEREST_LABELS = new Map<string, string>(
  INTEREST_OPTIONS.map((item) => [item.id, item.label]),
);

export function interestLabelVi(tag: string): string {
  return INTEREST_LABELS.get(tag) ?? tag;
}

export function formatPriceLevel(level: PriceLevel): string {
  switch (level) {
    case 1:
      return 'Tiết kiệm (₫)';
    case 2:
      return 'Vừa phải (₫₫)';
    case 3:
      return 'Khá cao (₫₫₫)';
    case 4:
      return 'Cao cấp (₫₫₫₫)';
  }
}

export function formatMenuKindVi(kind: MenuItemKind): string {
  switch (kind) {
    case 'ticket':
      return 'Vé vào cổng';
    case 'food':
      return 'Đồ ăn';
    case 'drink':
      return 'Đồ uống';
    case 'service':
      return 'Dịch vụ';
  }
}

export function formatClockDisplay(clock: string): string {
  const parts = clock.split(':');
  const hour = Number(parts[0]);
  const minute = parts[1];
  if (!Number.isInteger(hour) || minute === undefined) return clock;
  if (hour >= 24) {
    const nextHour = String(hour - 24).padStart(2, '0');
    return `${nextHour}:${minute} (+1 ngày)`;
  }
  return clock;
}

export function formatOpeningPeriod([opens, closes]: [string, string]): string {
  if (opens === '00:00' && closes === '24:00') {
    return 'Mở cả ngày (24/24)';
  }
  return `${formatClockDisplay(opens)} – ${formatClockDisplay(closes)}`;
}

export function buildPlacesQuery(params: PlaceQueryParams): string {
  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.district) qs.set('district', params.district);
  if (params.priceLevel !== undefined && params.priceLevel !== '') {
    qs.set('priceLevel', String(params.priceLevel));
  }
  if (params.openAt) qs.set('openAt', params.openAt);
  const query = qs.toString();
  return query ? `/v1/places?${query}` : '/v1/places';
}

export function buildOsmEmbedUrl(lat: number, lon: number): string {
  const delta = 0.004;
  const minLon = (lon - delta).toFixed(6);
  const minLat = (lat - delta).toFixed(6);
  const maxLon = (lon + delta).toFixed(6);
  const maxLat = (lat + delta).toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLon},${minLat},${maxLon},${maxLat}&layer=mapnik&marker=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

export function buildOsmViewUrl(lat: number, lon: number): string {
  const fLat = lat.toFixed(6);
  const fLon = lon.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${fLat}&mlon=${fLon}#map=17/${fLat}/${fLon}`;
}

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

export function normalizeVietnameseText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function filterPlacesByText(places: PlaceSummary[], query: string): PlaceSummary[] {
  const normalized = normalizeVietnameseText(query);
  if (!normalized) return places;

  return places.filter((place) => {
    const haystack = [
      place.name,
      place.nameEn ?? '',
      place.address,
      place.district,
      place.categoryVi,
    ]
      .map(normalizeVietnameseText)
      .join(' ');
    return haystack.includes(normalized);
  });
}

export function paginateItems<T>(items: T[], page: number, pageSize: number): PaginatedSlice<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const start = (safePage - 1) * safePageSize;
  const sliced = items.slice(start, start + safePageSize);

  return {
    items: sliced,
    page: safePage,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex: totalItems === 0 ? 0 : start + 1,
    endIndex: totalItems === 0 ? 0 : start + sliced.length,
  };
}

const UTC_DAY_TO_WEEKDAY: WeekdayCode[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function getVietnamWeekday(now: Date = new Date()): WeekdayCode {
  const vnTimeMs = now.getTime() + 7 * 60 * 60 * 1000;
  const vnDay = new Date(vnTimeMs).getUTCDay();
  return UTC_DAY_TO_WEEKDAY[vnDay] ?? 'mon';
}

export async function searchPlacesApi(
  params: PlaceQueryParams = {},
  config?: PlacesApiConfig,
): Promise<PlacesSearchResponse> {
  return apiFetch<PlacesSearchResponse>(buildPlacesQuery(params), {
    method: 'GET',
    ...config,
  });
}

export async function getPlaceDetailApi(
  id: string,
  config?: PlacesApiConfig,
): Promise<PlaceDetail> {
  return apiFetch<PlaceDetail>(`/v1/places/${encodeURIComponent(id)}`, {
    method: 'GET',
    ...config,
  });
}
