'use client';

import { ArrowRight, Crown, Link2, Plus, UserPlus, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';
import { EmptyState } from '../../components/ui/empty-state';
import { CardListSkeleton } from '../../components/ui/skeleton';
import {
  createGroup,
  extractInviteToken,
  formatDateTimeVi,
  formatProblemMessage,
  formatVnd,
  joinGroup,
  listGroups,
  parseVndInput,
  type GroupSummary,
} from '../../lib/groups-api';

const BUDGET_PRESETS = [1_000_000, 2_000_000, 4_000_000] as const;

export default function GroupsPage() {
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [budgetInput, setBudgetInput] = useState('4000000');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [inviteInput, setInviteInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=/groups');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    void listGroups(accessToken)
      .then((items) => {
        if (!active) return;
        setGroups(items);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(formatProblemMessage(err, 'Không thể tải danh sách nhóm. Vui lòng thử lại.'));
        setGroups([]);
      });

    return () => {
      active = false;
    };
  }, [accessToken]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken) return;
    setCreateError(null);

    const parsed = parseVndInput(budgetInput);
    if (parsed === null) {
      setCreateError('Vui lòng nhập tổng ngân sách là số nguyên VND không âm (ví dụ: 4000000).');
      return;
    }

    setCreating(true);
    try {
      const created = await createGroup(accessToken, parsed);
      router.push(`/groups/${created.id}`);
    } catch (err) {
      setCreateError(formatProblemMessage(err, 'Không thể tạo nhóm mới. Vui lòng thử lại.'));
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken) return;
    setJoinError(null);

    const token = extractInviteToken(inviteInput);
    if (!token) {
      setJoinError('Vui lòng dán đường dẫn mời (/join/…) hoặc mã mời hợp lệ.');
      return;
    }

    setJoining(true);
    try {
      const joined = await joinGroup(accessToken, token);
      router.push(`/groups/${joined.id}`);
    } catch (err) {
      setJoinError(
        formatProblemMessage(err, 'Không thể tham gia nhóm. Kiểm tra lại đường dẫn mời.'),
      );
    } finally {
      setJoining(false);
    }
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Vui lòng đăng nhập để quản lý nhóm đi chơi.'}
        </p>
        {!authLoading && (
          <Link
            href="/login?next=/groups"
            className="mt-4 inline-flex rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
          >
            Đi tới trang đăng nhập
          </Link>
        )}
      </div>
    );
  }

  const isLoadingGroups = groups === null && loadError === null;
  const selfId = user?.id.toLowerCase() ?? '';

  return (
    <div className="animate-fade-up space-y-8">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Đi chơi cùng nhóm bạn</span>
        </span>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          Nhóm đi chơi của bạn
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Tạo nhóm kèm tổng ngân sách, mời bạn bè qua đường dẫn riêng và đặt hạn mức chi tiêu của
          chính mình.
        </p>
      </div>

      {/* Create & Join Action Cards */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-900">Tạo nhóm mới</h2>
              <p className="mt-0.5 text-sm text-stone-600">
                Đi chơi một mình? Chỉ cần tạo nhóm 1 thành viên với tổng ngân sách của bạn.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreate(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="totalVnd" className="block text-xs font-semibold text-stone-700">
                Tổng ngân sách nhóm (VND)
              </label>
              <input
                id="totalVnd"
                type="text"
                inputMode="numeric"
                required
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder="4000000"
                className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-medium text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {BUDGET_PRESETS.map((preset) => {
                  const selected = budgetInput.replace(/\D/g, '') === String(preset);
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setBudgetInput(String(preset));
                        setCreateError(null);
                      }}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold tabular-nums transition-colors ${
                        selected
                          ? 'border-[#0D6E5B] bg-[#0D6E5B] text-white'
                          : 'border-stone-200 bg-[#FAF9F6] text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1] hover:text-[#095244]'
                      }`}
                    >
                      {formatVnd(preset)}
                    </button>
                  );
                })}
              </div>
            </div>

            {createError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {createError}
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#095244] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{creating ? 'Đang tạo nhóm…' : 'Tạo nhóm mới'}</span>
            </button>
          </form>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
          <div>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Link2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-stone-900">Tham gia nhóm bằng link mời</h2>
                <p className="mt-0.5 text-sm text-stone-600">
                  Dán đường dẫn mời bạn bè gửi cho bạn (hoặc mở trực tiếp đường dẫn đó trên trình
                  duyệt).
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleJoin(e)} className="mt-5 space-y-4">
              <div>
                <label htmlFor="inviteInput" className="block text-xs font-semibold text-stone-700">
                  Đường dẫn hoặc mã mời
                </label>
                <input
                  id="inviteInput"
                  type="text"
                  required
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="https://…/join/… hoặc dán mã mời"
                  className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                />
              </div>

              {joinError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  {joinError}
                </div>
              )}

              <button
                type="submit"
                disabled={joining}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/50 hover:text-[#095244] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>{joining ? 'Đang tham gia…' : 'Tham gia nhóm'}</span>
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Joined Groups List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-stone-900">Danh sách nhóm đã tham gia</h2>
          {groups && (
            <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700 tabular-nums">
              {groups.length} nhóm
            </span>
          )}
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700"
          >
            {loadError}
          </div>
        )}

        {isLoadingGroups ? (
          <CardListSkeleton count={4} />
        ) : groups && groups.length === 0 ? (
          <EmptyState
            title="Bạn chưa tham gia nhóm nào"
            description="Tạo nhóm đi chơi đầu tiên kèm tổng ngân sách hoặc dán đường dẫn mời từ bạn bè ở phía trên để bắt đầu lập lịch trình."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {(groups ?? []).map((group) => {
              const isCreator = group.createdBy?.toLowerCase() === selfId;
              return (
                <Link
                  key={group.id}
                  href={`/groups/${group.id}`}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#0D6E5B]/40 hover:shadow-md"
                >
                  <div
                    className={`h-1.5 w-full ${isCreator ? 'bg-[#0D6E5B]' : 'bg-amber-500'}`}
                    aria-hidden="true"
                  />
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-stone-500">Tổng ngân sách nhóm</p>
                        <p className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900 tabular-nums">
                          {formatVnd(group.totalVnd)}
                        </p>
                      </div>
                      {isCreator && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-2.5 py-1 text-xs font-semibold text-[#095244]">
                          <Crown className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                          <span>Chủ nhóm</span>
                        </span>
                      )}
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                        <span>
                          {group.memberCount} thành viên · Tạo {formatDateTimeVi(group.createdAt)}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] group-hover:text-[#095244]">
                        <span>Chi tiết</span>
                        <ArrowRight
                          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
