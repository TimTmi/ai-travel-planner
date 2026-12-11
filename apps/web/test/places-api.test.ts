import { describe, expect, it } from 'vitest';
import {
  buildOsmEmbedUrl,
  buildOsmViewUrl,
  buildPlacesQuery,
  formatMenuKindVi,
  formatOpeningPeriod,
  formatPriceLevel,
  getPlaceDetailApi,
  searchPlacesApi,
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
