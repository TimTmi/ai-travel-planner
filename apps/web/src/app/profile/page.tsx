'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';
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
      const updated = await updateMyProfile(accessToken, selected);
      setSelected(updated.interests);
      setSaveSuccess(
        updated.interests.length === 0
          ? 'Đã lưu hồ sơ (chưa chọn sở thích nào).'
          : `Đã lưu ${updated.interests.length} sở thích du lịch của bạn.`,
      );
    } catch (err) {
      setSaveError(formatProblemMessage(err, 'Không thể lưu hồ sơ sở thích. Vui lòng thử lại.'));
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-slate-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Vui lòng đăng nhập để cập nhật hồ sơ sở thích.'}
        </p>
        {!authLoading && (
          <Link
            href="/login?next=/profile"
            className="mt-4 inline-flex rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Hồ sơ sở thích du lịch
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Chọn những trải nghiệm bạn yêu thích tại TP.HCM để AI chấm điểm và gợi ý địa điểm phù
            hợp cho cả nhóm.
          </p>
        </div>
        <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
          Đã chọn {currentSelection.length} / {INTEREST_OPTIONS.length}
        </span>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <span className="font-semibold text-slate-800">Bảo vệ quyền riêng tư:</span> Khi lập lịch
        trình, chỉ danh sách thẻ sở thích của bạn (gắn nhãn ẩn danh như{' '}
        <span className="font-mono text-slate-800">m1, m2</span>) được gửi tới AI. Tên và email tài
        khoản không bao giờ được gửi lên mô hình.
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {loadError}
        </div>
      )}

      {isLoadingProfile ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Đang tải hồ sơ sở thích…
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {INTEREST_OPTIONS.map((option) => {
              const active = currentSelection.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggle(option.id)}
                  className={`flex flex-col rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-600/20'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        active ? 'text-teal-900' : 'text-slate-900'
                      }`}
                    >
                      {option.label}
                    </span>
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${
                        active
                          ? 'bg-teal-600 text-white'
                          : 'border border-slate-300 text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      ✓
                    </span>
                  </div>
                  <span className="mt-1 text-xs text-slate-500">{option.hint}</span>
                </button>
              );
            })}
          </div>

          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {saveError}
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-800"
            >
              {saveSuccess}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={saving || currentSelection.length === 0}
              onClick={handleClear}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Bỏ chọn tất cả
            </button>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? 'Đang lưu…' : 'Lưu sở thích'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
