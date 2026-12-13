import { describe, expect, it } from 'vitest';
import { buildPageNumbers } from '../src/components/ui/pagination';
import {
  buildOsmEmbedUrl,
  buildOsmViewUrl,
  buildPlacesQuery,
  filterPlacesByText,
  formatMenuKindVi,
  formatOpeningPeriod,
  formatPriceLevel,
  getPlaceDetailApi,
  getVietnamWeekday,
  paginateItems,
  searchPlacesApi,
  type PlaceSummary,
} from '../src/lib/places-api';

describe('places-api helpers', () => {
  it('builds /v1/places query strings cleanly', () => {
    expect(buildPlacesQuery({})).toBe('/v1/places');
    expect(
      buildPlacesQuery({
        category: 'museum',
        district: 'Quận 3',
        priceLevel: 2,
        openAt: 'sun-01:00',
      }),
    ).toBe('/v1/places?category=museum&district=Qu%E1%BA%ADn+3&priceLevel=2&openAt=sun-01%3A00');
  });

  it('formats normal, 24h, and past-midnight opening periods clearly in Vietnamese', () => {
    expect(formatOpeningPeriod(['07:30', '17:30'])).toBe('07:30 – 17:30');
    expect(formatOpeningPeriod(['00:00', '24:00'])).toBe('Mở cả ngày (24/24)');
    expect(formatOpeningPeriod(['14:00', '26:00'])).toBe('14:00 – 02:00 (+1 ngày)');
  });

  it('formats price levels, menu kinds, and OpenStreetMap URLs', () => {
    expect(formatPriceLevel(2)).toContain('₫₫');
    expect(formatMenuKindVi('ticket')).toBe('Vé vào cổng');
    expect(buildOsmEmbedUrl(10.7795, 106.692)).toContain(
      'https://www.openstreetmap.org/export/embed.html?bbox=',
    );
    expect(buildOsmEmbedUrl(10.7795, 106.692)).toContain('marker=10.779500,106.692000');
    expect(buildOsmViewUrl(10.7795, 106.692)).toBe(
      'https://www.openstreetmap.org/?mlat=10.779500&mlon=106.692000#map=17/10.779500/106.692000',
    );
  });
});

describe('places-api public HTTP wrappers', () => {
  it('calls GET /v1/places and GET /v1/places/{id} without requiring Authorization', async () => {
    const calls: { url: string; method?: string; auth?: string }[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method, auth: headers['Authorization'] });

      if (url.includes('/v1/places/p001')) {
        return new Response(
          JSON.stringify({
            id: 'p001',
            name: 'Bảo tàng',
            nameEn: null,
            category: 'museum',
            categoryVi: 'Bảo tàng',
            district: 'Quận 3',
            address: '28 Võ Văn Tần',
            lat: 10.7795,
            lon: 106.692,
            indoorOutdoor: 'indoor',
            ticketPriceVnd: 60000,
            priceLevel: 2,
            typicalDurationMin: 120,
            openingHours: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
            interests: ['history'],
            isCandidate: true,
            description: 'Mô tả',
            openingHoursNote: null,
            sources: [],
            menu: [],
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          places: [],
          filters: { categories: [], districts: [], priceLevels: [] },
        }),
        { status: 200 },
      );
    };

    const cfg = { baseUrl: 'https://api.example.test', fetchImpl: mockFetch };

    await searchPlacesApi({ category: 'museum', openAt: 'tue-10:00' }, cfg);
    await getPlaceDetailApi('p001', cfg);

    expect(calls).toEqual([
      {
        url: 'https://api.example.test/v1/places?category=museum&openAt=tue-10%3A00',
        method: 'GET',
        auth: undefined,
      },
      {
        url: 'https://api.example.test/v1/places/p001',
        method: 'GET',
        auth: undefined,
      },
    ]);
  });
});

