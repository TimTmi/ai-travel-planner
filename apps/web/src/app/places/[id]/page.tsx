'use client';

import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Home,
  Info,
  Link2,
  MapPin,
  MapPinCheck,
  Ticket,
  Trees,
  Utensils,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { PlacePhotoGallery } from '../../../components/place-photo-gallery';
import { PlaceReviewsSection } from '../../../components/place-reviews-section';
import {
  CategoryBadge,
  getCategoryVisual,
  getMenuKindVisual,
  INTEREST_ICONS,
} from '../../../components/ui/category-visuals';
import { DetailPageSkeleton } from '../../../components/ui/skeleton';
import { formatProblemMessage, formatVnd } from '../../../lib/groups-api';
import {
  buildOsmEmbedUrl,
  buildOsmViewUrl,
  formatMenuKindVi,
  formatOpeningPeriod,
  formatPriceLevel,
  getPlaceDetailApi,
  getVietnamWeekday,
  interestLabelVi,
  WEEKDAY_OPTIONS,
  type PlaceDetail,
  type WeekdayCode,
} from '../../../lib/places-api';
import type { InterestTag } from '../../../lib/profile-api';
import {
  addWantToGoApi,
  checkInPlaceApi,
  formatYourPlacesProblem,
  getMyPlacesApi,
  getPlaceReviewsApi,
  removeWantToGoApi,
  type PlaceReviewsList,
} from '../../../lib/your-places-api';

const subscribeNoop = () => () => {};

function useTodayVietnamWeekday(): WeekdayCode | null {
  return useSyncExternalStore(
    subscribeNoop,
    () => getVietnamWeekday(),
    () => null,
  );
}

