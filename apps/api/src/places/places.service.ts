import { Inject, Injectable } from '@nestjs/common';
import { PLACE_CATALOG, type PlaceCatalog } from '../catalog/place-catalog';
import { searchPlaces, type PlaceFilters } from '../catalog/search';
import { formatClock } from '../domain/clock';
import {
  WEEKDAYS,
  type Category,
  type IndoorOutdoor,
  type Interest,
  type MenuItemKind,
  type Place,
  type PlaceImage,
  type PlaceSource,
  type PriceLevel,
  type Weekday,
  type WeeklyHours,
} from '../domain/types';

export type SerializedOpeningHours = Record<Weekday, [string, string][]>;

export interface PlaceSummaryResponse {
  id: string;
  name: string;
  nameEn: string | null;
  category: Category;
  categoryVi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  indoorOutdoor: IndoorOutdoor;
  ticketPriceVnd: number;
  priceLevel: PriceLevel;
  typicalDurationMin: number;
  openingHours: SerializedOpeningHours;
  interests: Interest[];
  isCandidate: boolean;
}

export interface PlaceMenuItemResponse {
  id: string;
  name: string;
  kind: MenuItemKind;
  priceVnd: number;
}

export interface PlaceDetailResponse extends PlaceSummaryResponse {
  description: string;
  openingHoursNote: string | null;
  images: PlaceImage[];
  sources: PlaceSource[];
  menu: PlaceMenuItemResponse[];
}

export interface PlaceFiltersMeta {
  categories: { value: Category; labelVi: string }[];
  districts: string[];
  priceLevels: PriceLevel[];
}

export interface PlacesSearchResponse {
  places: PlaceSummaryResponse[];
  filters: PlaceFiltersMeta;
}

function serializeOpeningHours(hours: WeeklyHours): SerializedOpeningHours {
  const result = {} as SerializedOpeningHours;
  for (const day of WEEKDAYS) {
    result[day] = hours[day].map(({ opens, closes }) => [formatClock(opens), formatClock(closes)]);
  }
  return result;
}

@Injectable()
export class PlacesService {
  private readonly cachedFilters: PlaceFiltersMeta;

  constructor(@Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog) {
    this.cachedFilters = this.computeFilters();
  }

  search(filters: PlaceFilters): PlacesSearchResponse {
    const places = searchPlaces(this.catalog, filters).map((place) => this.toSummary(place));
    return {
      places,
      filters: this.cachedFilters,
    };
  }

  getDetail(id: string): PlaceDetailResponse | null {
    const place = this.catalog.get(id);
    if (!place) return null;

    const menu: PlaceMenuItemResponse[] = this.catalog.menu(place.id).map((item) => ({
      id: item.id,
      name: item.name,
      kind: item.kind,
      priceVnd: item.priceVnd,
    }));

    return {
      ...this.toSummary(place),
      description: place.description,
      openingHoursNote: place.openingHoursNote,
      images: place.images,
      sources: place.sources,
      menu,
    };
  }

  private toSummary(place: Place): PlaceSummaryResponse {
    return {
      id: place.id,
      name: place.name,
      nameEn: place.nameEn,
      category: place.category,
      categoryVi: place.categoryVi,
      district: place.district,
      address: place.address,
      lat: place.lat,
      lon: place.lon,
      indoorOutdoor: place.indoorOutdoor,
      ticketPriceVnd: place.ticketPriceVnd,
      priceLevel: place.priceLevel,
      typicalDurationMin: place.typicalDurationMin,
      openingHours: serializeOpeningHours(place.openingHours),
      interests: [...place.interests],
      isCandidate: this.catalog.isCandidate(place),
    };
  }

  private computeFilters(): PlaceFiltersMeta {
    const categoryMap = new Map<Category, string>();
    const districtSet = new Set<string>();
    const priceSet = new Set<PriceLevel>();

    for (const place of this.catalog.places()) {
      if (!categoryMap.has(place.category)) {
        categoryMap.set(place.category, place.categoryVi);
      }
      districtSet.add(place.district);
      priceSet.add(place.priceLevel);
    }

    const categories = Array.from(categoryMap.entries())
      .map(([value, labelVi]) => ({ value, labelVi }))
      .sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));

    const districts = Array.from(districtSet).sort((a, b) => a.localeCompare(b, 'vi'));
    const priceLevels = Array.from(priceSet).sort((a, b) => a - b);

    return { categories, districts, priceLevels };
  }
}
