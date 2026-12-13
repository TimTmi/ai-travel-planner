'use client';

import { ArrowLeft, CheckCircle2, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { formatProblemMessage, joinGroup } from '../../../lib/groups-api';

export default function JoinGroupPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const router = useRouter();
  const { user, accessToken, loading: authLoading, signOut } = useAuth();

  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loginUrl = `/login?next=${encodeURIComponent(`/join/${token}`)}`;

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(loginUrl);
    }
  }, [authLoading, user, router, loginUrl]);

  const handleConfirmJoin = async () => {
    if (!accessToken || !token) return;
    setJoining(true);
    setError(null);
    try {
      const group = await joinGroup(accessToken, token);
      router.push(`/groups/${group.id}`);
    } catch (err) {
      setError(
        formatProblemMessage(
          err,
          'Không thể tham gia nhóm. Đường dẫn mời có thể không hợp lệ hoặc đã bị chủ nhóm đổi mới.',
        ),
      );
      setJoining(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOut();
    router.push(loginUrl);
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F4F1] text-[#0D6E5B]">
          <UserPlus className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-extrabold text-stone-900">Lời mời tham gia nhóm</h1>
        <p className="mt-2 text-sm text-stone-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Bạn cần đăng nhập trước khi tham gia nhóm.'}
        </p>
        {!authLoading && (
          <Link
            href={loginUrl}
            className="mt-5 inline-flex rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
          >
            Đăng nhập / Đăng ký để tham gia
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="animate-fade-up mx-auto max-w-lg overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-[#095244] to-[#0D6E5B] px-6 py-6 text-white sm:px-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Thiệp mời tham gia nhóm</span>
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
          Xác nhận tham gia nhóm đi chơi
        </h1>
        <p className="mt-1 text-xs text-emerald-100/90">
          Tham gia để xem ngân sách nhóm, đặt hạn mức cá nhân và nhận lịch trình đã lưu.
        </p>
      </div>

      <div className="p-6 sm:p-8">
        <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4 text-sm text-stone-700">
          <p className="text-xs font-medium text-stone-500">Tài khoản đang đăng nhập</p>
          <p className="mt-1 font-bold text-stone-900">{user?.email}</p>
          <p className="mt-2 flex items-start gap-1.5 text-xs text-stone-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
            <span>
              Các thành viên khác trong nhóm không nhìn thấy email của bạn — chỉ thấy nhãn ẩn danh
              và hạn mức chi tiêu bạn tự đặt.
            </span>
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-6 space-y-3">
          <button
            type="button"
            disabled={joining}
            onClick={() => void handleConfirmJoin()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>{joining ? 'Đang tham gia nhóm…' : 'Tham gia nhóm'}</span>
          </button>

          <button
            type="button"
            disabled={joining}
            onClick={() => void handleSwitchAccount()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Đăng xuất để dùng tài khoản khác</span>
          </button>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/groups"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 transition-colors hover:text-[#0D6E5B]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Quay lại danh sách nhóm của bạn</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
