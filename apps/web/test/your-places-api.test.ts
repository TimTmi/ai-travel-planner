import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../src/lib/api-client';
import {
  formatYourPlacesProblem,
  groupCheckInsByPlace,
  type MyCheckInEntry,
  type MyReviewEntry,
  type PlaceRef,
} from '../src/lib/your-places-api';

const PLACE_A: PlaceRef = {
  placeId: 'p001',
  name: 'Bảo tàng Chứng tích Chiến tranh',
  nameEn: 'War Remnants Museum',
  category: 'museum',
  categoryVi: 'Bảo tàng',
  district: 'Quận 3',
  address: '28 Võ Văn Tần, Quận 3',
  lat: 10.7795,
  lon: 106.692,
};

const PLACE_B: PlaceRef = {
  placeId: 'p002',
  name: 'Bảo tàng Lịch sử TP.HCM',
  nameEn: 'Museum of Vietnamese History',
  category: 'museum',
  categoryVi: 'Bảo tàng',
  district: 'Quận 1',
  address: '2 Nguyễn Bỉnh Khiêm, Quận 1',
  lat: 10.788,
  lon: 106.7048,
};

describe('groupCheckInsByPlace', () => {
  it('groups multiple check-ins per place, preserves latest timestamp, attaches review, and sorts newest first', () => {
    const checkIns: MyCheckInEntry[] = [
      { id: 'c1', placeId: 'p001', checkedInAt: '2026-12-20T08:00:00.000Z', place: PLACE_A },
      { id: 'c2', placeId: 'p002', checkedInAt: '2026-12-22T10:00:00.000Z', place: PLACE_B },
      { id: 'c3', placeId: 'p001', checkedInAt: '2026-12-23T09:30:00.000Z', place: PLACE_A },
    ];
    const reviews: MyReviewEntry[] = [
      {
        id: 'r1',
        placeId: 'p001',
        stars: 5,
        text: 'Rất hay',
        createdAt: '2026-12-23T09:35:00.000Z',
        updatedAt: '2026-12-23T09:35:00.000Z',
        place: PLACE_A,
      },
    ];

    const result = groupCheckInsByPlace(checkIns, reviews);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      placeId: 'p001',
      visitCount: 2,
      latestCheckedInAt: '2026-12-23T09:30:00.000Z',
    });
    expect(result[0]?.review?.stars).toBe(5);
    expect(result[1]).toMatchObject({
      placeId: 'p002',
      visitCount: 1,
      latestCheckedInAt: '2026-12-22T10:00:00.000Z',
      review: null,
    });
  });

  it('returns an empty list when there are no check-ins', () => {
    expect(groupCheckInsByPlace([])).toEqual([]);
  });
});

describe('formatYourPlacesProblem', () => {
  it('maps check-in-required to a clear Vietnamese rule P2 message', () => {
    const err = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/check-in-required',
      title: 'Check-in required',
      status: 409,
      detail: 'Must check in first',
    });
    expect(formatYourPlacesProblem(err, 'Lỗi')).toContain('Check-in');
  });

  it('maps validation errors to a clear Vietnamese message', () => {
    const err = new ApiProblemError({
      type: 'https://ai-travel-planner.example/problems/validation',
      title: 'Invalid request',
      status: 400,
      detail: '1 field is invalid',
    });
    expect(formatYourPlacesProblem(err, 'Lỗi')).toContain('1 đến 5');
  });
});
