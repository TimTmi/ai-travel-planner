'use client';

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
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <h1 className="text-xl font-bold text-slate-900">Lời mời tham gia nhóm</h1>
        <p className="mt-2 text-sm text-slate-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Bạn cần đăng nhập trước khi tham gia nhóm.'}
        </p>
        {!authLoading && (
          <Link
            href={loginUrl}
            className="mt-5 inline-flex rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            Đăng nhập / Đăng ký để tham gia
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase">Lời mời nhóm</p>
      <h1 className="mt-1 text-2xl font-extrabold text-slate-900">Xác nhận tham gia nhóm</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">
        Bạn đang đăng nhập bằng tài khoản{' '}
        <span className="font-semibold text-slate-900">{user?.email}</span>. Sau khi tham gia, bạn
        có thể xem tổng ngân sách nhóm và tự đặt hạn mức chi tiêu cá nhân của riêng mình.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="mt-6 space-y-3">
        <button
          type="button"
          disabled={joining}
          onClick={() => void handleConfirmJoin()}
          className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {joining ? 'Đang tham gia nhóm…' : 'Tham gia nhóm'}
        </button>

        <button
          type="button"
          disabled={joining}
          onClick={() => void handleSwitchAccount()}
          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Đăng xuất để dùng tài khoản khác
        </button>
      </div>

      <div className="mt-5 text-center">
        <Link href="/groups" className="text-xs font-medium text-slate-500 hover:text-slate-700">
          Quay lại danh sách nhóm của bạn
        </Link>
      </div>
    </div>
  );
}
