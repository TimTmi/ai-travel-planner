import { Controller, Get, Param, Query } from '@nestjs/common';
import type { PlaceFilters } from '../catalog/search';
import { CATEGORIES, type Category, type PriceLevel, type Weekday } from '../domain/types';
import { ProblemException, type ProblemErrorItem } from '../problems/problem.exception';
import {
  PlacesService,
  type PlaceDetailResponse,
  type PlacesSearchResponse,
} from './places.service';

const ALLOWED_CATEGORIES = new Set<string>(CATEGORIES);
const OPEN_AT_PATTERN = /^(mon|tue|wed|thu|fri|sat|sun)-([01]\d|2[0-3]):([0-5]\d)$/;

function parseQueryFilters(query: Record<string, unknown>): PlaceFilters {
  const errors: ProblemErrorItem[] = [];
  const filters: PlaceFilters = {};

  if (query['category'] !== undefined) {
    const raw = query['category'];
    if (typeof raw === 'string' && ALLOWED_CATEGORIES.has(raw)) {
      filters.category = raw as Category;
    } else {
      errors.push({
        pointer: '',
        detail: `query parameter "category" must be one of: ${CATEGORIES.join(', ')}`,
      });
    }
  }

  if (query['district'] !== undefined) {
    const raw = query['district'];
    if (typeof raw === 'string' && raw.length > 0) {
      filters.district = raw;
    } else {
      errors.push({
        pointer: '',
        detail: 'query parameter "district" must be a non-empty string',
      });
    }
  }

  if (query['priceLevel'] !== undefined) {
    const raw = query['priceLevel'];
    if (typeof raw === 'string' && (raw === '1' || raw === '2' || raw === '3' || raw === '4')) {
      filters.priceLevel = Number(raw) as PriceLevel;
    } else {
      errors.push({
        pointer: '',
        detail: 'query parameter "priceLevel" must be an integer 1, 2, 3, or 4',
      });
    }
  }

  if (query['openAt'] !== undefined) {
    const raw = query['openAt'];
    const match = typeof raw === 'string' ? OPEN_AT_PATTERN.exec(raw) : null;
    if (match?.[1] && match[2] && match[3]) {
      filters.openAt = {
        weekday: match[1] as Weekday,
        minute: Number(match[2]) * 60 + Number(match[3]),
      };
    } else {
      errors.push({
        pointer: '',
        detail:
          'query parameter "openAt" must be "<weekday>-<HH:MM>" with weekday mon..sun and time 00:00..23:59',
      });
    }
  }

  if (errors.length > 0) {
    throw new ProblemException(
      'validation',
      `${errors.length} query ${errors.length === 1 ? 'parameter is' : 'parameters are'} invalid`,
      { errors },
    );
  }

  return filters;
}

// docs/contract/places.md. Public read-only endpoints over the shared checked place catalog.
@Controller('v1/places')
export class PlacesController {
  constructor(private readonly places: PlacesService) {}

  @Get()
  search(@Query() query: Record<string, unknown>): PlacesSearchResponse {
    const filters = parseQueryFilters(query);
    return this.places.search(filters);
  }

  @Get(':id')
  getOne(@Param('id') id: string): PlaceDetailResponse {
    const detail = this.places.getDetail(id);
    if (!detail) {
      throw new ProblemException('not-found', 'The requested resource was not found.');
    }
    return detail;
  }
}
