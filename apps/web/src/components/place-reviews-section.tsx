'use client';

import { CheckCircle2, Lock, LogIn, MessageSquareQuote, Send, Star } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { formatDateTimeVi } from '../lib/groups-api';
import {
  formatYourPlacesProblem,
  upsertPlaceReviewApi,
  type PlaceReviewsList,
  type PublicReviewItem,
} from '../lib/your-places-api';

const STAR_LABELS: Record<number, string> = {
  1: 'Chưa hài lòng',
  2: 'Tạm ổn',
  3: 'Khá tốt',
  4: 'Rất đáng đi',
  5: 'Tuyệt vời',
};

interface PlaceReviewsSectionProps {
  placeId: string;
  reviewsData: PlaceReviewsList | null;
  loading: boolean;
  isSignedIn: boolean;
  accessToken: string | null;
  hasCheckedIn: boolean;
  checkingIn: boolean;
  onQuickCheckIn: () => Promise<void>;
  onReviewSaved: () => Promise<void>;
}

function StarDisplay({ stars, size = 'sm' }: { stars: number; size?: 'sm' | 'md' }) {
  const iconClass = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`${stars} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${iconClass} ${
            value <= stars ? 'fill-[#D97706] text-[#D97706]' : 'text-stone-300'
          }`}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function PlaceReviewsSection({
  placeId,
  reviewsData,
  loading,
  isSignedIn,
  accessToken,
  hasCheckedIn,
  checkingIn,
  onQuickCheckIn,
  onReviewSaved,
}: PlaceReviewsSectionProps) {
  const myExistingReview: PublicReviewItem | undefined = reviewsData?.reviews.find((r) => r.isMine);

  const [stars, setStars] = useState<number>(myExistingReview?.stars ?? 5);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const [text, setText] = useState<string>(myExistingReview?.text ?? '');
  const [syncedReviewId, setSyncedReviewId] = useState<string | null>(myExistingReview?.id ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Sync draft with loaded review when user's existing review first arrives.
  if (myExistingReview && myExistingReview.id !== syncedReviewId) {
    setSyncedReviewId(myExistingReview.id);
    setStars(myExistingReview.stars);
    setText(myExistingReview.text);
  }

  const displayedStars = hoveredStar ?? stars;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken) return;

    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      await upsertPlaceReviewApi(accessToken, placeId, { stars, text: text.trim() });
      setFormSuccess(
        myExistingReview
          ? 'Đã cập nhật đánh giá của bạn.'
          : 'Cảm ơn bạn! Đánh giá đã được lưu thành công.',
      );
      await onReviewSaved();
    } catch (err: unknown) {
      setFormError(formatYourPlacesProblem(err, 'Không thể gửi đánh giá lúc này.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Đánh giá từ cộng đồng"
      className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-7"
    >
      {/* Header + Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-100 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquareQuote className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-stone-900">Đánh giá từ người đã ghé thăm</h2>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Chỉ thành viên đã Check-in tại địa điểm mới có thể gửi đánh giá (1–5 sao).
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5">
          <div className="text-2xl font-extrabold text-stone-900 tabular-nums">
            {reviewsData?.averageStars !== null && reviewsData?.averageStars !== undefined
              ? reviewsData.averageStars.toFixed(1)
              : '—'}
          </div>
          <div className="space-y-0.5">
            <StarDisplay stars={Math.round(reviewsData?.averageStars ?? 0)} size="md" />
            <p className="text-xs font-medium text-stone-600 tabular-nums">
              {reviewsData?.count ?? 0} đánh giá
            </p>
          </div>
        </div>
      </div>

      {/* Composer / Gate */}
      <div className="mt-5">
        {!isSignedIn ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-[#FAF9F6] px-4 py-4">
            <div className="flex items-center gap-2.5 text-sm text-stone-700">
              <LogIn className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
              <span>Đăng nhập để Check-in và chia sẻ đánh giá 1–5 sao của bạn.</span>
            </div>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095244]"
            >
              <span>Đăng nhập</span>
            </Link>
          </div>
        ) : !hasCheckedIn ? (
          <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/80 px-5 py-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="text-sm text-amber-950">
                <p className="font-semibold">Cần Check-in trước khi viết đánh giá</p>
                <p className="mt-0.5 text-xs text-amber-900/90">
                  Hệ thống chỉ cho phép đánh giá sau khi bạn đã Check-in tại địa điểm này (mọi yêu
                  cầu gửi trực tiếp trước khi Check-in đều bị máy chủ từ chối).
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={checkingIn}
              onClick={() => void onQuickCheckIn()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#095244] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{checkingIn ? 'Đang Check-in…' : 'Check-in ngay'}</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/35 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-stone-900">
                {myExistingReview ? 'Cập nhật đánh giá của bạn' : 'Viết đánh giá của bạn'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-2.5 py-0.5 text-xs font-semibold text-[#095244]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đã Check-in</span>
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Chọn số sao">
                {[1, 2, 3, 4, 5].map((value) => {
                  const active = value <= displayedStars;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={stars === value}
                      aria-label={`${value} sao — ${STAR_LABELS[value]}`}
                      onMouseEnter={() => setHoveredStar(value)}
                      onMouseLeave={() => setHoveredStar(null)}
                      onClick={() => setStars(value)}
                      className="rounded-lg p-1 transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-[#0D6E5B] focus-visible:outline-none"
                    >
                      <Star
                        className={`h-7 w-7 transition-colors ${
                          active ? 'fill-[#D97706] text-[#D97706]' : 'text-stone-300'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">
                {displayedStars}/5 · {STAR_LABELS[displayedStars]}
              </span>
            </div>

            <div className="mt-3">
              <label htmlFor="review-text" className="sr-only">
                Cảm nhận về địa điểm
              </label>
              <textarea
                id="review-text"
                rows={3}
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Chia sẻ trải nghiệm thực tế của bạn (không gian, chất lượng món, giờ đông khách)…"
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-stone-500 tabular-nums">{text.length} / 1000</span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-[#095244] disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {submitting
                      ? 'Đang lưu…'
                      : myExistingReview
                        ? 'Cập nhật đánh giá'
                        : 'Gửi đánh giá'}
                  </span>
                </button>
              </div>
            </div>

            {formError && (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700"
              >
                {formError}
              </p>
            )}
            {formSuccess && (
              <p
                role="status"
                className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800"
              >
                {formSuccess}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Reviews list */}
      <div className="mt-6 space-y-3">
        {loading ? (
          <div className="space-y-3">
            <div className="animate-shimmer h-20 rounded-2xl" />
            <div className="animate-shimmer h-20 rounded-2xl" />
          </div>
        ) : !reviewsData || reviewsData.reviews.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF9F6] px-5 py-7 text-center text-sm text-stone-500">
            Chưa có đánh giá nào cho địa điểm này. Hãy là người đầu tiên Check-in và chia sẻ cảm
            nhận!
          </div>
        ) : (
          reviewsData.reviews.map((review) => (
            <article
              key={review.id}
              className={`rounded-2xl border p-4 transition-colors ${
                review.isMine
                  ? 'border-[#0D6E5B]/30 bg-[#E6F4F1]/25'
                  : 'border-stone-200/80 bg-[#FAF9F6]/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                      review.isMine ? 'bg-[#0D6E5B] text-white' : 'bg-stone-200/90 text-stone-700'
                    }`}
                  >
                    {[...review.authorLabel][0]?.toUpperCase() ?? 'T'}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-stone-900">{review.authorLabel}</span>
                      {review.isMine && review.authorLabel !== 'Bạn' && (
                        <span className="rounded-full bg-[#0D6E5B] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                          Của bạn
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-500">
                      {formatDateTimeVi(review.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 ring-1 ring-stone-200/80">
                  <StarDisplay stars={review.stars} />
                  <span className="text-xs font-bold text-stone-800 tabular-nums">
                    {review.stars}/5
                  </span>
                </div>
              </div>

              {review.text && (
                <p className="mt-3 text-sm leading-relaxed text-stone-700">{review.text}</p>
              )}
            </article>
          ))
        )}
      </div>
    </section>
  );
}
