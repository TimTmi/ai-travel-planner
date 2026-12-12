'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useAuth } from '../../../components/auth-provider';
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
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-slate-600">
          {authLoading ? 'Đang kiểm tra phiên đăng nhập…' : 'Vui lòng đăng nhập để xem nhóm này.'}
        </p>
        {!authLoading && (
          <Link
            href={`/login?next=${encodeURIComponent(`/groups/${groupId}`)}`}
            className="mt-4 inline-flex rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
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
          className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          ← Quay lại danh sách nhóm
        </Link>
      </div>
    );
  }

  if (!group || !user || !accessToken) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Đang tải thông tin nhóm…
      </div>
    );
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
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/groups"
            className="text-sm font-medium text-teal-700 hover:text-teal-800 hover:underline"
          >
            ← Danh sách nhóm
          </Link>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Chi tiết nhóm đi chơi
          </h1>
          <p className="mt-1 text-xs text-slate-500">Tạo lúc {formatDateTimeVi(group.createdAt)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isCreator && (
            <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
              Bạn là chủ nhóm
            </span>
          )}
          <Link
            href={`/groups/${group.id}/plan`}
            className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700"
          >
            + Lập lịch trình với AI
          </Link>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Tổng ngân sách nhóm</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{formatVnd(group.totalVnd)}</p>
          <p className="mt-1 text-xs text-slate-500">Tổng chi tiêu cả nhóm không vượt mức này</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Hạn mức thấp nhất áp dụng</p>
          <p className="mt-1 text-2xl font-extrabold text-teal-700">
            {lowestCap !== null ? formatVnd(lowestCap) : 'Chưa đặt'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {lowestCap !== null
              ? 'Mỗi thành viên không vượt quá mức này khi lập lịch'
              : 'Chưa ai đặt hạn mức riêng — chỉ giới hạn theo tổng nhóm'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Thành viên hiện tại</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{group.members.length}</p>
          <p className="mt-1 text-xs text-slate-500">Mỗi người tự đặt hạn mức của riêng mình</p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Đường dẫn mời thành viên</h2>
            <p className="mt-1 text-sm text-slate-600">
              Gửi đường dẫn này cho bạn bè để họ đăng nhập và tham gia vào nhóm.
            </p>
          </div>
          {isCreator && (
            <button
              type="button"
              disabled={rotating}
              onClick={() => void handleRotateInvite()}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {rotating ? 'Đang tạo mới…' : 'Tạo link mời mới'}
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
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
          >
            {copied ? 'Đã sao chép!' : 'Sao chép link mời'}
          </button>
        </div>

        {isCreator && (
          <p className="mt-2 text-xs text-slate-500">
            Lưu ý: Khi tạo link mời mới, đường dẫn cũ sẽ lập tức không còn dùng được.
          </p>
        )}

        {inviteMessage && (
          <div
            role="status"
            className="mt-3 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-800"
          >
            {inviteMessage}
          </div>
        )}
        {inviteError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {inviteError}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-slate-900">Thành viên &amp; Hạn mức chi tiêu</h2>
        <p className="mt-1 text-sm text-slate-600">
          Để bảo vệ quyền riêng tư, hệ thống không lưu tên hay email thành viên. Bạn chỉ có thể đặt
          hoặc xóa hạn mức chi tiêu của chính mình.
        </p>

        <div className="mt-5 divide-y divide-slate-200 rounded-xl border border-slate-200">
          {labeledMembers.map(({ member, label, isSelf, isCreator: memberIsCreator }) => (
            <div key={member.userId} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{label}</span>
                  {isSelf && (
                    <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800">
                      Tài khoản của bạn
                    </span>
                  )}
                  {memberIsCreator && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      Chủ nhóm
                    </span>
                  )}
                </div>

                <div className="text-right">
                  <p className="text-sm font-semibold text-slate-900">
                    {member.capVnd !== null ? formatVnd(member.capVnd) : 'Chưa đặt hạn mức'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Cập nhật {formatDateTimeVi(member.updatedAt)}
                  </p>
                </div>
              </div>

              {isSelf ? (
                <div className="mt-4 rounded-xl bg-slate-50 p-4">
                  <form
                    onSubmit={(e) => void handleSaveCap(e)}
                    className="flex flex-col gap-3 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor="myCapVnd"
                        className="block text-xs font-medium text-slate-700"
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
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={savingCap}
                        className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingCap ? 'Đang lưu…' : 'Lưu hạn mức'}
                      </button>
                      {member.capVnd !== null && (
                        <button
                          type="button"
                          disabled={savingCap}
                          onClick={() => void applyCap(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Xóa hạn mức
                        </button>
                      )}
                    </div>
                  </form>

                  {capError && (
                    <div
                      role="alert"
                      className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                    >
                      {capError}
                    </div>
                  )}

                  {capSuccess && (
                    <div
                      role="status"
                      className="mt-3 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-800"
                    >
                      {capSuccess}
                    </div>
                  )}

                  {affectedPlans.length > 0 && (
                    <div
                      role="status"
                      className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
                    >
                      Lưu ý: Có {affectedPlans.length} lịch trình đã lưu của nhóm hiện vượt quá hạn
                      mức mới và đã được đánh dấu cần xem lại.
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  Chỉ thành viên này mới có quyền thay đổi hạn mức chi tiêu của họ.
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Lịch trình của nhóm</h2>
            <p className="mt-1 text-sm text-slate-600">
              Lịch trình đã lưu hiển thị cho cả nhóm. Bản nháp chưa lưu chỉ mình người tạo nhìn
              thấy.
            </p>
          </div>
          <Link
            href={`/groups/${group.id}/plan`}
            className="rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100"
          >
            Tạo lịch trình mới →
          </Link>
        </div>

        {plans === null ? (
          <p className="mt-4 text-sm text-slate-500">Đang tải danh sách lịch trình…</p>
        ) : plans.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
            Nhóm chưa có lịch trình nào. Bấm <strong>Lập lịch trình với AI</strong> để bắt đầu.
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {plans.map((plan) => (
              <Link
                key={plan.id}
                href={`/plans/${plan.id}`}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition-all hover:border-teal-300 hover:shadow-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {plan.status === 'SAVED' ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800">
                        Đã lưu &amp; chia sẻ
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800">
                        Bản nháp · Chỉ mình bạn thấy
                      </span>
                    )}
                    {plan.needsReview && (
                      <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700">
                        Cần xem lại
                      </span>
                    )}
                    {plan.warning && (
                      <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700">
                        Cảnh báo giới hạn AI
                      </span>
                    )}
                  </div>

                  <p className="mt-2.5 text-lg font-extrabold text-slate-900">
                    {formatVnd(plan.cost.totalVnd)}
                  </p>
                  <p className="text-xs text-slate-600">
                    {plan.schedule.stops.length} điểm dừng · Chi tiêu cao nhất/người:{' '}
                    {formatVnd(plan.highestMemberSpendVnd)}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                  <span>Tạo {formatDateTimeVi(plan.createdAt)}</span>
                  <span className="font-semibold text-teal-700 group-hover:text-teal-800">
                    {plan.status === 'DRAFT' ? 'Xem & chỉnh sửa →' : 'Xem chi tiết →'}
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
