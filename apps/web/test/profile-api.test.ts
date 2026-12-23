import { describe, expect, it } from 'vitest';
import {
  getMyProfile,
  INTEREST_OPTIONS,
  toggleInterest,
  updateMyProfile,
} from '../src/lib/profile-api';

const EXPECTED_TAGS = [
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
];

const USER_ID = '7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68';

describe('profile-api helpers', () => {
  it('exposes the exact 17 interest tags from the contract with unique ids', () => {
    const ids = INTEREST_OPTIONS.map((item) => item.id);
    expect(ids).toHaveLength(17);
    expect(ids).toEqual(EXPECTED_TAGS);
    expect(new Set(ids).size).toBe(17);
  });

  it('toggles tags immutably without introducing duplicates', () => {
    const added = toggleInterest(['food'], 'cafe');
    expect(added).toEqual(['food', 'cafe']);
    const removed = toggleInterest(added, 'food');
    expect(removed).toEqual(['cafe']);
  });
});

describe('profile-api HTTP wrappers', () => {
  it('calls GET and PUT /v1/me/profile with Bearer auth, deduplicated interests and a trimmed displayName', async () => {
    const calls: { url: string; method?: string; auth?: string; body?: string }[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method: init?.method,
        auth: headers['Authorization'],
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            userId: USER_ID,
            interests: ['food', 'cafe'],
            displayName: null,
            role: 'MEMBER',
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          userId: USER_ID,
          interests: ['history', 'cafe'],
          displayName: 'Lan',
          role: 'MEMBER',
        }),
        { status: 200 },
      );
    };

    const cfg = { baseUrl: 'https://api.example.test', fetchImpl: mockFetch };

    const loaded = await getMyProfile('tok-1', cfg);
    expect(loaded).toEqual({
      userId: USER_ID,
      interests: ['food', 'cafe'],
      displayName: null,
      role: 'MEMBER',
    });

    const saved = await updateMyProfile(
      'tok-1',
      { interests: ['history', 'cafe', 'history'], displayName: '  Lan ' },
      cfg,
    );
    expect(saved).toEqual({
      userId: USER_ID,
      interests: ['history', 'cafe'],
      displayName: 'Lan',
      role: 'MEMBER',
    });

    await updateMyProfile('tok-1', { interests: [], displayName: '   ' }, cfg);
    await updateMyProfile('tok-1', { interests: [] }, cfg);

    expect(calls).toEqual([
      {
        url: 'https://api.example.test/v1/me/profile',
        method: 'GET',
        auth: 'Bearer tok-1',
        body: undefined,
      },
      {
        url: 'https://api.example.test/v1/me/profile',
        method: 'PUT',
        auth: 'Bearer tok-1',
        body: JSON.stringify({ interests: ['history', 'cafe'], displayName: 'Lan' }),
      },
      {
        url: 'https://api.example.test/v1/me/profile',
        method: 'PUT',
        auth: 'Bearer tok-1',
        // A blank name clears it.
        body: JSON.stringify({ interests: [], displayName: null }),
      },
      {
        url: 'https://api.example.test/v1/me/profile',
        method: 'PUT',
        auth: 'Bearer tok-1',
        // No displayName: the stored name is left unchanged.
        body: JSON.stringify({ interests: [] }),
      },
    ]);
  });
});
