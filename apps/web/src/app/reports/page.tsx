'use client';

import { CalendarDays, Flag, LogIn, ScrollText } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { EmptyState } from '../../components/ui/empty-state';
import { CardListSkeleton } from '../../components/ui/skeleton';
import { formatDateTimeVi } from '../../lib/groups-api';
import { formatPlanProblemMessage } from '../../lib/plans-api';
import { formatReasonVi, listReports, type StopReport } from '../../lib/reports-api';

// reports.md §4: an admin sees every report; a member, the reports on their groups' plans. Each
// report links to its plan and, when an agent built the plan, to the log of that run.
export default function ReportsPage() {
  const { user, accessToken, loading: authLoading } = useAuth();
  const [reports, setReports] = useState<StopReport[]>([]);
  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void listReports(accessToken)
      .then((list) => {
        if (!active) return;
        setReports(list);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(formatPlanProblemMessage(err, 'Không thể tải danh sách báo lỗi.').message);
      })
      .finally(() => {
        if (!active) return;
        setLoadedToken(accessToken);
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  if (authLoading || (accessToken && loadedToken !== accessToken)) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="animate-shimmer h-24 rounded-3xl" />
        <CardListSkeleton count={3} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="animate-fade-up mx-auto max-w-2xl">
        <EmptyState
          title="Đăng nhập để xem báo lỗi"
          description="Danh sách báo lỗi các điểm dừng trong lịch trình của nhóm bạn."
          action={
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Đăng nhập</span>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="animate-fade-up mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="inline-flex items-center gap-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          <Flag className="h-6 w-6 text-amber-600" aria-hidden="true" />
          <span>Báo lỗi điểm dừng</span>
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Các điểm dừng được báo đóng cửa, sai giá, quá xa hoặc không phù hợp trong lịch trình đã
          lưu của nhóm. Mỗi báo lỗi gắn với nhật ký của lượt AI đã tạo lịch trình đó.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-800">
          {error}
        </p>
      )}

      {!error && reports.length === 0 ? (
        <EmptyState
          title="Chưa có báo lỗi nào"
          description="Mở một lịch trình đã lưu của nhóm và bấm “Báo lỗi” trên điểm dừng có vấn đề."
        />
      ) : (
        <ul className="space-y-3">
          {reports.map((r) => (
            <li
              key={r.id}
              className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                  {formatReasonVi(r.reason)}
                </span>
                <Link
                  href={`/places/${encodeURIComponent(r.placeId)}`}
                  className="font-bold text-stone-900 hover:text-[#0D6E5B] hover:underline"
                >
                  {r.placeName ?? r.placeId}
                </Link>
                <span className="inline-flex items-center gap-1 text-xs text-stone-500 tabular-nums">
                  <CalendarDays className="h-3 w-3" aria-hidden="true" />
                  {r.date} · điểm dừng {r.stopIndex + 1} · phiên bản {r.planVersion}
                </span>
              </div>
              {r.note && (
                <p className="mt-2 text-sm whitespace-pre-line text-stone-700">{r.note}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-stone-500">
                  {r.reporterLabel} · {formatDateTimeVi(r.createdAt)}
                </span>
                <Link
                  href={`/plans/${r.planId}`}
                  className="font-semibold text-[#0D6E5B] hover:underline"
                >
                  Xem lịch trình
                </Link>
                {r.runId ? (
                  <Link
                    href={`/runs/${r.runId}`}
                    className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] hover:underline"
                  >
                    <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Nhật ký lượt AI</span>
                  </Link>
                ) : (
                  <span className="text-stone-500">Lập thủ công, không có lượt AI</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
