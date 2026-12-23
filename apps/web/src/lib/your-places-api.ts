import { apiFetch, ApiProblemError, type ApiFetchOptions } from './api-client';
import { formatProblemMessage } from './groups-api';

export interface PlaceRef {
  placeId: string;
  name: string;
  nameEn: string | null;
  category: string;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
}

export interface WantToGoItem {
  placeId: string;
  createdAt: string;
}

export interface CheckInItem {
  id: string;
  placeId: string;
  checkedInAt: string;
}

export interface ReviewItem {
  id: string;
  placeId: string;
  stars: number;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicReviewItem extends ReviewItem {
  authorLabel: string;
  isMine: boolean;
}

export interface PlaceReviewsList {
  placeId: string;
  averageStars: number | null;
  count: number;
  reviews: PublicReviewItem[];
}

export interface MyWantToGoEntry extends WantToGoItem {
  place: PlaceRef;
}

export interface MyCheckInEntry extends CheckInItem {
  place: PlaceRef;
}

export interface MyReviewEntry extends ReviewItem {
  place: PlaceRef;
}

export interface MyPlacesData {
  wantToGo: MyWantToGoEntry[];
  checkIns: MyCheckInEntry[];
  reviews: MyReviewEntry[];
}

export interface VisitedPlaceSummary {
  placeId: string;
  place: PlaceRef;
  visitCount: number;
  latestCheckedInAt: string;
  review: MyReviewEntry | null;
}

export type YourPlacesApiConfig = Pick<ApiFetchOptions, 'baseUrl' | 'fetchImpl'>;

export function groupCheckInsByPlace(
  checkIns: MyCheckInEntry[],
  reviews: MyReviewEntry[] = [],
): VisitedPlaceSummary[] {
  const reviewByPlace = new Map<string, MyReviewEntry>(reviews.map((r) => [r.placeId, r]));
  const grouped = new Map<string, VisitedPlaceSummary>();

  for (const entry of checkIns) {
    const existing = grouped.get(entry.placeId);
    if (!existing) {
      grouped.set(entry.placeId, {
        placeId: entry.placeId,
        place: entry.place,
        visitCount: 1,
        latestCheckedInAt: entry.checkedInAt,
        review: reviewByPlace.get(entry.placeId) ?? null,
      });
    } else {
      existing.visitCount += 1;
      if (entry.checkedInAt > existing.latestCheckedInAt) {
        existing.latestCheckedInAt = entry.checkedInAt;
      }
    }
  }

  return Array.from(grouped.values()).sort((a, b) =>
    b.latestCheckedInAt.localeCompare(a.latestCheckedInAt),
  );
}

export function formatYourPlacesProblem(error: unknown, fallback: string): string {
  if (error instanceof ApiProblemError) {
    if (error.problem.type.endsWith('/check-in-required')) {
      return 'Bạn cần Check-in tại địa điểm này trước khi viết đánh giá.';
    }
    if (error.problem.type.endsWith('/validation')) {
      return 'Vui lòng chọn số sao từ 1 đến 5 và giữ nhận xét tối đa 1.000 ký tự.';
    }
  }
  return formatProblemMessage(error, fallback);
}

export async function getMyPlacesApi(
  accessToken: string,
  config?: YourPlacesApiConfig,
): Promise<MyPlacesData> {
  return apiFetch<MyPlacesData>('/v1/me/places', {
    method: 'GET',
    accessToken,
    ...config,
  });
}

export async function addWantToGoApi(
  accessToken: string,
  placeId: string,
  config?: YourPlacesApiConfig,
): Promise<WantToGoItem> {
  return apiFetch<WantToGoItem>(`/v1/me/want-to-go/${encodeURIComponent(placeId)}`, {
    method: 'PUT',
    accessToken,
    ...config,
  });
}

export async function removeWantToGoApi(
  accessToken: string,
  placeId: string,
  config?: YourPlacesApiConfig,
): Promise<void> {
  await apiFetch<undefined>(`/v1/me/want-to-go/${encodeURIComponent(placeId)}`, {
    method: 'DELETE',
    accessToken,
    ...config,
  });
}

export async function checkInPlaceApi(
  accessToken: string,
  placeId: string,
  config?: YourPlacesApiConfig,
): Promise<CheckInItem> {
  return apiFetch<CheckInItem>(`/v1/places/${encodeURIComponent(placeId)}/check-in`, {
    method: 'POST',
    accessToken,
    ...config,
  });
}

export async function getPlaceReviewsApi(
  placeId: string,
  accessToken?: string | null,
  config?: YourPlacesApiConfig,
): Promise<PlaceReviewsList> {
  return apiFetch<PlaceReviewsList>(`/v1/places/${encodeURIComponent(placeId)}/reviews`, {
    method: 'GET',
    ...(accessToken ? { accessToken } : {}),
    ...config,
  });
}

export async function upsertPlaceReviewApi(
  accessToken: string,
  placeId: string,
  input: { stars: number; text: string },
  config?: YourPlacesApiConfig,
): Promise<ReviewItem> {
  return apiFetch<ReviewItem>(`/v1/places/${encodeURIComponent(placeId)}/review`, {
    method: 'POST',
    accessToken,
    body: input,
    ...config,
  });
}
