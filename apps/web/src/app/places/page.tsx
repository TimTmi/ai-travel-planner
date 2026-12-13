'use client';

import {
  ArrowRight,
  Clock,
  Compass,
  Home,
  MapPin,
  MoonStar,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  Ticket,
  Trees,
  Utensils,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CategoryBadge, getCategoryVisual } from '../../components/ui/category-visuals';
import { EmptyState } from '../../components/ui/empty-state';
import { Pagination } from '../../components/ui/pagination';
import { PlaceCardSkeletonGrid } from '../../components/ui/skeleton';
import { formatProblemMessage, formatVnd } from '../../lib/groups-api';
import {
  filterPlacesByText,
  formatPriceLevel,
  interestLabelVi,
  paginateItems,
  searchPlacesApi,
  WEEKDAY_OPTIONS,
  type PlaceFiltersMeta,
  type PlaceSummary,
  type PriceLevel,
  type WeekdayCode,
} from '../../lib/places-api';

const PAGE_SIZE = 12;

export default function PlacesPage() {
  const [searchText, setSearchText] = useState('');
  const [category, setCategory] = useState('');
  const [district, setDistrict] = useState('');
  const [priceLevel, setPriceLevel] = useState<PriceLevel | ''>('');
  const [openWeekday, setOpenWeekday] = useState<WeekdayCode | ''>('');
  const [openTime, setOpenTime] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [places, setPlaces] = useState<PlaceSummary[] | null>(null);
  const [filtersMeta, setFiltersMeta] = useState<PlaceFiltersMeta>({
    categories: [],
    districts: [],
    priceLevels: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [requestCount, setRequestCount] = useState(0);

  const resultsTopRef = useRef<HTMLDivElement | null>(null);

  const openAt = openWeekday && openTime ? `${openWeekday}-${openTime}` : undefined;

  useEffect(() => {
    let active = true;

    void searchPlacesApi({
      category: category || undefined,
      district: district || undefined,
      priceLevel: priceLevel === '' ? undefined : priceLevel,
      openAt,
    })
      .then((data) => {
        if (!active) return;
        setPlaces(data.places);
        setFiltersMeta(data.filters);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(formatProblemMessage(err, 'Không thể tải danh sách địa điểm. Vui lòng thử lại.'));
        setPlaces([]);
      });

    return () => {
      active = false;
    };
  }, [category, district, priceLevel, openAt, requestCount]);

  const filteredPlaces = useMemo(
    () => (places === null ? null : filterPlacesByText(places, searchText)),
    [places, searchText],
  );

  const paginated = useMemo(
    () => (filteredPlaces === null ? null : paginateItems(filteredPlaces, currentPage, PAGE_SIZE)),
    [filteredPlaces, currentPage],
  );

  const hasActiveFilter = Boolean(
    searchText.trim() || category || district || priceLevel !== '' || openWeekday || openTime,
  );

  const handleReset = () => {
    setSearchText('');
    setCategory('');
    setDistrict('');
    setPriceLevel('');
    setOpenWeekday('');
    setOpenTime('');
    setCurrentPage(1);
  };

  const applyOpenPreset = (day: WeekdayCode, time: string) => {
    setOpenWeekday(day);
    setOpenTime(time);
    setCurrentPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    if (resultsTopRef.current) {
      resultsTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isPresetActive = (day: WeekdayCode, time: string) =>
    openWeekday === day && openTime === time;

  return (
    <div className="animate-fade-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244]">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Danh mục kiểm chứng · TP.HCM</span>
          </span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            Khám phá địa điểm TP.HCM
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Dữ liệu 150 địa điểm đã kiểm chứng giờ mở cửa (kể cả giờ nghỉ trưa và mở qua nửa đêm),
            mức giá và thực đơn chi tiết.
          </p>
        </div>

        {filteredPlaces !== null && (
          <div className="inline-flex items-center gap-2 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/80 px-4 py-2 text-xs font-semibold text-[#095244] tabular-nums">
            <MapPin className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
            <span>{filteredPlaces.length} địa điểm phù hợp</span>
          </div>
        )}
      </div>

      {/* Filter Panel — 2 Spacious Rows */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wider text-stone-500 uppercase">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
          <span>Tìm kiếm &amp; Bộ lọc</span>
        </div>

        {/* Row 1: Search text + Open-at (Weekday & spacious Time input) */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <label htmlFor="filter-search" className="block text-xs font-semibold text-stone-700">
              Tìm nhanh theo tên hoặc địa chỉ
            </label>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                id="filter-search"
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Ví dụ: Dinh Độc Lập, Bến Thành, Cà phê, Võ Văn Tần…"
                className="block w-full rounded-xl border border-stone-300 bg-white py-2.5 pr-9 pl-10 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
              {searchText && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => {
                    setSearchText('');
                    setCurrentPage(1);
                  }}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <span className="block text-xs font-semibold text-stone-700">
              Đang mở cửa lúc (giờ Việt Nam)
            </span>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <select
                aria-label="Chọn thứ trong tuần"
                value={openWeekday}
                onChange={(e) => {
                  setOpenWeekday(e.target.value as WeekdayCode | '');
                  setCurrentPage(1);
                }}
                className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              >
                <option value="">Chọn thứ…</option>
                {WEEKDAY_OPTIONS.map((day) => (
                  <option key={day.code} value={day.code}>
                    {day.label}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label="Chọn giờ mở cửa"
                value={openTime}
                onChange={(e) => {
                  setOpenTime(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full shrink-0 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none sm:w-44"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Category, District, Price Level */}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="filter-category" className="block text-xs font-semibold text-stone-700">
              Loại hình
            </label>
            <select
              id="filter-category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
            >
              <option value="">Tất cả loại hình</option>
              {filtersMeta.categories.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.labelVi}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-district" className="block text-xs font-semibold text-stone-700">
              Quận / Khu vực
            </label>
            <select
              id="filter-district"
              value={district}
              onChange={(e) => {
                setDistrict(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
            >
              <option value="">Tất cả quận</option>
              {filtersMeta.districts.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-price" className="block text-xs font-semibold text-stone-700">
              Mức giá
            </label>
            <select
              id="filter-price"
              value={priceLevel}
              onChange={(e) => {
                const raw = e.target.value;
                setPriceLevel(raw === '' ? '' : (Number(raw) as PriceLevel));
                setCurrentPage(1);
              }}
              className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
            >
              <option value="">Mọi mức giá</option>
              {filtersMeta.priceLevels.map((level) => (
                <option key={level} value={level}>
                  {formatPriceLevel(level)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Presets & Reset Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-stone-500">Gợi ý thử giờ mở cửa:</span>
            <button
              type="button"
              onClick={() => applyOpenPreset('tue', '12:00')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors ${
                isPresetActive('tue', '12:00')
                  ? 'border-[#0D6E5B] bg-[#0D6E5B] text-white'
                  : 'border-stone-200 bg-[#FAF9F6] text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1] hover:text-[#095244]'
              }`}
            >
              <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Trưa Thứ 3 (12:00)</span>
            </button>
            <button
              type="button"
              onClick={() => applyOpenPreset('sat', '14:30')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors ${
                isPresetActive('sat', '14:30')
                  ? 'border-[#0D6E5B] bg-[#0D6E5B] text-white'
                  : 'border-stone-200 bg-[#FAF9F6] text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1] hover:text-[#095244]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chiều Thứ 7 (14:30)</span>
            </button>
            <button
              type="button"
              onClick={() => applyOpenPreset('sun', '01:00')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors ${
                isPresetActive('sun', '01:00')
                  ? 'border-[#0D6E5B] bg-[#0D6E5B] text-white'
                  : 'border-stone-200 bg-[#FAF9F6] text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1] hover:text-[#095244]'
              }`}
            >
              <MoonStar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sau nửa đêm CN (01:00)</span>
            </button>
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold text-[#0D6E5B] transition-colors hover:bg-[#E6F4F1] hover:text-[#095244]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xóa bộ lọc</span>
            </button>
          )}
        </div>

        {(openWeekday && !openTime) || (!openWeekday && openTime) ? (
          <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
            Hãy chọn cả <strong>Thứ</strong> và <strong>Giờ</strong> để áp dụng bộ lọc đang mở cửa.
          </p>
        ) : null}
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRequestCount((c) => c + 1)}
            className="rounded-xl bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            Thử lại
          </button>
        </div>
      )}

      <div ref={resultsTopRef} className="scroll-mt-20 space-y-5">
        {paginated === null ? (
          <PlaceCardSkeletonGrid count={6} />
        ) : paginated.totalItems === 0 ? (
          <EmptyState
            title="Không tìm thấy địa điểm phù hợp"
            description="Thử nới rộng bộ lọc quận, khung giờ mở cửa hoặc xóa từ khóa tìm kiếm để xem toàn bộ 150 địa điểm đã kiểm chứng."
            action={
              hasActiveFilter ? (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#095244]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xem toàn bộ địa điểm</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {paginated.items.map((place) => {
                const { accentBar } = getCategoryVisual(place.category);
                return (
                  <Link
                    key={place.id}
                    href={`/places/${encodeURIComponent(place.id)}`}
                    className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#0D6E5B]/40 hover:shadow-md"
                  >
                    <div className={`h-1.5 w-full ${accentBar}`} aria-hidden="true" />

                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <CategoryBadge category={place.category} label={place.categoryVi} />
                          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-medium text-stone-700">
                            {place.district}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
                            {place.indoorOutdoor === 'indoor' ? (
                              <>
                                <Home className="h-3 w-3" aria-hidden="true" />
                                <span>Trong nhà</span>
                              </>
                            ) : (
                              <>
                                <Trees className="h-3 w-3" aria-hidden="true" />
                                <span>Ngoài trời</span>
                              </>
                            )}
                          </span>
                        </div>

                        <h2 className="mt-3 text-base font-bold text-stone-900 transition-colors group-hover:text-[#0D6E5B]">
                          {place.name}
                        </h2>
                        {place.nameEn && <p className="text-xs text-stone-500">{place.nameEn}</p>}

                        <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-stone-600">
                          <MapPin
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400"
                            aria-hidden="true"
                          />
                          <span className="line-clamp-2">{place.address}</span>
                        </p>

                        {place.interests.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {place.interests.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md bg-[#FAF9F6] px-2 py-0.5 text-[11px] font-medium text-stone-600 ring-1 ring-stone-200/80"
                              >
                                {interestLabelVi(tag)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-xs">
                        <div className="flex items-center gap-2.5 text-stone-600 tabular-nums">
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-900">
                            <Ticket className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                            <span>
                              {place.ticketPriceVnd > 0
                                ? `Vé ${formatVnd(place.ticketPriceVnd)}`
                                : 'Miễn phí vé'}
                            </span>
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                            <span>{place.typicalDurationMin} phút</span>
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] group-hover:text-[#095244]">
                          <span>Chi tiết</span>
                          <ArrowRight
                            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>

            <Pagination
              currentPage={paginated.page}
              totalItems={paginated.totalItems}
              pageSize={PAGE_SIZE}
              onPageChange={handlePageChange}
              itemLabel="địa điểm"
            />
          </>
        )}
      </div>
    </div>
  );
}
