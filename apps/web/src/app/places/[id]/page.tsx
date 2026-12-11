'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatProblemMessage, formatVnd } from '../../../lib/groups-api';
import {
  buildOsmEmbedUrl,
  buildOsmViewUrl,
  formatMenuKindVi,
  formatOpeningPeriod,
  formatPriceLevel,
  getPlaceDetailApi,
  interestLabelVi,
  WEEKDAY_OPTIONS,
  type MenuItemKind,
  type PlaceDetail,
} from '../../../lib/places-api';

function menuKindBadgeClass(kind: MenuItemKind): string {
  switch (kind) {
    case 'ticket':
      return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'food':
      return 'bg-orange-50 text-orange-800 ring-orange-200';
    case 'drink':
      return 'bg-sky-50 text-sky-800 ring-sky-200';
    case 'service':
      return 'bg-purple-50 text-purple-800 ring-purple-200';
  }
}

export default function PlaceDetailPage() {
  const params = useParams<{ id: string }>();
  const placeId = params.id;

  const [place, setPlace] = useState<PlaceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!placeId) return;
    let active = true;

    void getPlaceDetailApi(placeId)
      .then((detail) => {
        if (!active) return;
        setPlace(detail);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setPlace(null);
        setError(formatProblemMessage(err, 'Không tìm thấy địa điểm này.'));
      });

    return () => {
      active = false;
    };
  }, [placeId]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700"
        >
          {error}
        </div>
        <Link
          href="/places"
          className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          ← Quay lại danh sách địa điểm
        </Link>
      </div>
    );
  }

  if (!place) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Đang tải thông tin địa điểm…
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/places"
          className="text-sm font-medium text-teal-700 hover:text-teal-800 hover:underline"
        >
          ← Danh sách địa điểm
        </Link>

        <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-teal-50 px-3 py-1 font-semibold text-teal-800">
              {place.categoryVi}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {place.district}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {place.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {formatPriceLevel(place.priceLevel)}
            </span>
          </div>

          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {place.name}
          </h1>
          {place.nameEn && <p className="mt-0.5 text-sm text-slate-500">{place.nameEn}</p>}

          <p className="mt-4 text-sm leading-relaxed text-slate-700">{place.description}</p>

          <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-slate-500">Địa chỉ</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{place.address}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Thời gian tham quan gợi ý</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                Khoảng {place.typicalDurationMin} phút
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Giá vé vào cổng tham khảo</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {place.ticketPriceVnd > 0 ? formatVnd(place.ticketPriceVnd) : 'Miễn phí'}
              </dd>
            </div>
          </dl>

          {place.interests.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {place.interests.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                >
                  {interestLabelVi(tag)}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-bold text-slate-900">Giờ mở cửa (giờ Việt Nam)</h2>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            {WEEKDAY_OPTIONS.map(({ code, label }) => {
              const periods = place.openingHours[code] ?? [];
              return (
                <div key={code} className="flex items-start justify-between gap-4 py-2.5">
                  <dt className="font-medium text-slate-700">{label}</dt>
                  <dd className="text-right">
                    {periods.length === 0 ? (
                      <span className="font-medium text-red-600">Đóng cửa</span>
                    ) : (
                      <div className="space-y-0.5 font-medium text-slate-900">
                        {periods.map((period, idx) => (
                          <div key={`${code}-${idx}`}>{formatOpeningPeriod(period)}</div>
                        ))}
                      </div>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>

          {place.openingHoursNote && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
              <span className="font-semibold">Ghi chú giờ mở cửa: </span>
              {place.openingHoursNote}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">Bản đồ vị trí</h2>
              <a
                href={buildOsmViewUrl(place.lat, place.lon)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
              >
                Mở trên OpenStreetMap ↗
              </a>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Tọa độ: {place.lat.toFixed(5)}, {place.lon.toFixed(5)} · Bản đồ OpenStreetMap
            </p>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <iframe
              title={`Bản đồ vị trí ${place.name}`}
              src={buildOsmEmbedUrl(place.lat, place.lon)}
              className="h-72 w-full border-0"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Thực đơn &amp; Bảng giá</h2>
            <p className="mt-1 text-xs text-slate-500">
              Chi phí lịch trình được tính bằng tổng các món được chọn (vé vào cổng đã nằm trong
              danh sách bên dưới, không bị tính hai lần).
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-600">{place.menu.length} mục</span>
        </div>

        {place.menu.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            Chưa có thông tin thực đơn cho địa điểm này.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                  <th className="py-2.5 pr-4">Tên món / Vé</th>
                  <th className="py-2.5 pr-4">Loại</th>
                  <th className="py-2.5 text-right">Giá (VND)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {place.menu.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900">{item.name}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${menuKindBadgeClass(item.kind)}`}
                      >
                        {formatMenuKindVi(item.kind)}
                      </span>
                    </td>
                    <td className="py-3 text-right font-semibold text-slate-900">
                      {item.priceVnd === 0 ? 'Miễn phí (0 ₫)' : formatVnd(item.priceVnd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {place.sources.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-bold text-slate-900">Nguồn dữ liệu tham khảo</h2>
          <p className="mt-1 text-xs text-slate-500">
            Dùng để kiểm chứng giờ mở cửa, giá vé và thực đơn thực tế.
          </p>
          <ul className="mt-4 space-y-2.5 text-sm">
            {place.sources.map((source, idx) => (
              <li
                key={`${source.url}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5"
              >
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-medium text-teal-700 hover:text-teal-800 hover:underline"
                >
                  {source.url}
                </a>
                {source.covers.length > 0 && (
                  <span className="text-xs text-slate-500">
                    Nội dung: {source.covers.join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
