import { describe, expect, it } from 'vitest';
import { fixtureCatalog } from '../../test/helpers/fixture';
import type { PlaceCatalog } from '../catalog/place-catalog';
import { computeCost, stopItem } from './cost';
import type { MemberLabel, MenuItem, Stop } from './types';

const catalog = fixtureCatalog();

const SAT = '2026-12-12';

/** A stop at `placeId` with the items chosen per member; the time plays no part in the cost. */
function stop(placeId: string, items: Stop['items']): Stop {
  return { placeId, date: SAT, start: 600, end: 660, items };
}

function cost(stops: Stop[], members: MemberLabel[], from: Pick<PlaceCatalog, 'item'> = catalog) {
  return computeCost({ stops }, members, from);
}

describe('computeCost', () => {
  describe('a ticketed place: the ticket is a menu item, ticketPriceVnd is never added', () => {
    it('charges p001 (ticket 60,000) exactly once when its ticket item is chosen', () => {
      expect(catalog.get('p001')?.ticketPriceVnd).toBe(60000);
      expect(cost([stop('p001', { m1: ['p001-m1'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 60000 },
        totalVnd: 60000,
      });
    });

    it('charges p037 (ticket 60,000) the ticket plus an extra, not the ticket twice', () => {
      // p037-m1 is the 60,000 ticket, p037-m4 the 50,000 capybara area.
      expect(cost([stop('p037', { m1: ['p037-m1', 'p037-m4'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 110000 },
        totalVnd: 110000,
      });
    });

    it('charges nothing at a ticketed place where no item is chosen (missing-ticket is A3 rule 6)', () => {
      expect(cost([stop('p001', {})], ['m1'])).toEqual({ perMemberVnd: { m1: 0 }, totalVnd: 0 });
      expect(cost([stop('p001', { m1: [] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 0 },
        totalVnd: 0,
      });
    });

    it('charges only the extra at p037 when no ticket is chosen, never adding the ticket price', () => {
      // p037-m5 is 4,000 motorbike parking; the missing ticket is A3 rule 6's to report.
      expect(cost([stop('p037', { m1: ['p037-m5'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 4000 },
        totalVnd: 4000,
      });
    });
  });

  it('sums several items for one member at the café p128', () => {
    // 35,000 + 39,000 + 59,000
    expect(cost([stop('p128', { m1: ['p128-m1', 'p128-m2', 'p128-m5'] })], ['m1'])).toEqual({
      perMemberVnd: { m1: 133000 },
      totalVnd: 133000,
    });
  });

  it('sums per member across stops, and the total is the sum of the members', () => {
    const stops = [
      stop('p001', { m1: ['p001-m1'], m2: ['p001-m3'] }), // 60,000 and the free student ticket
      stop('p128', { m1: ['p128-m3'], m2: ['p128-m1', 'p128-m5'] }), // 45,000 and 35,000 + 59,000
    ];
    expect(cost(stops, ['m1', 'm2'])).toEqual({
      perMemberVnd: { m1: 105000, m2: 94000 },
      totalVnd: 199000,
    });
  });

  it('lists every member of the request, with 0 for a member with no items (joined later)', () => {
    expect(cost([stop('p001', { m1: ['p001-m1'] })], ['m1', 'm2', 'm3'])).toEqual({
      perMemberVnd: { m1: 60000, m2: 0, m3: 0 },
      totalVnd: 60000,
    });
  });

  it('lists every member with 0 for an empty schedule', () => {
    expect(cost([], ['m1', 'm2'])).toEqual({ perMemberVnd: { m1: 0, m2: 0 }, totalVnd: 0 });
  });

  it('counts an item chosen twice for one member twice (repeating an item is the quantity)', () => {
    expect(cost([stop('p128', { m1: ['p128-m1', 'p128-m1'] })], ['m1'])).toEqual({
      perMemberVnd: { m1: 70000 },
      totalVnd: 70000,
    });
  });

  describe('items A3 rule 1 reports: priced at 0 so a run mid-repair still gets an answer', () => {
    it('skips an item id the catalog does not know, and does not throw', () => {
      expect(cost([stop('p001', { m1: ['p001-m99', 'p001-m1'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 60000 },
        totalVnd: 60000,
      });
    });

    it("skips an item of another place than the stop's (p128's coffee at p001)", () => {
      expect(cost([stop('p001', { m1: ['p128-m1'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 0 },
        totalVnd: 0,
      });
    });

    it('skips the items of a stop whose place the catalog does not know', () => {
      expect(cost([stop('p999', { m1: ['p001-m1'] })], ['m1'])).toEqual({
        perMemberVnd: { m1: 0 },
        totalVnd: 0,
      });
    });
  });

  it('leaves out a label that is not a member of the request (m9 is a schema violation in A3)', () => {
    const summary = cost([stop('p001', { m1: ['p001-m1'], m9: ['p001-m2'] })], ['m1']);
    expect(summary).toEqual({ perMemberVnd: { m1: 60000 }, totalVnd: 60000 });
    expect(Object.keys(summary.perMemberVnd)).toEqual(['m1']);
  });

  it('returns integer VND, with prices such as 193,320 summed exactly', () => {
    const items = new Map<string, MenuItem>([
      ['p500-m1', { id: 'p500-m1', placeId: 'p500', name: 'Set', kind: 'food', priceVnd: 193320 }],
      ['p500-m2', { id: 'p500-m2', placeId: 'p500', name: 'Tea', kind: 'drink', priceVnd: 12345 }],
    ]);
    const summary = cost(
      [stop('p500', { m1: ['p500-m1', 'p500-m2'], m2: ['p500-m1'] })],
      ['m1', 'm2'],
      { item: (id) => items.get(id) },
    );
    expect(summary).toEqual({ perMemberVnd: { m1: 205665, m2: 193320 }, totalVnd: 398985 });
    for (const value of [...Object.values(summary.perMemberVnd), summary.totalVnd]) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });
});

describe('stopItem', () => {
  it("returns the item when it belongs to the stop's place", () => {
    expect(stopItem(catalog, { placeId: 'p001' }, 'p001-m1')).toMatchObject({
      id: 'p001-m1',
      placeId: 'p001',
      priceVnd: 60000,
    });
  });

  it('returns undefined for an item id the catalog does not know', () => {
    expect(stopItem(catalog, { placeId: 'p001' }, 'p001-m99')).toBeUndefined();
  });

  it('returns undefined for an item of another place, the same call A3 rule 1 makes', () => {
    expect(stopItem(catalog, { placeId: 'p001' }, 'p128-m1')).toBeUndefined();
  });
});
