import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { parseClock } from '../domain/clock';
import {
  CATEGORIES,
  INTERESTS,
  MENU_ITEM_KINDS,
  WEEKDAYS,
  type MenuItem,
  type Place,
  type PlaceImage,
  type WeeklyHours,
} from '../domain/types';
import { InMemoryPlaceCatalog, type PlaceCatalog } from './place-catalog';

// The only code that knows the published format of data/ (data/README.md). It checks the three
// files with zod and maps them onto our domain types; nothing else reads data/ directly.

const clock = z.string().regex(/^\d{2}:\d{2}$/);
const period = z.tuple([clock, clock]);
const vnd = z.number().int().nonnegative();

const COMMONS_FILE_PREFIX = 'https://commons.wikimedia.org/wiki/File:';
const UNKNOWN_LICENSE_PATTERN = /^(chưa\s*rõ|unknown)/i;

const publishedImage = z.object({
  file: z.string().optional(),
  author: z.string().nullable().optional().default(null),
  license: z.string().nullable().optional().default(null),
  license_url: z.string().nullable().optional().default(null),
  page: z.string().nullable().optional().default(null),
});

const publishedPlace = z.object({
  id: z.string().min(1),
  name: z.string(),
  name_en: z.string().nullable(),
  category: z.enum(CATEGORIES),
  category_vi: z.string(),
  district: z.string(),
  address: z.string(),
  lat: z.number(),
  lon: z.number(),
  description: z.string(),
  indoor_outdoor: z.enum(['indoor', 'outdoor']),
  ticket_price_vnd: vnd,
  price_level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  typical_duration_min: z.number().int().positive(),
  opening_hours: z.record(z.enum(WEEKDAYS), z.array(period)),
  opening_hours_note: z.string().nullable(),
  interests: z.array(z.enum(INTERESTS)),
  images: z.array(publishedImage).optional().default([]),
  sources: z.array(z.object({ url: z.string(), covers: z.array(z.string()) })),
});

const publishedItem = z.object({
  item_id: z.string().min(1),
  place_id: z.string().min(1),
  name: z.string(),
  kind: z.enum(MENU_ITEM_KINDS),
  price_vnd: vnd,
});

const publishedMatrix = z
  .object({
    place_ids: z.array(z.string()),
    // eval/README.md, "Travel times": minutes >= 0, or null when there is no known route.
    minutes: z.array(z.array(z.number().nonnegative().nullable())),
  })
  .refine(
    (m) =>
      m.minutes.length === m.place_ids.length &&
      m.minutes.every((row) => row.length === m.place_ids.length),
    'minutes must be a square matrix over place_ids',
  );

function readJson(dataDir: string, file: string): unknown {
  return JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
}

function toHours(published: z.infer<typeof publishedPlace>['opening_hours']): WeeklyHours {
  const hours = {} as WeeklyHours;
  for (const day of WEEKDAYS) {
    hours[day] = (published[day] ?? []).map(([opens, closes]) => ({
      opens: parseClock(opens),
      closes: parseClock(closes),
    }));
  }
  return hours;
}

export function toUsableImages(rawImages: z.infer<typeof publishedImage>[]): PlaceImage[] {
  const usable: PlaceImage[] = [];
  for (const image of rawImages) {
    const page = image.page?.trim() ?? '';
    const author = image.author?.trim() ?? '';
    const license = image.license?.trim() ?? '';

    if (!page.startsWith(COMMONS_FILE_PREFIX)) continue;
    if (!author || !license || UNKNOWN_LICENSE_PATTERN.test(license)) continue;

    const filePart = page.slice(COMMONS_FILE_PREFIX.length);
    if (!filePart || filePart.includes('?') || filePart.includes('#')) continue;

    const licenseUrl = image.license_url?.trim() || null;
    usable.push({
      url: `https://commons.wikimedia.org/wiki/Special:FilePath/${filePart}?width=800`,
      author,
      license,
      licenseUrl,
      page,
    });
  }
  return usable;
}

function toPlace(p: z.infer<typeof publishedPlace>): Place {
  return {
    id: p.id,
    name: p.name,
    nameEn: p.name_en,
    category: p.category,
    categoryVi: p.category_vi,
    district: p.district,
    address: p.address,
    lat: p.lat,
    lon: p.lon,
    description: p.description,
    indoorOutdoor: p.indoor_outdoor,
    ticketPriceVnd: p.ticket_price_vnd,
    priceLevel: p.price_level,
    typicalDurationMin: p.typical_duration_min,
    openingHours: toHours(p.opening_hours),
    openingHoursNote: p.opening_hours_note,
    interests: p.interests,
    images: toUsableImages(p.images),
    sources: p.sources,
  };
}

function toItem(m: z.infer<typeof publishedItem>): MenuItem {
  return { id: m.item_id, placeId: m.place_id, name: m.name, kind: m.kind, priceVnd: m.price_vnd };
}

/** Reads places.json, menu_items.json and travel_time_matrix.json from a folder in the published format. */
export function loadCatalog(dataDir: string): PlaceCatalog {
  const places = z.array(publishedPlace).parse(readJson(dataDir, 'places.json')).map(toPlace);
  const items = z.array(publishedItem).parse(readJson(dataDir, 'menu_items.json')).map(toItem);
  const matrix = publishedMatrix.parse(readJson(dataDir, 'travel_time_matrix.json'));
  return new InMemoryPlaceCatalog(places, items, {
    placeIds: matrix.place_ids,
    minutes: matrix.minutes,
  });
}
