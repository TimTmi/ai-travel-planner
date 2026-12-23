import { Inject, Injectable } from '@nestjs/common';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import type { Category, Place } from '../domain/types';
import { PrismaService } from '../prisma.service';
import { ProblemException } from '../problems/problem.exception';

export interface PlaceRefResponse {
  placeId: string;
  name: string;
  nameEn: string | null;
  category: Category;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
}

export interface WantToGoResponse {
  placeId: string;
  createdAt: string;
}

export interface CheckInResponse {
  id: string;
  placeId: string;
  checkedInAt: string;
}

export interface ReviewResponse {
  id: string;
  placeId: string;
  stars: number;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicReviewResponse extends ReviewResponse {
  authorLabel: string;
  isMine: boolean;
}

export interface PlaceReviewsListResponse {
  placeId: string;
  averageStars: number | null;
  count: number;
  reviews: PublicReviewResponse[];
}

export interface MyWantToGoEntry extends WantToGoResponse {
  place: PlaceRefResponse;
}

export interface MyCheckInEntry extends CheckInResponse {
  place: PlaceRefResponse;
}

export interface MyReviewEntry extends ReviewResponse {
  place: PlaceRefResponse;
}

export interface MyPlacesResponse {
  wantToGo: MyWantToGoEntry[];
  checkIns: MyCheckInEntry[];
  reviews: MyReviewEntry[];
}

function toPlaceRef(place: Place): PlaceRefResponse {
  return {
    placeId: place.id,
    name: place.name,
    nameEn: place.nameEn,
    category: place.category,
    categoryVi: place.categoryVi,
    district: place.district,
    address: place.address,
    lat: place.lat,
    lon: place.lon,
  };
}

function formatReviewAuthorLabel(displayName: string | null, isMine: boolean): string {
  const trimmed = displayName?.trim() ?? '';
  if (trimmed.length > 0) return trimmed;
  return isMine ? 'Bạn' : 'Thành viên';
}

@Injectable()
export class YourPlacesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
  ) {}

  private requirePlace(placeId: string): Place {
    const place = this.catalog.get(placeId);
    if (!place) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    return place;
  }

  private async ensureUser(userId: string): Promise<void> {
    await this.prisma.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
    });
  }

  async getMyPlaces(userId: string): Promise<MyPlacesResponse> {
    const [wantRows, checkInRows, reviewRows] = await Promise.all([
      this.prisma.wantToGo.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.checkIn.findMany({
        where: { userId },
        orderBy: { checkedInAt: 'desc' },
      }),
      this.prisma.review.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const wantToGo: MyWantToGoEntry[] = [];
    for (const row of wantRows) {
      const place = this.catalog.get(row.placeId);
      if (!place) continue;
      wantToGo.push({
        placeId: row.placeId,
        createdAt: row.createdAt.toISOString(),
        place: toPlaceRef(place),
      });
    }

    const checkIns: MyCheckInEntry[] = [];
    for (const row of checkInRows) {
      const place = this.catalog.get(row.placeId);
      if (!place) continue;
      checkIns.push({
        id: row.id,
        placeId: row.placeId,
        checkedInAt: row.checkedInAt.toISOString(),
        place: toPlaceRef(place),
      });
    }

    const reviews: MyReviewEntry[] = [];
    for (const row of reviewRows) {
      const place = this.catalog.get(row.placeId);
      if (!place) continue;
      reviews.push({
        id: row.id,
        placeId: row.placeId,
        stars: row.stars,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        place: toPlaceRef(place),
      });
    }

    return { wantToGo, checkIns, reviews };
  }

  async addWantToGo(userId: string, placeId: string): Promise<WantToGoResponse> {
    this.requirePlace(placeId);
    await this.ensureUser(userId);
    const row = await this.prisma.wantToGo.upsert({
      where: { userId_placeId: { userId, placeId } },
      create: { userId, placeId },
      update: {},
    });
    return {
      placeId: row.placeId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async removeWantToGo(userId: string, placeId: string): Promise<void> {
    this.requirePlace(placeId);
    await this.prisma.wantToGo.deleteMany({
      where: { userId, placeId },
    });
  }

  async checkIn(userId: string, placeId: string): Promise<CheckInResponse> {
    this.requirePlace(placeId);
    await this.ensureUser(userId);
    const row = await this.prisma.checkIn.create({
      data: { userId, placeId },
    });
    return {
      id: row.id,
      placeId: row.placeId,
      checkedInAt: row.checkedInAt.toISOString(),
    };
  }

  async listPlaceReviews(
    placeId: string,
    callerId: string | null,
  ): Promise<PlaceReviewsListResponse> {
    this.requirePlace(placeId);
    const rows = await this.prisma.review.findMany({
      where: { placeId },
      orderBy: { updatedAt: 'desc' },
      include: { user: { select: { displayName: true } } },
    });

    const count = rows.length;
    const averageStars =
      count === 0
        ? null
        : Math.round((rows.reduce((sum, row) => sum + row.stars, 0) / count) * 10) / 10;

    return {
      placeId,
      averageStars,
      count,
      reviews: rows.map((row) => {
        const isMine = callerId !== null && row.userId.toLowerCase() === callerId;
        return {
          id: row.id,
          placeId: row.placeId,
          authorLabel: formatReviewAuthorLabel(row.user.displayName, isMine),
          isMine,
          stars: row.stars,
          text: row.text,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        };
      }),
    };
  }

  /**
   * Rule P2 (docs/contract/your-places.md §8): checks catalog existence and prior check-in before
   * reading the request body so 401 -> 404 -> 409 -> invalid-json -> validation holds.
   */
  async assertCanReview(userId: string, placeId: string): Promise<void> {
    this.requirePlace(placeId);
    const existing = await this.prisma.checkIn.findFirst({
      where: { userId, placeId },
      select: { id: true },
    });
    if (!existing) {
      throw new ProblemException(
        'check-in-required',
        'You must check in at this place before submitting a review.',
      );
    }
  }

  async upsertReview(
    userId: string,
    placeId: string,
    stars: number,
    text: string,
  ): Promise<ReviewResponse> {
    this.requirePlace(placeId);
    await this.ensureUser(userId);
    const row = await this.prisma.review.upsert({
      where: { userId_placeId: { userId, placeId } },
      create: { userId, placeId, stars, text },
      update: { stars, text },
    });
    return {
      id: row.id,
      placeId: row.placeId,
      stars: row.stars,
      text: row.text,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
