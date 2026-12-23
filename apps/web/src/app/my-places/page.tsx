'use client';

import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Compass,
  LogIn,
  Map as MapIcon,
  MapPin,
  Star,
  Trash2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { CategoryBadge, getCategoryVisual } from '../../components/ui/category-visuals';
import { EmptyState } from '../../components/ui/empty-state';
import { CardListSkeleton } from '../../components/ui/skeleton';
import { formatDateTimeVi } from '../../lib/groups-api';
import {
  formatYourPlacesProblem,
  getMyPlacesApi,
  groupCheckInsByPlace,
  removeWantToGoApi,
  type MyPlacesData,
} from '../../lib/your-places-api';

const VisitsMap = dynamic(
  () => import('../../components/visits-map').then((mod) => mod.VisitsMap),
  {
    ssr: false,
    loading: () => (
      <div className="animate-shimmer h-[380px] w-full rounded-2xl border border-stone-200/80 sm:h-[430px]" />
    ),
  },
);

type MyPlacesTab = 'want' | 'checkins' | 'reviews';

export default function MyPlacesPage() {
  const { user, accessToken, loading: authLoading } = useAuth();
  const [data, setData] = useState<MyPlacesData | null>(null);
  const [fetchedForToken, setFetchedForToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MyPlacesTab>('want');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [focusedPlaceId, setFocusedPlaceId] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !accessToken) return;

    let active = true;
    void getMyPlacesApi(accessToken)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(formatYourPlacesProblem(err, 'Không thể tải danh sách địa điểm của bạn.'));
      })
      .finally(() => {
        if (!active) return;
        setFetchedForToken(accessToken);
      });

    return () => {
      active = false;
    };
  }, [authLoading, accessToken]);

  const loading = Boolean(accessToken) && fetchedForToken !== accessToken;

  const visitedPlaces = useMemo(
    () => (data ? groupCheckInsByPlace(data.checkIns, data.reviews) : []),
    [data],
  );

  const handleRemoveWant = async (placeId: string) => {
    if (!accessToken) return;
    setRemovingId(placeId);
    try {
      await removeWantToGoApi(accessToken, placeId);
      setData((prev) =>
        prev
          ? { ...prev, wantToGo: prev.wantToGo.filter((item) => item.placeId !== placeId) }
          : prev,
      );
    } catch (err: unknown) {
      setError(formatYourPlacesProblem(err, 'Không thể xóa khỏi danh sách Muốn đến.'));
    } finally {
      setRemovingId(null);
    }
  };

  if (authLoading || (user && loading)) {
    return (
      <div className="space-y-6">
        <div className="animate-shimmer h-28 rounded-3xl" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="animate-shimmer h-24 rounded-2xl" />
          <div className="animate-shimmer h-24 rounded-2xl" />
          <div className="animate-shimmer h-24 rounded-2xl" />
        </div>
        <div className="animate-shimmer h-[380px] rounded-2xl" />
        <CardListSkeleton count={3} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="animate-fade-up mx-auto max-w-2xl">
        <EmptyState
          title="Đăng nhập để xem Địa điểm của tôi"
          description="Lưu lại những quán ăn và điểm tham quan bạn muốn ghé, đánh dấu check-in lên bản đồ TP.HCM và quản lý đánh giá của riêng bạn."
          action={
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#095244]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Đăng nhập ngay</span>
            </Link>
          }
        />
      </div>
    );
  }

  const wantToGoCount = data?.wantToGo.length ?? 0;
  const totalCheckIns = data?.checkIns.length ?? 0;
  const reviewCount = data?.reviews.length ?? 0;

  return (
    <div className="animate-fade-up space-y-7">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div
          className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#0D6E5B] via-emerald-500 to-[#D97706]"
          aria-hidden="true"
        />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244]">
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hộ chiếu du lịch TP.HCM cá nhân</span>
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
              Địa điểm của tôi
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-stone-600">
              Danh sách muốn đến, bản đồ các nơi đã Check-in và đánh giá của riêng bạn (được giữ
              riêng tư theo tài khoản).
            </p>
          </div>

          <Link
            href="/places"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244]"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>Khám phá 150 địa điểm</span>
          </Link>
        </div>

        {/* 3 KPI Summary Cards */}
        <dl className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100/80 text-[#D97706]">
              <Bookmark className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <dt className="text-xs font-medium text-stone-500">Muốn đến</dt>
              <dd className="mt-0.5 text-2xl font-extrabold text-stone-900 tabular-nums">
                {wantToGoCount}
              </dd>
            </div>
          </div>

          <div className="flex items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <dt className="text-xs font-medium text-stone-500">Đã Check-in</dt>
              <dd className="mt-0.5 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-stone-900 tabular-nums">
                  {visitedPlaces.length}
                </span>
                <span className="text-xs font-medium text-stone-500 tabular-nums">
                  địa điểm ({totalCheckIns} lượt)
                </span>
              </dd>
            </div>
          </div>

          <div className="flex items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#D97706] ring-1 ring-amber-200/70">
              <Star className="h-5 w-5 fill-[#D97706]" aria-hidden="true" />
            </div>
            <div>
              <dt className="text-xs font-medium text-stone-500">Đánh giá đã viết</dt>
              <dd className="mt-0.5 text-2xl font-extrabold text-stone-900 tabular-nums">
                {reviewCount}
              </dd>
            </div>
          </div>
        </dl>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700"
        >
          {error}
        </div>
      )}

      {/* Interactive Leaflet Map of Visits */}
      <section className="rounded-3xl border border-stone-200/80 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-stone-900">Bản đồ những nơi đã ghé thăm</h2>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">
              Mỗi chấm xanh ngọc đánh dấu một địa điểm bạn đã Check-in. Bấm vào chấm để xem chi tiết
              và ngày ghé gần nhất.
            </p>
          </div>
          <span className="rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244] tabular-nums">
            {visitedPlaces.length} điểm trên bản đồ
          </span>
        </div>

        <VisitsMap visits={visitedPlaces} focusedPlaceId={focusedPlaceId} />

        {visitedPlaces.length === 0 && (
          <p className="mt-3 text-center text-xs text-stone-500">
            Bạn chưa Check-in địa điểm nào — hãy mở một địa điểm bất kỳ và bấm{' '}
            <strong className="font-semibold text-stone-700">Check-in đã đến</strong> để ghim dấu
            chân đầu tiên lên bản đồ TP.HCM!
          </p>
        )}
      </section>

      {/* Segmented Tabs + Lists */}
      <section className="space-y-5">
        <div
          role="tablist"
          aria-label="Danh mục địa điểm của tôi"
          className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-stone-200/80 bg-white p-1.5 shadow-2xs"
        >
          {(
            [
              { id: 'want', label: 'Muốn đến', count: wantToGoCount, icon: Bookmark },
              {
                id: 'checkins',
                label: 'Đã Check-in',
                count: visitedPlaces.length,
                icon: CheckCircle2,
              },
              { id: 'reviews', label: 'Đánh giá của tôi', count: reviewCount, icon: Star },
            ] as const
          ).map(({ id, label, count, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                  selected
                    ? 'bg-[#0D6E5B] text-white shadow-xs'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                    selected ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Want to go */}
        {activeTab === 'want' &&
          (wantToGoCount === 0 ? (
            <EmptyState
              title="Danh sách Muốn đến đang trống"
              description="Khi xem chi tiết một địa điểm, bấm nút Muốn đến để lưu vào bộ sưu tập cá nhân cho những chuyến đi sắp tới."
              action={
                <Link
                  href="/places"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#095244]"
                >
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>Khám phá địa điểm</span>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data?.wantToGo.map((item) => {
                const { accentBar } = getCategoryVisual(item.place.category);
                return (
                  <article
                    key={item.placeId}
                    className="flex flex-col overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className={`h-1.5 w-full ${accentBar}`} aria-hidden="true" />
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CategoryBadge
                          category={item.place.category}
                          label={item.place.categoryVi}
                        />
                        <span className="text-xs font-medium text-stone-500">
                          {item.place.district}
                        </span>
                      </div>

                      <h3 className="mt-3 text-base font-bold text-stone-900">
                        <Link
                          href={`/places/${item.placeId}`}
                          className="transition-colors hover:text-[#0D6E5B]"
                        >
                          {item.place.name}
                        </Link>
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs text-stone-500">
                        {item.place.address}
                      </p>

                      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                        <Link
                          href={`/places/${item.placeId}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6E5B] hover:text-[#095244]"
                        >
                          <span>Xem chi tiết</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          disabled={removingId === item.placeId}
                          onClick={() => void handleRemoveWant(item.placeId)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-stone-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Bỏ lưu</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ))}

        {/* Tab 2: Check-ins */}
        {activeTab === 'checkins' &&
          (visitedPlaces.length === 0 ? (
            <EmptyState
              title="Chưa có lượt Check-in nào"
              description="Bấm Check-in trên trang chi tiết địa điểm để lưu lịch sử ghé thăm, ghim lên bản đồ và mở khóa viết đánh giá 1–5 sao."
              action={
                <Link
                  href="/places"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#095244]"
                >
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>Chọn địa điểm để Check-in</span>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visitedPlaces.map((visit) => {
                const { accentBar } = getCategoryVisual(visit.place.category);
                return (
                  <article
                    key={visit.placeId}
                    className="flex flex-col overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className={`h-1.5 w-full ${accentBar}`} aria-hidden="true" />
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CategoryBadge
                          category={visit.place.category}
                          label={visit.place.categoryVi}
                        />
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-2.5 py-0.5 text-xs font-semibold text-[#095244] tabular-nums">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>{visit.visitCount} lần</span>
                        </span>
                      </div>

                      <h3 className="mt-3 text-base font-bold text-stone-900">
                        <Link
                          href={`/places/${visit.placeId}`}
                          className="transition-colors hover:text-[#0D6E5B]"
                        >
                          {visit.place.name}
                        </Link>
                      </h3>
                      <p className="mt-1 text-xs text-stone-500">
                        {visit.place.district} · Gần nhất:{' '}
                        {formatDateTimeVi(visit.latestCheckedInAt)}
                      </p>

                      <div className="mt-auto space-y-2.5 pt-4">
                        <div>
                          {visit.review ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200/80">
                              <Star
                                className="h-3 w-3 fill-[#D97706] text-[#D97706]"
                                aria-hidden="true"
                              />
                              <span>Đã đánh giá {visit.review.stars}/5</span>
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-stone-500">
                              Chưa viết đánh giá
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-stone-100 pt-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setFocusedPlaceId(visit.placeId);
                              window.scrollTo({ top: 180, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-stone-600 transition-colors hover:text-[#0D6E5B]"
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Xem trên bản đồ</span>
                          </button>

                          <Link
                            href={`/places/${visit.placeId}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-[#0D6E5B] hover:text-[#095244]"
                          >
                            <span>{visit.review ? 'Xem / Sửa' : 'Viết đánh giá'}</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ))}

        {/* Tab 3: My Reviews */}
        {activeTab === 'reviews' &&
          (reviewCount === 0 ? (
            <EmptyState
              title="Bạn chưa viết đánh giá nào"
              description="Sau khi Check-in tại một địa điểm, bạn có thể đánh giá 1–5 sao và ghi lại cảm nhận ngay trên trang chi tiết."
              compact
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {data?.reviews.map((review) => (
                <article
                  key={review.id}
                  className="flex flex-col rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs transition-all hover:shadow-md"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CategoryBadge
                        category={review.place.category}
                        label={review.place.categoryVi}
                      />
                      <h3 className="mt-2 text-base font-bold text-stone-900">
                        <Link
                          href={`/places/${review.placeId}`}
                          className="transition-colors hover:text-[#0D6E5B]"
                        >
                          {review.place.name}
                        </Link>
                      </h3>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {review.place.district} · Cập nhật {formatDateTimeVi(review.updatedAt)}
                      </p>
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-200 tabular-nums">
                      <Star
                        className="h-3.5 w-3.5 fill-[#D97706] text-[#D97706]"
                        aria-hidden="true"
                      />
                      <span>{review.stars}/5</span>
                    </div>
                  </div>

                  {review.text && (
                    <p className="mt-3 text-sm leading-relaxed text-stone-700">{review.text}</p>
                  )}

                  <div className="mt-auto pt-4">
                    <Link
                      href={`/places/${review.placeId}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6E5B] hover:text-[#095244]"
                    >
                      <span>Mở trang địa điểm</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}