export default function PlaceDetailPage() {
  const params = useParams<{ id: string }>();
  const placeId = params.id;
  const todayWeekday = useTodayVietnamWeekday();
  const { user, accessToken } = useAuth();

  const [place, setPlace] = useState<PlaceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reviewsData, setReviewsData] = useState<PlaceReviewsList | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(true);

  const [isWantToGo, setIsWantToGo] = useState(false);
  const [checkInCount, setCheckInCount] = useState(0);
  const [togglingWant, setTogglingWant] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [actionMessage, setActionMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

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

  const reloadReviews = useCallback(async () => {
    if (!placeId) return;
    try {
      const list = await getPlaceReviewsApi(placeId, accessToken);
      setReviewsData(list);
    } catch {
      // Non-fatal: keep previous review list.
    } finally {
      setReviewsLoading(false);
    }
  }, [placeId, accessToken]);

  useEffect(() => {
    if (!placeId) return;
    let active = true;

    void getPlaceReviewsApi(placeId, accessToken)
      .then((list) => {
        if (!active) return;
        setReviewsData(list);
      })
      .catch(() => {
        if (!active) return;
        setReviewsData(null);
      })
      .finally(() => {
        if (!active) return;
        setReviewsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [placeId, accessToken]);

  useEffect(() => {
    if (!placeId || !accessToken) return;
    let active = true;

    void getMyPlacesApi(accessToken)
      .then((data) => {
        if (!active) return;
        setIsWantToGo(data.wantToGo.some((item) => item.placeId === placeId));
        setCheckInCount(data.checkIns.filter((item) => item.placeId === placeId).length);
      })
      .catch(() => {
        // Ignore transient background fetch failure; actions remain interactive.
      });

    return () => {
      active = false;
    };
  }, [placeId, accessToken]);

  const handleToggleWantToGo = async () => {
    if (!accessToken || !placeId) return;
    setTogglingWant(true);
    setActionMessage(null);
    try {
      if (isWantToGo) {
        await removeWantToGoApi(accessToken, placeId);
        setIsWantToGo(false);
        setActionMessage({ tone: 'ok', text: 'Đã bỏ khỏi danh sách Muốn đến.' });
      } else {
        await addWantToGoApi(accessToken, placeId);
        setIsWantToGo(true);
        setActionMessage({ tone: 'ok', text: 'Đã lưu vào danh sách Muốn đến.' });
      }
    } catch (err: unknown) {
      setActionMessage({
        tone: 'err',
        text: formatYourPlacesProblem(err, 'Không thể cập nhật danh sách Muốn đến.'),
      });
    } finally {
      setTogglingWant(false);
    }
  };

  const handleCheckIn = async () => {
    if (!accessToken || !placeId) return;
    setCheckingIn(true);
    setActionMessage(null);
    try {
      await checkInPlaceApi(accessToken, placeId);
      setCheckInCount((prev) => prev + 1);
      setActionMessage({
        tone: 'ok',
        text: 'Check-in thành công! Địa điểm đã xuất hiện trên bản đồ nơi bạn đã đến và mở khóa viết đánh giá.',
      });
    } catch (err: unknown) {
      setActionMessage({
        tone: 'err',
        text: formatYourPlacesProblem(err, 'Không thể Check-in lúc này.'),
      });
    } finally {
      setCheckingIn(false);
    }
  };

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
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại danh sách địa điểm</span>
        </Link>
      </div>
    );
  }

  if (!place) {
    return <DetailPageSkeleton />;
  }

  const { accentBar } = getCategoryVisual(place.category);
  const effectiveWantToGo = Boolean(user && isWantToGo);
  const effectiveCheckInCount = user ? checkInCount : 0;

  return (
    <div className="animate-fade-up space-y-7">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/places"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] transition-colors hover:text-[#095244]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Danh sách địa điểm</span>
          </Link>

          {user && (
            <Link
              href="/my-places"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition-colors hover:border-[#0D6E5B]/30 hover:text-[#0D6E5B]"
            >
              <MapPinCheck className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
              <span>Xem Địa điểm của tôi</span>
            </Link>
          )}
        </div>

        {/* Place Header Summary Card */}
        <div className="mt-3 overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-xs">
          <div className={`h-2 w-full ${accentBar}`} aria-hidden="true" />

          <div className="p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <CategoryBadge category={place.category} label={place.categoryVi} />
                  <span className="rounded-full bg-stone-100 px-3 py-1 font-medium text-stone-700">
                    {place.district}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 font-medium text-stone-700">
                    {place.indoorOutdoor === 'indoor' ? (
                      <>
                        <Home className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Trong nhà</span>
                      </>
                    ) : (
                      <>
                        <Trees className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ngoài trời</span>
                      </>
                    )}
                  </span>
                  <span className="rounded-full bg-[#FAF9F6] px-3 py-1 font-semibold text-stone-700 ring-1 ring-stone-200">
                    {formatPriceLevel(place.priceLevel)}
                  </span>
                </div>

                <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
                  {place.name}
                </h1>
                {place.nameEn && <p className="mt-1 text-sm text-stone-500">{place.nameEn}</p>}
              </div>

              {/* Personal Actions: Want-to-go & Check-in */}
              <div className="flex flex-wrap items-center gap-2.5">
                {user ? (
                  <>
                    <button
                      type="button"
                      disabled={togglingWant}
                      onClick={() => void handleToggleWantToGo()}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all disabled:opacity-60 ${
                        effectiveWantToGo
                          ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100'
                          : 'border border-stone-200 bg-white text-stone-800 shadow-2xs hover:border-amber-300 hover:bg-amber-50/50'
                      }`}
                    >
                      {effectiveWantToGo ? (
                        <BookmarkCheck className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                      ) : (
                        <Bookmark className="h-4 w-4 text-stone-500" aria-hidden="true" />
                      )}
                      <span>{effectiveWantToGo ? 'Đã lưu Muốn đến' : 'Muốn đến'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={checkingIn}
                      onClick={() => void handleCheckIn()}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {checkingIn
                          ? 'Đang Check-in…'
                          : effectiveCheckInCount > 0
                            ? `Check-in lại (${effectiveCheckInCount} lần)`
                            : 'Check-in đã đến'}
                      </span>
                    </button>
                  </>
                ) : (
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1]/70 px-4 py-2.5 text-xs font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white"
                  >
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                    <span>Đăng nhập để lưu &amp; Check-in</span>
                  </Link>
                )}
              </div>
            </div>

            {actionMessage && (
              <div
                role={actionMessage.tone === 'err' ? 'alert' : 'status'}
                className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                  actionMessage.tone === 'err'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <span>{actionMessage.text}</span>
                {actionMessage.tone === 'ok' && (
                  <Link
                    href="/my-places"
                    className="shrink-0 font-bold text-[#0D6E5B] underline-offset-2 hover:underline"
                  >
                    Mở Địa điểm của tôi →
                  </Link>
                )}
              </div>
            )}

            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-stone-700">
              {place.description}
            </p>

            {/* Key Facts Row */}
            <dl className="mt-6 grid gap-3.5 sm:grid-cols-3">
              <div className="flex items-start gap-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6]/80 p-4">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-medium text-stone-500">Địa chỉ</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-stone-900">{place.address}</dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6]/80 p-4">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-medium text-stone-500">Thời gian tham quan gợi ý</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-stone-900 tabular-nums">
                    Khoảng {place.typicalDurationMin} phút
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6]/80 p-4">
                <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-medium text-stone-500">Giá vé vào cổng tham khảo</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-stone-900 tabular-nums">
                    {place.ticketPriceVnd > 0 ? formatVnd(place.ticketPriceVnd) : 'Miễn phí'}
                  </dd>
                </div>
              </div>
            </dl>

            {place.interests.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {place.interests.map((tag) => {
                  const InterestIcon = INTEREST_ICONS[tag as InterestTag];
                  return (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F6] px-3 py-1 text-xs font-medium text-stone-700 ring-1 ring-stone-200"
                    >
                      {InterestIcon && (
                        <InterestIcon className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
                      )}
                      <span>{interestLabelVi(tag)}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Place Photos (Wikimedia Commons + Category Fallback) */}
      <PlacePhotoGallery
        placeName={place.name}
        category={place.category}
        categoryVi={place.categoryVi}
        district={place.district}
        images={place.images}
      />

      {/* Opening Hours + Full-Width OpenStreetMap */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-stone-900">Giờ mở cửa (giờ Việt Nam)</h2>
          </div>

          <dl className="mt-4 space-y-1 text-sm">
            {WEEKDAY_OPTIONS.map(({ code, label }) => {
              const periods = place.openingHours[code] ?? [];
              const isToday = todayWeekday === code;
              return (
                <div
                  key={code}
                  className={`flex items-start justify-between gap-4 rounded-xl px-3 py-2.5 transition-colors ${
                    isToday
                      ? 'bg-[#E6F4F1]/75 ring-1 ring-[#0D6E5B]/25'
                      : 'border-b border-stone-100 last:border-b-0'
                  }`}
                >
                  <dt className="flex items-center gap-2 font-semibold text-stone-800">
                    <span>{label}</span>
                    {isToday && (
                      <span className="rounded-full bg-[#0D6E5B] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                        Hôm nay
                      </span>
                    )}
                  </dt>
                  <dd className="text-right tabular-nums">
                    {periods.length === 0 ? (
                      <span className="font-semibold text-red-600">Đóng cửa</span>
                    ) : (
                      <div className="space-y-0.5 font-semibold text-stone-900">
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
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <span className="font-semibold">Ghi chú giờ mở cửa: </span>
                {place.openingHoursNote}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-stone-900">Bản đồ vị trí</h2>
              </div>
              <a
                href={buildOsmViewUrl(place.lat, place.lon)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1]/70 px-3 py-1.5 text-xs font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white"
              >
                <span>Mở trên OpenStreetMap</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <p className="mt-1.5 text-xs text-stone-500 tabular-nums">
              Tọa độ: {place.lat.toFixed(5)}, {place.lon.toFixed(5)} · Bản đồ OpenStreetMap
            </p>
          </div>

          <div className="relative mt-4 min-h-80 w-full flex-1 overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
            <iframe
              title={`Bản đồ vị trí ${place.name}`}
              src={buildOsmEmbedUrl(place.lat, place.lon)}
              className="absolute inset-0 block h-full w-full border-0"
            />
          </div>
        </div>
      </section>

      {/* Menu & Pricing Table */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Utensils className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-stone-900">Thực đơn &amp; Bảng giá</h2>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Chi phí lịch trình được tính bằng tổng các món được chọn (vé vào cổng đã nằm trong
              danh sách bên dưới, không bị tính hai lần).
            </p>
          </div>
          <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700 tabular-nums">
            {place.menu.length} mục
          </span>
        </div>

        {place.menu.length === 0 ? (
          <p className="mt-4 text-sm text-stone-500">
            Chưa có thông tin thực đơn cho địa điểm này.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-[#FAF9F6] text-xs font-semibold text-stone-500 uppercase">
                  <th className="rounded-tl-xl px-3 py-3">Tên món / Vé</th>
                  <th className="hidden px-3 py-3 sm:table-cell">Loại</th>
                  <th className="rounded-tr-xl px-3 py-3 text-right whitespace-nowrap">
                    Giá (VND)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {place.menu.map((item) => {
                  const { icon: KindIcon, badgeClass } = getMenuKindVisual(item.kind);
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-[#FAF9F6]/80">
                      <td className="px-3 py-3.5 font-medium text-stone-900">
                        <div>{item.name}</div>
                        <div className="mt-1.5 sm:hidden">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${badgeClass}`}
                          >
                            <KindIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{formatMenuKindVi(item.kind)}</span>
                          </span>
                        </div>
                      </td>
                      <td className="hidden px-3 py-3.5 whitespace-nowrap sm:table-cell">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ${badgeClass}`}
                        >
                          <KindIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{formatMenuKindVi(item.kind)}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right font-bold whitespace-nowrap text-stone-900 tabular-nums">
                        {item.priceVnd === 0 ? 'Miễn phí (0 ₫)' : formatVnd(item.priceVnd)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Check-in-gated Community Reviews (Rule P2) */}
      <PlaceReviewsSection
        placeId={place.id}
        reviewsData={reviewsData}
        loading={reviewsLoading}
        isSignedIn={Boolean(user)}
        accessToken={accessToken}
        hasCheckedIn={effectiveCheckInCount > 0}
        checkingIn={checkingIn}
        onQuickCheckIn={handleCheckIn}
        onReviewSaved={reloadReviews}
      />

      {/* Sources */}
      {place.sources.length > 0 && (
        <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-stone-900">Nguồn dữ liệu tham khảo</h2>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Dùng để kiểm chứng giờ mở cửa, giá vé và thực đơn thực tế.
          </p>
          <ul className="mt-4 space-y-2.5 text-sm">
            {place.sources.map((source, idx) => (
              <li
                key={`${source.url}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/70 bg-[#FAF9F6] px-4 py-3"
              >
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium break-all text-[#0D6E5B] hover:text-[#095244] hover:underline"
                >
                  <span>{source.url}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
                {source.covers.length > 0 && (
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-stone-600 ring-1 ring-stone-200">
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
