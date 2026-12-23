'use client';

import {
  AlertTriangle,
  Ban,
  Check,
  Flag,
  HeartHandshake,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  UserX,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../components/auth-provider';
import { CardListSkeleton } from '../../components/ui/skeleton';
import {
  blockCompanion,
  formatInterestLabel,
  formatReportReason,
  getBlockedCompanions,
  getCompanionReports,
  getCompanions,
  getMatchTier,
  REPORT_REASON_OPTIONS,
  reportCompanion,
  unblockCompanion,
  updateCompanionOptIn,
  type BlockedCompanion,
  type CompanionCandidate,
  type CompanionReportItem,
  type CompanionReportReason,
} from '../../lib/companions-api';
import { formatProblemMessage } from '../../lib/groups-api';
import { getMyProfile, type UserRole } from '../../lib/profile-api';

type ActiveTab = 'suggestions' | 'blocked' | 'reports';

function ScoreRing({ score }: { score: number | null }) {
  const tier = getMatchTier(score);
  const radius = 23;
  const circumference = 2 * Math.PI * radius;
  const progress = score === null ? 0 : Math.max(0, Math.min(100, score));
  const dashOffset = circumference * (1 - progress / 100);

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
          <circle cx="28" cy="28" r={radius} fill="none" stroke="#E7E5E4" strokeWidth="4.5" />
          {score !== null && (
            <circle
              cx="28"
              cy="28"
              r={radius}
              fill="none"
              stroke={tier.strokeColor}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          )}
        </svg>
        <span
          className={`absolute text-sm font-extrabold tabular-nums ${tier.scoreTextClass}`}
          aria-label={score === null ? 'Chưa có điểm AI' : `Điểm ghép AI ${score} trên 100`}
        >
          {score === null ? '—' : score}
        </span>
      </div>
      <span
        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${tier.badgeClass}`}
      >
        {tier.label}
      </span>
    </div>
  );
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export default function CompanionsPage() {
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<ActiveTab>('suggestions');
  const [optIn, setOptIn] = useState<boolean>(false);
  const [myInterests, setMyInterests] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<CompanionCandidate[]>([]);
  const [blockedCount, setBlockedCount] = useState<number>(0);
  const [blocks, setBlocks] = useState<BlockedCompanion[]>([]);
  const [reports, setReports] = useState<CompanionReportItem[]>([]);
  const [role, setRole] = useState<UserRole>('MEMBER');

  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingOptIn, setTogglingOptIn] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<CompanionCandidate | null>(null);
  const [reportReason, setReportReason] = useState<CompanionReportReason>('SPAM');
  const [reportNote, setReportNote] = useState('');
  const [reportAlsoBlock, setReportAlsoBlock] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=/companions');
    }
  }, [authLoading, user, router]);

  const fetchCompanionBundle = useCallback(async (token: string) => {
    const [companionsRes, blocksRes, reportsRes, profileRes] = await Promise.all([
      getCompanions(token),
      getBlockedCompanions(token),
      getCompanionReports(token),
      getMyProfile(token).catch(() => null),
    ]);
    return { companionsRes, blocksRes, reportsRes, profileRes };
  }, []);

  const applyBundle = useCallback((bundle: Awaited<ReturnType<typeof fetchCompanionBundle>>) => {
    setOptIn(bundle.companionsRes.optIn);
    setMyInterests(bundle.companionsRes.myInterests);
    setCandidates(bundle.companionsRes.candidates);
    setBlockedCount(bundle.companionsRes.blockedCount);
    setBlocks(bundle.blocksRes.blocks);
    setReports(bundle.reportsRes.reports);
    if (bundle.profileRes) setRole(bundle.profileRes.role);
  }, []);

  const fetchAll = useCallback(
    async (token: string) => {
      const bundle = await fetchCompanionBundle(token);
      applyBundle(bundle);
    },
    [applyBundle, fetchCompanionBundle],
  );

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    void fetchCompanionBundle(accessToken)
      .then((bundle) => {
        if (!active) return;
        applyBundle(bundle);
        setLoadedToken(accessToken);
        setErrorBanner(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadedToken(accessToken);
        setErrorBanner(formatProblemMessage(err, 'Không thể tải danh sách bạn đồng hành.'));
      });

    return () => {
      active = false;
    };
  }, [accessToken, applyBundle, fetchCompanionBundle]);

  const handleRefresh = async () => {
    if (!accessToken) return;
    setRefreshing(true);
    setErrorBanner(null);
    try {
      await fetchAll(accessToken);
    } catch (err) {
      setErrorBanner(formatProblemMessage(err, 'Không thể làm mới danh sách.'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleOptIn = async (next: boolean) => {
    if (!accessToken || togglingOptIn) return;
    setTogglingOptIn(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const updated = await updateCompanionOptIn(accessToken, next);
      setOptIn(updated.optIn);
      await fetchAll(accessToken);
      setStatusBanner(
        updated.optIn
          ? 'Đã bật tìm bạn đồng hành! Dưới đây là những người có cùng sở thích với bạn.'
          : 'Đã tắt tìm bạn đồng hành. Hồ sơ của bạn đã ẩn khỏi danh sách ghép đôi.',
      );
    } catch (err) {
      setErrorBanner(formatProblemMessage(err, 'Không thể cập nhật trạng thái tham gia.'));
    } finally {
      setTogglingOptIn(false);
    }
  };

  const handleBlock = async (candidate: CompanionCandidate) => {
    if (!accessToken || busyUserId) return;
    setBusyUserId(candidate.userId);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      await blockCompanion(accessToken, candidate.userId);
      setConfirmBlockId(null);
      await fetchAll(accessToken);
      setStatusBanner(
        `Đã chặn ${candidate.displayLabel}. Hai bên sẽ không còn nhìn thấy nhau trong danh sách bạn đồng hành.`,
      );
    } catch (err) {
      setErrorBanner(formatProblemMessage(err, 'Không thể chặn người dùng này.'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUnblock = async (blocked: BlockedCompanion) => {
    if (!accessToken || busyUserId) return;
    setBusyUserId(blocked.userId);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      await unblockCompanion(accessToken, blocked.userId);
      await fetchAll(accessToken);
      setStatusBanner(`Đã bỏ chặn ${blocked.displayLabel}.`);
    } catch (err) {
      setErrorBanner(formatProblemMessage(err, 'Không thể bỏ chặn người dùng này.'));
    } finally {
      setBusyUserId(null);
    }
  };

  const openReportModal = (candidate: CompanionCandidate) => {
    setReportTarget(candidate);
    setReportReason('SPAM');
    setReportNote('');
    setReportAlsoBlock(false);
    setReportError(null);
  };

  const handleSubmitReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken || !reportTarget || submittingReport) return;

    setSubmittingReport(true);
    setReportError(null);
    setStatusBanner(null);

    try {
      await reportCompanion(accessToken, reportTarget.userId, {
        reason: reportReason,
        note: reportNote.trim() || undefined,
      });
      if (reportAlsoBlock) {
        await blockCompanion(accessToken, reportTarget.userId);
      }
      const targetName = reportTarget.displayLabel;
      const alsoBlocked = reportAlsoBlock;
      setReportTarget(null);
      await fetchAll(accessToken);
      setStatusBanner(
        alsoBlocked
          ? `Đã gửi báo cáo và chặn ${targetName}.`
          : `Đã gửi báo cáo đối với ${targetName}. Cảm ơn bạn đã giúp giữ cộng đồng an toàn.`,
      );
    } catch (err) {
      setReportError(formatProblemMessage(err, 'Không thể gửi báo cáo. Vui lòng thử lại.'));
    } finally {
      setSubmittingReport(false);
    }
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Vui lòng đăng nhập để tìm bạn đồng hành.'}
        </p>
        {!authLoading && (
          <Link
            href="/login?next=/companions"
            className="mt-4 inline-flex rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
          >
            Đi tới trang đăng nhập
          </Link>
        )}
      </div>
    );
  }

  const isInitialLoading = accessToken !== null && loadedToken !== accessToken;
  const noteLength = [...reportNote].length;

  return (
    <div className="animate-fade-up space-y-6">
      {/* Editorial Hero + Opt-in Control */}
      <section className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-bold text-[#095244]">
              <HeartHandshake className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
              <span>Tìm bạn đồng hành · Chấm điểm AI</span>
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
              Bạn đồng hành TP.HCM
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-stone-600">
              Khám phá những thành viên đã đồng ý tham gia và xem mức độ hợp gu (0–100) do AI phân
              tích từ danh sách sở thích du lịch của bạn.
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4 sm:min-w-[290px]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-stone-900">Tham gia tìm bạn đồng hành</p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {optIn ? 'Đang hiển thị với người khác' : 'Đang ẩn khỏi danh sách'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optIn}
                aria-label="Bật hoặc tắt tham gia tìm bạn đồng hành"
                disabled={isInitialLoading || togglingOptIn}
                onClick={() => void handleToggleOptIn(!optIn)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-[#0D6E5B]/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
                  optIn ? 'bg-[#0D6E5B]' : 'bg-stone-300'
                }`}
              >
                <span
                  className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-xs transition-transform ${
                    optIn ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {optIn && (
              <div className="flex items-center justify-between border-t border-stone-200/70 pt-2.5 text-xs">
                <span className="font-medium text-[#095244]">
                  {candidates.length} gợi ý phù hợp
                </span>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefresh()}
                  className="inline-flex items-center gap-1 font-semibold text-stone-600 transition-colors hover:text-[#0D6E5B] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Làm mới</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Privacy strip */}
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/55 px-4 py-3 text-xs leading-relaxed text-stone-700">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
          <div>
            <span className="font-bold text-stone-900">Quyền riêng tư được bảo vệ: </span>
            Hệ thống chỉ gửi các thẻ sở thích ẩn danh cho AI để chấm điểm — không bao giờ gửi ID,
            tên hiển thị hay email. Khi bạn chặn ai đó, hai bên sẽ ẩn khỏi nhau theo cả hai chiều.
          </div>
        </div>

        {/* Caller interests quick strip */}
        {!isInitialLoading && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-stone-500">Sở thích của bạn:</span>
              {myInterests.length === 0 ? (
                <span className="text-xs text-amber-700">
                  Chưa chọn sở thích nào — hãy cập nhật để AI chấm điểm chính xác hơn.
                </span>
              ) : (
                myInterests.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-[#FAF9F6] px-2.5 py-0.5 text-xs font-medium text-stone-700 ring-1 ring-stone-200/90"
                  >
                    {formatInterestLabel(tag)}
                  </span>
                ))
              )}
            </div>
            <Link
              href="/profile"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#FAF9F6] hover:text-[#095244]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chỉnh sở thích</span>
            </Link>
          </div>
        )}
      </section>

      {errorBanner && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorBanner}</span>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-4 py-3 text-sm font-medium text-[#095244]"
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
            <span>{statusBanner}</span>
          </div>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setStatusBanner(null)}
            className="rounded-lg p-1 text-[#095244]/70 hover:bg-[#0D6E5B]/10 hover:text-[#095244]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Section tabs */}
      <div
        role="tablist"
        aria-label="Danh mục bạn đồng hành"
        className="flex flex-wrap items-center gap-2 border-b border-stone-200/80 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'suggestions'}
          onClick={() => setTab('suggestions')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
            tab === 'suggestions'
              ? 'bg-[#0D6E5B] text-white shadow-xs'
              : 'bg-white text-stone-600 ring-1 ring-stone-200/80 hover:bg-stone-50 hover:text-stone-900'
          }`}
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          <span>Gợi ý ghép đôi</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
              tab === 'suggestions' ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {candidates.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'blocked'}
          onClick={() => setTab('blocked')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
            tab === 'blocked'
              ? 'bg-[#0D6E5B] text-white shadow-xs'
              : 'bg-white text-stone-600 ring-1 ring-stone-200/80 hover:bg-stone-50 hover:text-stone-900'
          }`}
        >
          <UserX className="h-4 w-4" aria-hidden="true" />
          <span>Đã chặn</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
              tab === 'blocked' ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {blockedCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'reports'}
          onClick={() => setTab('reports')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
            tab === 'reports'
              ? 'bg-[#0D6E5B] text-white shadow-xs'
              : 'bg-white text-stone-600 ring-1 ring-stone-200/80 hover:bg-stone-50 hover:text-stone-900'
          }`}
        >
          <Flag className="h-4 w-4" aria-hidden="true" />
          <span>{role === 'ADMIN' ? 'Tất cả báo cáo' : 'Báo cáo đã gửi'}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
              tab === 'reports' ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
            }`}
          >
            {reports.length}
          </span>
        </button>
      </div>

      {/* Main Content */}
      {isInitialLoading ? (
        <CardListSkeleton count={4} />
      ) : tab === 'suggestions' ? (
        !optIn ? (
          <div className="rounded-3xl border border-stone-200/80 bg-white p-8 text-center shadow-xs sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F4F1] text-[#0D6E5B]">
              <HeartHandshake className="h-7 w-7" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-xl font-extrabold text-stone-900">
              Bật tham gia để xem bạn đồng hành hợp gu
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-stone-600">
              Tính năng Tìm bạn đồng hành mặc định ở trạng thái ẩn để bảo vệ quyền riêng tư. Khi bạn
              bật tham gia, hệ thống chỉ hiển thị những thành viên khác cũng đã bật tham gia và chấm
              điểm tương hợp bằng AI dựa trên thẻ sở thích.
            </p>
            <div className="mx-auto mt-6 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
              <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3.5">
                <p className="text-xs font-bold text-stone-900">Tự nguyện 2 chiều</p>
                <p className="mt-1 text-xs text-stone-600">
                  Có thể tắt tham gia bất cứ lúc nào chỉ với một nút gạt.
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3.5">
                <p className="text-xs font-bold text-stone-900">AI không thấy PII</p>
                <p className="mt-1 text-xs text-stone-600">
                  Chỉ gửi danh sách thẻ sở thích, không gửi tên hay email.
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3.5">
                <p className="text-xs font-bold text-stone-900">Chặn & báo cáo ngay</p>
                <p className="mt-1 text-xs text-stone-600">
                  Chặn sẽ ẩn cả hai chiều ngay lập tức khỏi danh sách.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={togglingOptIn}
              onClick={() => void handleToggleOptIn(true)}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] disabled:opacity-60"
            >
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              <span>{togglingOptIn ? 'Đang bật…' : 'Bật tham gia Tìm bạn đồng hành'}</span>
            </button>
          </div>
        ) : candidates.length === 0 ? (
          <div className="rounded-3xl border border-stone-200/80 bg-white p-10 text-center shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-500">
              <Sparkles className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-stone-900">
              Hiện chưa có bạn đồng hành nào khác tham gia
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-stone-600">
              Bạn đã bật tham gia thành công. Khi có thêm thành viên khác bật Tìm bạn đồng hành, hệ
              thống sẽ tự động tính điểm hợp gu bằng AI tại đây.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {candidates.map((candidate) => {
              const initial = [...candidate.displayLabel][0]?.toUpperCase() ?? 'T';
              const sharedSet = new Set(candidate.sharedInterests);
              const isConfirmingBlock = confirmBlockId === candidate.userId;
              const isBusy = busyUserId === candidate.userId;

              return (
                <article
                  key={candidate.userId}
                  className="flex flex-col justify-between rounded-3xl border border-stone-200/80 bg-white p-5 shadow-xs transition-all hover:border-stone-300 hover:shadow-sm"
                >
                  <div className="space-y-4">
                    {/* Header: Avatar + Name + Score Gauge */}
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div
                          aria-hidden="true"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E6F4F1] text-base font-extrabold text-[#095244] ring-1 ring-[#0D6E5B]/20"
                        >
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-extrabold text-stone-900">
                            {candidate.displayLabel}
                          </h2>
                          <p className="mt-0.5 text-xs font-medium text-stone-500">
                            {candidate.sharedCount > 0
                              ? `${candidate.sharedCount} sở thích chung`
                              : 'Chưa trùng sở thích chính'}
                          </p>
                        </div>
                      </div>
                      <ScoreRing score={candidate.match.score} />
                    </div>

                    {/* AI match reason */}
                    <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] px-4 py-3">
                      <div className="flex items-start gap-2">
                        <Sparkles
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            candidate.match.status === 'available'
                              ? 'text-[#0D6E5B]'
                              : 'text-stone-400'
                          }`}
                          aria-hidden="true"
                        />
                        {candidate.match.status === 'available' && candidate.match.reason ? (
                          <p className="text-xs leading-relaxed text-stone-700">
                            {candidate.match.reason}
                          </p>
                        ) : (
                          <p className="text-xs leading-relaxed text-stone-500">
                            Điểm ghép AI hiện tạm thời chưa khả dụng. Bạn vẫn có thể xem các sở
                            thích chung bên dưới.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Interest tags */}
                    <div className="flex flex-wrap gap-1.5">
                      {candidate.interests.length === 0 ? (
                        <span className="text-xs text-stone-400">Chưa cập nhật sở thích</span>
                      ) : (
                        candidate.interests.map((tag) => {
                          const isShared = sharedSet.has(tag);
                          return (
                            <span
                              key={tag}
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                isShared
                                  ? 'bg-[#E6F4F1] text-[#095244] ring-1 ring-[#0D6E5B]/25'
                                  : 'bg-stone-100 text-stone-600'
                              }`}
                            >
                              {isShared && <Check className="h-3 w-3" aria-hidden="true" />}
                              <span>{formatInterestLabel(tag)}</span>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-4">
                    {isConfirmingBlock ? (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 ring-1 ring-rose-200">
                        <span className="text-xs font-semibold text-rose-900">
                          Chặn {candidate.displayLabel} theo cả 2 chiều?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmBlockId(null)}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleBlock(candidate)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                          >
                            {isBusy ? 'Đang chặn…' : 'Xác nhận chặn'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmBlockId(candidate.userId)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Chặn</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openReportModal(candidate)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Báo cáo</span>
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : tab === 'blocked' ? (
        blocks.length === 0 ? (
          <div className="rounded-3xl border border-stone-200/80 bg-white p-10 text-center shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-500">
              <UserX className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-stone-900">Bạn chưa chặn người dùng nào</h2>
            <p className="mt-1.5 text-sm text-stone-600">
              Những tài khoản bạn chặn sẽ xuất hiện tại đây để bạn dễ dàng bỏ chặn nếu muốn.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {blocks.map((blocked) => {
              const isBusy = busyUserId === blocked.userId;
              return (
                <div
                  key={blocked.userId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white px-5 py-4 shadow-xs"
                >
                  <div>
                    <p className="text-sm font-bold text-stone-900">{blocked.displayLabel}</p>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Đã chặn lúc {formatDateTime(blocked.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleUnblock(blocked)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition-colors hover:border-[#0D6E5B] hover:bg-[#E6F4F1] hover:text-[#095244] disabled:opacity-60"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isBusy ? 'Đang bỏ chặn…' : 'Bỏ chặn'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )
      ) : reports.length === 0 ? (
        <div className="rounded-3xl border border-stone-200/80 bg-white p-10 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-500">
            <Flag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-stone-900">Chưa có báo cáo nào</h2>
          <p className="mt-1.5 text-sm text-stone-600">
            Các báo cáo bạn gửi về hành vi không phù hợp sẽ được lưu lại tại đây.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => (
            <article
              key={report.id}
              className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-stone-900">
                      Báo cáo: {report.reportedLabel}
                    </span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 ring-1 ring-amber-300/70">
                      {formatReportReason(report.reason)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Người gửi: {report.reporterLabel} · {formatDateTime(report.createdAt)}
                  </p>
                </div>
              </div>
              {report.note && (
                <p className="mt-3 rounded-xl bg-[#FAF9F6] px-3.5 py-2.5 text-xs leading-relaxed text-stone-700 ring-1 ring-stone-200/70">
                  {report.note}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Report Modal — portaled to document.body so parent animations never trap position:fixed */}
      {reportTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-dialog-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !submittingReport) setReportTarget(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/55 p-4 backdrop-blur-xs"
          >
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 id="report-dialog-title" className="text-lg font-extrabold text-stone-900">
                    Báo cáo {reportTarget.displayLabel}
                  </h2>
                  <p className="mt-1 text-xs text-stone-500">
                    Báo cáo sẽ được ghi nhận cho quản trị viên xem xét.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Đóng hộp thoại báo cáo"
                  onClick={() => setReportTarget(null)}
                  className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmitReport(e)} className="mt-5 space-y-4">
                <fieldset className="space-y-2">
                  <legend className="text-xs font-bold tracking-wide text-stone-700 uppercase">
                    Chọn lý do
                  </legend>
                  {REPORT_REASON_OPTIONS.map((option) => {
                    const selected = reportReason === option.id;
                    return (
                      <label
                        key={option.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors ${
                          selected
                            ? 'border-[#0D6E5B] bg-[#E6F4F1]/60'
                            : 'border-stone-200 hover:bg-[#FAF9F6]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="report-reason"
                          value={option.id}
                          checked={selected}
                          onChange={() => setReportReason(option.id)}
                          className="mt-0.5 accent-[#0D6E5B]"
                        />
                        <div>
                          <p className="text-sm font-bold text-stone-900">{option.label}</p>
                          <p className="text-xs text-stone-500">{option.hint}</p>
                        </div>
                      </label>
                    );
                  })}
                </fieldset>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="report-note" className="text-xs font-bold text-stone-700">
                      Ghi chú thêm (không bắt buộc)
                    </label>
                    <span
                      className={`text-xs tabular-nums ${
                        noteLength > 500 ? 'font-bold text-red-600' : 'text-stone-400'
                      }`}
                    >
                      {noteLength} / 500
                    </span>
                  </div>
                  <textarea
                    id="report-note"
                    rows={3}
                    value={reportNote}
                    maxLength={500}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="Mô tả ngắn gọn điều khiến bạn không thoải mái..."
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-[#FAF9F6] px-3.5 py-2.5 text-xs font-medium text-stone-700 ring-1 ring-stone-200/80">
                  <input
                    type="checkbox"
                    checked={reportAlsoBlock}
                    onChange={(e) => setReportAlsoBlock(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#0D6E5B]"
                  />
                  <span>Đồng thời chặn {reportTarget.displayLabel} theo cả hai chiều</span>
                </label>

                {reportError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
                  >
                    {reportError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={submittingReport}
                    onClick={() => setReportTarget(null)}
                    className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReport || noteLength > 500}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-amber-700 disabled:opacity-60"
                  >
                    <Flag className="h-4 w-4" aria-hidden="true" />
                    <span>{submittingReport ? 'Đang gửi…' : 'Gửi báo cáo'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
