'use client';

import {
  ArrowRight,
  Check,
  Heart,
  HeartHandshake,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';
import { INTEREST_ICONS } from '../../components/ui/category-visuals';
import { CardListSkeleton } from '../../components/ui/skeleton';
import { formatProblemMessage } from '../../lib/groups-api';
import {
  getMyProfile,
  INTEREST_OPTIONS,
  toggleInterest,
  updateMyProfile,
  type InterestTag,
} from '../../lib/profile-api';

export default function ProfilePage() {
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [selected, setSelected] = useState<InterestTag[] | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=/profile');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    void getMyProfile(accessToken)
      .then((profile) => {
        if (!active) return;
        setSelected(profile.interests);
        setDisplayName(profile.displayName ?? '');
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(formatProblemMessage(err, 'Không thể tải hồ sơ sở thích của bạn.'));
        setSelected([]);
      });

    return () => {
      active = false;
    };
  }, [accessToken]);

  const handleToggle = (tag: InterestTag) => {
    setSaveError(null);
    setSaveSuccess(null);
    setSelected((prev) => toggleInterest(prev ?? [], tag));
  };

  const handleClear = () => {
    setSaveError(null);
    setSaveSuccess(null);
    setSelected([]);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken || selected === null) return;

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const updated = await updateMyProfile(accessToken, { interests: selected, displayName });
      setSelected(updated.interests);
      setDisplayName(updated.displayName ?? '');
      setSaveSuccess(
        updated.interests.length === 0
          ? 'Đã lưu hồ sơ (chưa chọn sở thích nào).'
          : `Đã lưu ${updated.interests.length} sở thích du lịch của bạn.`,
      );
    } catch (err) {
      setSaveError(formatProblemMessage(err, 'Không thể lưu hồ sơ. Vui lòng thử lại.'));
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Vui lòng đăng nhập để cập nhật hồ sơ sở thích.'}
        </p>
        {!authLoading && (
          <Link
            href="/login?next=/profile"
            className="mt-4 inline-flex rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
          >
            Đi tới trang đăng nhập
          </Link>
        )}
      </div>
    );
  }

  const isLoadingProfile = selected === null && loadError === null;
  const currentSelection = selected ?? [];

  return (
    <div className="animate-fade-up space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
            <Heart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cá nhân hóa gợi ý AI</span>
          </span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            Hồ sơ sở thích du lịch
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Chọn những trải nghiệm bạn yêu thích tại TP.HCM để AI chấm điểm và gợi ý địa điểm phù
            hợp cho cả nhóm.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1] px-4 py-2 text-xs font-bold text-[#095244] tabular-nums">
          <Check className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
          <span>
            Đã chọn {currentSelection.length} / {INTEREST_OPTIONS.length}
          </span>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/55 px-4 py-3.5 text-xs leading-relaxed text-stone-700">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
        <div>
          <span className="font-bold text-stone-900">Bảo vệ quyền riêng tư: </span>
          Khi lập lịch trình, chỉ danh sách thẻ sở thích của bạn (gắn nhãn ẩn danh như{' '}
          <span className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold text-stone-800 ring-1 ring-stone-200">
            m1, m2
          </span>
          ) được gửi tới AI. Tên hiển thị và email tài khoản không bao giờ được gửi lên mô hình.
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700"
        >
          {loadError}
        </div>
      )}

      {isLoadingProfile ? (
        <CardListSkeleton count={4} />
      ) : (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="space-y-6 rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs"
        >
          <div className="max-w-md">
            <label htmlFor="display-name" className="block text-sm font-bold text-stone-900">
              Tên hiển thị
            </label>
            <input
              id="display-name"
              type="text"
              value={displayName}
              autoComplete="nickname"
              aria-describedby="display-name-hint"
              onChange={(e) => {
                setSaveError(null);
                setSaveSuccess(null);
                setDisplayName(e.target.value);
              }}
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              placeholder="Ví dụ: Lan"
            />
            <p id="display-name-hint" className="mt-1 text-xs text-stone-500">
              Tối đa 40 ký tự. Người khác thấy tên này trên bài đăng, bình luận và lời mời đi cùng.
              Để trống nếu không muốn đặt tên.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {INTEREST_OPTIONS.map((option) => {
              const active = currentSelection.includes(option.id);
              const Icon = INTEREST_ICONS[option.id];
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggle(option.id)}
                  className={`group flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                    active
                      ? 'border-[#0D6E5B] bg-[#E6F4F1]/75 shadow-xs ring-2 ring-[#0D6E5B]/15'
                      : 'border-stone-200/80 bg-white hover:-translate-y-0.5 hover:border-stone-300 hover:bg-[#FAF9F6] hover:shadow-xs'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      active
                        ? 'bg-[#0D6E5B] text-white'
                        : 'bg-[#FAF9F6] text-stone-600 ring-1 ring-stone-200 group-hover:bg-[#E6F4F1] group-hover:text-[#0D6E5B]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-bold ${
                          active ? 'text-[#095244]' : 'text-stone-900'
                        }`}
                      >
                        {option.label}
                      </span>
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors ${
                          active
                            ? 'bg-[#0D6E5B] text-white'
                            : 'border border-stone-300 text-transparent'
                        }`}
                        aria-hidden="true"
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-stone-500">{option.hint}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {saveError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {saveError}
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-4 py-3 text-sm font-medium text-[#095244]"
            >
              <Check className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
              <span>{saveSuccess}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-5">
            <button
              type="button"
              disabled={saving || currentSelection.length === 0}
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Bỏ chọn tất cả</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Đang lưu…' : 'Lưu hồ sơ'}</span>
            </button>
          </div>
        </form>
      )}

      {!isLoadingProfile && (
        <section className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E6F4F1] text-[#0D6E5B]">
                <HeartHandshake className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-stone-900">
                  Tìm bạn đồng hành du lịch
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  Bật tham gia ở trang Đồng hành để khám phá thành viên chung sở thích kèm điểm hợp
                  gu AI (0–100). Chỉ danh sách thẻ sở thích được gửi cho AI.
                </p>
              </div>
            </div>

            <Link
              href="/companions"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#095244]"
            >
              <span>Mở trang Đồng hành</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