function makePlace(overrides: Partial<PlaceSummary>): PlaceSummary {
  return {
    id: 'p001',
    name: 'Dinh Độc Lập',
    nameEn: 'Independence Palace',
    category: 'landmark',
    categoryVi: 'Di tích & Biểu tượng',
    district: 'Quận 1',
    address: '135 Nam Kỳ Khởi Nghĩa, Quận 1',
    lat: 10.7769,
    lon: 106.6953,
    indoorOutdoor: 'indoor',
    ticketPriceVnd: 40000,
    priceLevel: 1,
    typicalDurationMin: 90,
    openingHours: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
    interests: ['history'],
    isCandidate: true,
    ...overrides,
  };
}

describe('places search, pagination, and Vietnam weekday helpers', () => {
  it('filters places case-insensitively and Vietnamese accent-insensitively', () => {
    const places: PlaceSummary[] = [
      makePlace({ id: 'p001', name: 'Dinh Độc Lập', district: 'Quận 1' }),
      makePlace({
        id: 'p002',
        name: 'Bảo tàng Chứng tích Chiến tranh',
        nameEn: 'War Remnants Museum',
        district: 'Quận 3',
        address: '28 Võ Văn Tần, Quận 3',
      }),
      makePlace({
        id: 'p003',
        name: 'Chợ Bến Thành',
        nameEn: 'Ben Thanh Market',
        district: 'Quận 1',
        address: 'Lê Lợi, Phường Bến Thành',
      }),
    ];

    expect(filterPlacesByText(places, '   ')).toHaveLength(3);
    expect(filterPlacesByText(places, 'doc lap').map((p) => p.id)).toEqual(['p001']);
    expect(filterPlacesByText(places, 'war remnants').map((p) => p.id)).toEqual(['p002']);
    expect(filterPlacesByText(places, 'vo van tan').map((p) => p.id)).toEqual(['p002']);
    expect(filterPlacesByText(places, 'bến thành').map((p) => p.id)).toEqual(['p003']);
  });

  it('paginates lists accurately and clamps out-of-range pages', () => {
    const items = Array.from({ length: 26 }, (_, i) => i + 1);
    const page1 = paginateItems(items, 1, 12);
    expect(page1).toMatchObject({
      page: 1,
      totalPages: 3,
      totalItems: 26,
      startIndex: 1,
      endIndex: 12,
    });
    expect(page1.items).toHaveLength(12);

    const page3 = paginateItems(items, 99, 12);
    expect(page3).toMatchObject({
      page: 3,
      totalPages: 3,
      startIndex: 25,
      endIndex: 26,
    });
    expect(page3.items).toEqual([25, 26]);

    const empty = paginateItems([], 2, 12);
    expect(empty).toMatchObject({
      page: 1,
      totalPages: 1,
      totalItems: 0,
      startIndex: 0,
      endIndex: 0,
    });
  });

  it('builds compact pagination tokens with ellipses for large page counts', () => {
    expect(buildPageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageNumbers(1, 13)).toEqual([1, 2, 'ellipsis', 13]);
    expect(buildPageNumbers(6, 13)).toEqual([1, 'ellipsis', 5, 6, 7, 'ellipsis', 13]);
    expect(buildPageNumbers(13, 13)).toEqual([1, 'ellipsis', 12, 13]);
  });

  it('resolves Vietnam weekday (UTC+7) across UTC midnight boundaries', () => {
    // Saturday 2026-12-12 18:00 UTC is Sunday 2026-12-13 01:00 in Vietnam (UTC+7)
    expect(getVietnamWeekday(new Date('2026-12-12T18:00:00Z'))).toBe('sun');
    // Sunday 2026-12-13 02:00 UTC is Sunday 09:00 in Vietnam
    expect(getVietnamWeekday(new Date('2026-12-13T02:00:00Z'))).toBe('sun');
    // Monday 2026-12-14 00:00 UTC is Monday 07:00 in Vietnam
    expect(getVietnamWeekday(new Date('2026-12-14T00:00:00Z'))).toBe('mon');
  });
});
