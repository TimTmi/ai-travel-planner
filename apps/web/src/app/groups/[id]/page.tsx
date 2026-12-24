'use client';

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Gauge,
  Hand,
  Link2,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { BudgetBar } from '../../../components/ui/budget-bar';
import { EmptyState } from '../../../components/ui/empty-state';
import { DetailPageSkeleton } from '../../../components/ui/skeleton';
import {
  computeLowestCap,
  formatDateTimeVi,
  formatProblemMessage,
  formatVnd,
  getGroup,
  labelGroupMembers,
  parseVndInput,
  rotateInviteToken,
  setSpendingCap,
  type AffectedPlan,
  type GroupDetail,
} from '../../../lib/groups-api';
import { listGroupPlans, type PlanDetail } from '../../../lib/plans-api';

const EMPTY_SUBSCRIBE = () => () => {};

function useBrowserOrigin(): string {
  return useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => window.location.origin,
    () => '',
  );
}

function memberAvatarText(label: string, isSelf: boolean, idx: number): string {
  if (isSelf) return 'B';
  const match = /\d+/.exec(label);
  return match ? match[0] : String(idx + 1);
}

export default function GroupDetailPage() {
  const params = useParams<{ id: string }>();
  const groupId = params.id;
  const router = useRouter();
  const origin = useBrowserOrigin();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [plans, setPlans] = useState<PlanDetail[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [capInput, setCapInput] = useState('');
  const [savingCap, setSavingCap] = useState(false);
  const [capError, setCapError] = useState<string | null>(null);
  const [capSuccess, setCapSuccess] = useState<string | null>(null);
  const [affectedPlans, setAffectedPlans] = useState<AffectedPlan[]>([]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`);
    }
  }, [authLoading, user, router, groupId]);

  useEffect(() => {
    if (!accessToken || !user || !groupId) return;
    let active = true;

    void Promise.all([getGroup(accessToken, groupId), listGroupPlans(accessToken, groupId)])
      .then(([detail, groupPlans]) => {
        if (!active) return;
        setGroup(detail);
        setPlans(groupPlans);
        setLoadError(null);
        const selfId = user.id.toLowerCase();
        const me = detail.members.find((m) => m.userId.toLowerCase() === selfId);
        setCapInput(me && me.capVnd !== null ? String(me.capVnd) : '');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setGroup(null);
        setPlans(null);
        setLoadError(
          formatProblemMessage(err, 'Không tìm thấy nhóm hoặc bạn không phải thành viên nhóm này.'),
        );
      });

    return () => {
      active = false;
    };
  }, [accessToken, user, groupId]);

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading ? 'Đang kiểm tra phiên đăng nhập…' : 'Vui lòng đăng nhập để xem nhóm này.'}
        </p>
        {!authLoading && (
          <Link
            href={`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`}
            className="mt-4 inline-flex rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
          >
            Đi tới trang đăng nhập
          </Link>
        )}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700"
        >
          {loadError}
        </div>
        <Link
          href="/groups"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại danh sách nhóm</span>
        </Link>
      </div>
    );
  }

  if (!group || !user || !accessToken) {
    return <DetailPageSkeleton />;
  }

  const selfId = user.id.toLowerCase();
  const isCreator = group.createdBy?.toLowerCase() === selfId;
  const lowestCap = computeLowestCap(group.members);
  const labeledMembers = labelGroupMembers(group.members, selfId, group.createdBy);
  const invitePath = `/join/${group.inviteToken}`;
  const shareUrl = origin ? `${origin}${invitePath}` : invitePath;

  const handleCopyInvite = async () => {
    setInviteError(null);
    setInviteMessage(null);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setInviteError('Trình duyệt không cho sao chép tự động. Bạn hãy bôi đen và copy đường dẫn.');
    }
  };

  const handleRotateInvite = async () => {
    setRotating(true);
    setInviteError(null);
    setInviteMessage(null);
    try {
      const rotated = await rotateInviteToken(accessToken, group.id);
      setGroup((prev) => (prev ? { ...prev, inviteToken: rotated.inviteToken } : prev));
      setInviteMessage('Đã tạo đường dẫn mời mới. Đường dẫn cũ đã hết hiệu lực ngay lập tức.');
    } catch (err) {
      setInviteError(formatProblemMessage(err, 'Không thể tạo lại đường dẫn mời.'));
    } finally {
      setRotating(false);
    }
  };

  const applyCap = async (nextCap: number | null) => {
    setSavingCap(true);
    setCapError(null);
    setCapSuccess(null);
    setAffectedPlans([]);

    try {
      const result = await setSpendingCap(accessToken, group.id, user.id, nextCap);
      setGroup((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          members: prev.members.map((member) =>
            member.userId.toLowerCase() === selfId
              ? { ...member, capVnd: result.capVnd, updatedAt: result.updatedAt }
              : member,
          ),
        };
      });
      setCapInput(result.capVnd === null ? '' : String(result.capVnd));
      setAffectedPlans(result.affectedPlans);
      setCapSuccess(
        result.capVnd === null
          ? 'Đã xóa hạn mức chi tiêu cá nhân của bạn.'
          : `Đã cập nhật hạn mức cá nhân của bạn thành ${formatVnd(result.capVnd)}.`,
      );
    } catch (err) {
      setCapError(formatProblemMessage(err, 'Không thể lưu hạn mức chi tiêu.'));
    } finally {
      setSavingCap(false);
    }
  };

  const handleSaveCap = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCapError(null);

    const trimmed = capInput.trim();
    if (trimmed === '') {
      await applyCap(null);
      return;
    }

    const parsed = parseVndInput(trimmed);
    if (parsed === null) {
      setCapError('Hạn mức phải là số nguyên VND không âm (hoặc để trống để bỏ hạn mức).');
      return;
    }

    await applyCap(parsed);
  };

  return (
    <div className="animate-fade-up space-y-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/groups"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] transition-colors hover:text-[#095244]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Danh sách nhóm</span>
          </Link>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            Chi tiết nhóm đi chơi
          </h1>
          <p className="mt-1 text-xs text-stone-500">Tạo lúc {formatDateTimeVi(group.createdAt)}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isCreator && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4F1] px-3 py-1.5 text-xs font-semibold text-[#095244]">
              <Crown className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
              <span>Bạn là chủ nhóm</span>
            </span>
          )}
          <Link
            href={`/groups/${group.id}/plan`}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:-translate-y-0.5 hover:bg-[#095244] hover:shadow-md"
          >
            <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />
            <span>Lập lịch trình với AI</span>
          </Link>
          <Link
            href={`/groups/${group.id}/plan/manual`}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0D6E5B]/30 bg-white px-4 py-2.5 text-sm font-semibold text-[#095244] shadow-xs transition-all hover:-translate-y-0.5 hover:bg-[#E6F4F1]"
          >
            <Hand className="h-4 w-4" aria-hidden="true" />
            <span>Lập thủ công</span>
          </Link>
        </div>
      </div>

      {/* 3 KPI Stat Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="flex items-start gap-3.5 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-medium text-stone-500">Tổng ngân sách nhóm</p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 tabular-nums">
              {formatVnd(group.totalVnd)}
            </p>
            <p className="mt-1 text-xs text-stone-500">Tổng chi tiêu cả nhóm không vượt mức này</p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Gauge className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-medium text-stone-500">Hạn mức thấp nhất áp dụng</p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-[#0D6E5B] tabular-nums">
              {lowestCap !== null ? formatVnd(lowestCap) : 'Chưa đặt'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              {lowestCap !== null
                ? 'Mỗi thành viên không vượt quá mức này khi lập lịch'
                : 'Chưa ai đặt hạn mức riêng — chỉ giới hạn theo tổng nhóm'}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-medium text-stone-500">Thành viên hiện tại</p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 tabular-nums">
              {group.members.length}
            </p>
            <p className="mt-1 text-xs text-stone-500">Mỗi người tự đặt hạn mức của riêng mình</p>
          </div>
        </div>
      </section>

      {/* Invite Link Section */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-900">Đường dẫn mời thành viên</h2>
              <p className="mt-0.5 text-sm text-stone-600">
                Gửi đường dẫn này cho bạn bè để họ đăng nhập và tham gia vào nhóm.
              </p>
            </div>
          </div>

          {isCreator && (
            <button
              type="button"
              disabled={rotating}
              onClick={() => void handleRotateInvite()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{rotating ? 'Đang tạo mới…' : 'Tạo link mời mới'}</span>
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            readOnly
            aria-label="Đường dẫn mời tham gia nhóm"
            value={shareUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 rounded-xl border border-stone-300 bg-[#FAF9F6] px-3.5 py-2.5 font-mono text-xs text-stone-800 focus:border-[#0D6E5B] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all ${
              copied ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#0D6E5B] hover:bg-[#095244]'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Đã sao chép ✓</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Sao chép link mời</span>
              </>
            )}
          </button>
        </div>

        {isCreator && (
          <p className="mt-2 text-xs text-stone-500">
            Lưu ý: Khi tạo link mời mới, đường dẫn cũ sẽ lập tức không còn dùng được.
          </p>
        )}

        {inviteMessage && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-4 py-3 text-sm text-[#095244]"
          >
            {inviteMessage}
          </div>
        )}
        {inviteError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {inviteError}
          </div>
        )}
      </section>

      {/* Members & Spending Caps */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-stone-900">Thành viên &amp; Hạn mức chi tiêu</h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-stone-600">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
              <span>
                Hệ thống không lưu tên hay email thành viên. Bạn chỉ có thể đặt hoặc xóa hạn mức chi
                tiêu của chính mình.
              </span>
            </p>
          </div>
        </div>

        <div className="mt-5 divide-y divide-stone-200/80 overflow-hidden rounded-2xl border border-stone-200/80">
          {labeledMembers.map(({ member, label, isSelf, isCreator: memberIsCreator }, idx) => {
            const avatarChar = memberAvatarText(label, isSelf, idx);
            return (
              <div key={member.userId} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold tabular-nums ${
                        isSelf ? 'bg-[#0D6E5B] text-white shadow-xs' : 'bg-amber-100 text-amber-900'
                      }`}
                      aria-hidden="true"
                    >
                      {avatarChar}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-stone-900">{label}</span>
                        {isSelf && (
                          <span className="rounded-full bg-[#E6F4F1] px-2.5 py-0.5 text-[11px] font-semibold text-[#095244]">
                            Tài khoản của bạn
                          </span>
                        )}
                        {memberIsCreator && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Crown className="h-3 w-3" aria-hidden="true" />
                            <span>Chủ nhóm</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500">
                        Cập nhật {formatDateTimeVi(member.updatedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="text-right tabular-nums">
                    <p className="text-sm font-bold text-stone-900">
                      {member.capVnd !== null ? formatVnd(member.capVnd) : 'Chưa đặt hạn mức'}
                    </p>
                    {member.capVnd !== null && lowestCap === member.capVnd && (
                      <span className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Hạn mức áp dụng cho nhóm
                      </span>
                    )}
                  </div>
                </div>

                {member.capVnd !== null && group.totalVnd > 0 && (
                  <div className="mt-3 max-w-md">
                    <BudgetBar
                      label="Tỷ lệ hạn mức so với tổng ngân sách nhóm"
                      valueVnd={member.capVnd}
                      limitVnd={group.totalVnd}
                      compact
                    />
                  </div>
                )}

                {isSelf ? (
                  <div className="mt-4 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
                    <form
                      onSubmit={(e) => void handleSaveCap(e)}
                      className="flex flex-col gap-3 sm:flex-row sm:items-end"
                    >
                      <div className="flex-1">
                        <label
                          htmlFor="myCapVnd"
                          className="block text-xs font-semibold text-stone-700"
                        >
                          Hạn mức tối đa của bạn (VND, tối đa {formatVnd(group.totalVnd)})
                        </label>
                        <input
                          id="myCapVnd"
                          type="text"
                          inputMode="numeric"
                          value={capInput}
                          onChange={(e) => setCapInput(e.target.value)}
                          placeholder="Ví dụ: 600000 (để trống nếu không giới hạn)"
                          className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={savingCap}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#095244] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <Save className="h-4 w-4" aria-hidden="true" />
                          <span>{savingCap ? 'Đang lưu…' : 'Lưu hạn mức'}</span>
                        </button>
                        {member.capVnd !== null && (
                          <button
                            type="button"
                            disabled={savingCap}
                            onClick={() => void applyCap(null)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>Xóa hạn mức</span>
                          </button>
                        )}
                      </div>
                    </form>

                    {capError && (
                      <div
                        role="alert"
                        className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
                      >
                        {capError}
                      </div>
                    )}

                    {capSuccess && (
                      <div
                        role="status"
                        className="mt-3 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-4 py-2.5 text-sm text-[#095244]"
                      >
                        {capSuccess}
                      </div>
                    )}

                    {affectedPlans.length > 0 && (
                      <div
                        role="status"
                        className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
                      >
                        Lưu ý: Có {affectedPlans.length} lịch trình đã lưu của nhóm hiện vượt quá
                        hạn mức mới và đã được đánh dấu cần xem lại.
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-2.5 text-xs text-stone-500">
                    Chỉ thành viên này mới có quyền thay đổi hạn mức chi tiêu của họ.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Group Plans */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-900">Lịch trình của nhóm</h2>
              <p className="mt-0.5 text-sm text-stone-600">
                Lịch trình đã lưu hiển thị cho cả nhóm. Bản nháp chưa lưu chỉ mình người tạo nhìn
                thấy.
              </p>
            </div>
          </div>

          <Link
            href={`/groups/${group.id}/plan`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-3.5 py-2 text-xs font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tạo lịch trình mới</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {plans === null ? (
          <p className="mt-4 text-sm text-stone-500">Đang tải danh sách lịch trình…</p>
        ) : plans.length === 0 ? (
          <div className="mt-5">
            <EmptyState
              compact
              title="Nhóm chưa có lịch trình nào"
              description="Bắt đầu với Bước 1 để AI chọn khung ngày và gợi ý các địa điểm khớp sở thích cả nhóm."
              action={
                <Link
                  href={`/groups/${group.id}/plan`}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#095244]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  <span>Lập lịch trình với AI</span>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {plans.map((plan) => (
              <Link
                key={plan.id}
                href={`/plans/${plan.id}`}
                className="group flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-[#FAF9F6]/60 p-5 transition-all hover:-translate-y-0.5 hover:border-[#0D6E5B]/40 hover:bg-white hover:shadow-md"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {plan.status === 'SAVED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Đã lưu &amp; chia sẻ</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Bản nháp · Chỉ mình bạn thấy</span>
                      </span>
                    )}
                    {plan.needsReview && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700 ring-1 ring-red-200">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cần xem lại</span>
                      </span>
                    )}
                    {plan.warning && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700 ring-1 ring-red-200">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cảnh báo giới hạn AI</span>
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-xl font-extrabold tracking-tight text-stone-900 tabular-nums">
                    {formatVnd(plan.cost.totalVnd)}
                  </p>
                  <p className="mt-0.5 text-xs text-stone-600 tabular-nums">
                    {plan.schedule.stops.length} điểm dừng · Chi tiêu cao nhất/người:{' '}
                    <span className="font-semibold text-stone-800">
                      {formatVnd(plan.highestMemberSpendVnd)}
                    </span>
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-stone-200/70 pt-3 text-xs text-stone-500">
                  <span>Tạo {formatDateTimeVi(plan.createdAt)}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] group-hover:text-[#095244]">
                    <span>{plan.status === 'DRAFT' ? 'Xem & chỉnh sửa' : 'Xem chi tiết'}</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
