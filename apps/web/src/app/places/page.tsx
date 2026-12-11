'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatProblemMessage, formatVnd } from '../../lib/groups-api';
import {
  formatPriceLevel,
  interestLabelVi,
  searchPlacesApi,
  WEEKDAY_OPTIONS,
  type PlaceFiltersMeta,
  type PlaceSummary,
  type PriceLevel,
  type WeekdayCode,
} from '../../lib/places-api';

export default function PlacesPage() {
  const [category, setCategory] = useState('');
  const [district, setDistrict] = useState('');
  const [priceLevel, setPriceLevel] = useState<PriceLevel | ''>('');
  const [openWeekday, setOpenWeekday] = useState<WeekdayCode | ''>('');
  const [openTime, setOpenTime] = useState('');

  const [places, setPlaces] = useState<PlaceSummary[] | null>(null);
  const [filtersMeta, setFiltersMeta] = useState<PlaceFiltersMeta>({
    categories: [],
    districts: [],
    priceLevels: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [requestCount, setRequestCount] = useState(0);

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

  const hasActiveFilter = Boolean(
    category || district || priceLevel !== '' || openWeekday || openTime,
  );

  const handleReset = () => {
    setCategory('');
    setDistrict('');
    setPriceLevel('');
    setOpenWeekday('');
    setOpenTime('');
  };

  const applyOpenPreset = (day: WeekdayCode, time: string) => {
    setOpenWeekday(day);
    setOpenTime(time);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Khám phá địa điểm TP.HCM
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Dữ liệu 150 địa điểm đã kiểm chứng giờ mở cửa (kể cả giờ nghỉ trưa và mở qua nửa đêm),
            mức giá và thực đơn chi tiết.
          </p>
        </div>
        {places !== null && (
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
            {places.length} địa điểm phù hợp
          </span>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="filter-category" className="block text-xs font-semibold text-slate-700">
              Loại hình
            </label>
            <select
              id="filter-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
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
            <label htmlFor="filter-district" className="block text-xs font-semibold text-slate-700">
              Quận / Khu vực
            </label>
            <select
              id="filter-district"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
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
            <label htmlFor="filter-price" className="block text-xs font-semibold text-slate-700">
              Mức giá
            </label>
            <select
              id="filter-price"
              value={priceLevel}
              onChange={(e) => {
                const raw = e.target.value;
                setPriceLevel(raw === '' ? '' : (Number(raw) as PriceLevel));
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            >
              <option value="">Mọi mức giá</option>
              {filtersMeta.priceLevels.map((level) => (
                <option key={level} value={level}>
                  {formatPriceLevel(level)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700">
              Đang mở cửa lúc (giờ VN)
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <select
                aria-label="Chọn thứ trong tuần"
                value={openWeekday}
                onChange={(e) => setOpenWeekday(e.target.value as WeekdayCode | '')}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              >
                <option value="">Thứ…</option>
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
                onChange={(e) => setOpenTime(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Gợi ý thử giờ mở cửa:</span>
            <button
              type="button"
              onClick={() => applyOpenPreset('tue', '12:00')}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
            >
              Trưa Thứ 3 (12:00)
            </button>
            <button
              type="button"
              onClick={() => applyOpenPreset('sat', '14:30')}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
            >
              Chiều Thứ 7 (14:30)
            </button>
            <button
              type="button"
              onClick={() => applyOpenPreset('sun', '01:00')}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
            >
              Sau nửa đêm CN (01:00)
            </button>
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        {(openWeekday && !openTime) || (!openWeekday && openTime) ? (
          <p className="mt-2 text-xs text-amber-700">
            Hãy chọn cả <strong>Thứ</strong> và <strong>Giờ</strong> để áp dụng bộ lọc đang mở cửa.
          </p>
        ) : null}
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRequestCount((c) => c + 1)}
            className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            Thử lại
          </button>
        </div>
      )}

      {places === null ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Đang tải danh sách địa điểm…
        </div>
      ) : places.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Không có địa điểm nào khớp với bộ lọc hiện tại.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleReset}
              className="mt-3 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              Xem toàn bộ địa điểm
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {places.map((place) => (
            <Link
              key={place.id}
              href={`/places/${encodeURIComponent(place.id)}`}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-teal-300 hover:shadow-sm"
            >
              <div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-semibold text-teal-800">
                    {place.categoryVi}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                    {place.district}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                    {place.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'}
                  </span>
                </div>

                <h2 className="mt-3 text-base font-bold text-slate-900 group-hover:text-teal-700">
                  {place.name}
                </h2>
                {place.nameEn && <p className="text-xs text-slate-500">{place.nameEn}</p>}

                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {place.address}
                </p>

                {place.interests.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {place.interests.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200"
                      >
                        {interestLabelVi(tag)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <div className="text-slate-600">
                  <span className="font-semibold text-slate-900">
                    {place.ticketPriceVnd > 0
                      ? `Vé ${formatVnd(place.ticketPriceVnd)}`
                      : 'Miễn phí vé'}
                  </span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>{place.typicalDurationMin} phút</span>
                </div>
                <span className="font-semibold text-teal-700 group-hover:text-teal-800">
                  Xem menu →
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
