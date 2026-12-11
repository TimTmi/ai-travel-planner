'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';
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
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-slate-600">
          {authLoading
            ? 'Đang kiểm tra phiên đăng nhập…'
            : 'Vui lòng đăng nhập để quản lý nhóm đi chơi.'}
        </p>
        {!authLoading && (
          <Link
            href="/login?next=/groups"
            className="mt-4 inline-flex rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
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
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Nhóm đi chơi của bạn
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Tạo nhóm kèm tổng ngân sách, mời bạn bè qua đường dẫn riêng và đặt hạn mức chi tiêu của
          chính mình.
        </p>
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-bold text-slate-900">Tạo nhóm mới</h2>
          <p className="mt-1 text-sm text-slate-600">
            Đi chơi một mình? Chỉ cần tạo nhóm 1 thành viên với tổng ngân sách của bạn.
          </p>

          <form onSubmit={(e) => void handleCreate(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="totalVnd" className="block text-sm font-medium text-slate-700">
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
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {BUDGET_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setBudgetInput(String(preset));
                      setCreateError(null);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                  >
                    {formatVnd(preset)}
                  </button>
                ))}
              </div>
            </div>

            {createError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {createError}
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creating ? 'Đang tạo nhóm…' : 'Tạo nhóm mới'}
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-bold text-slate-900">Tham gia nhóm bằng link mời</h2>
          <p className="mt-1 text-sm text-slate-600">
            Dán đường dẫn mời bạn bè gửi cho bạn (hoặc mở trực tiếp đường dẫn đó trên trình duyệt).
          </p>

          <form onSubmit={(e) => void handleJoin(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="inviteInput" className="block text-sm font-medium text-slate-700">
                Đường dẫn hoặc mã mời
              </label>
              <input
                id="inviteInput"
                type="text"
                required
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="https://…/join/… hoặc dán mã mời"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
            </div>

            {joinError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {joinError}
              </div>
            )}

            <button
              type="submit"
              disabled={joining}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {joining ? 'Đang tham gia…' : 'Tham gia nhóm'}
            </button>
          </form>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Danh sách nhóm đã tham gia</h2>
          {groups && <span className="text-sm text-slate-500">{groups.length} nhóm</span>}
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {loadError}
          </div>
        )}

        {isLoadingGroups ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Đang tải danh sách nhóm…
          </div>
        ) : groups && groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            Bạn chưa tham gia nhóm nào. Hãy tạo nhóm mới hoặc dán đường dẫn mời ở phía trên.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {(groups ?? []).map((group) => {
              const isCreator = group.createdBy?.toLowerCase() === selfId;
              return (
                <Link
                  key={group.id}
                  href={`/groups/${group.id}`}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-teal-300 hover:shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Tổng ngân sách nhóm</p>
                      <p className="mt-0.5 text-xl font-extrabold text-slate-900">
                        {formatVnd(group.totalVnd)}
                      </p>
                    </div>
                    {isCreator && (
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                        Chủ nhóm
                      </span>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <span>
                      {group.memberCount} thành viên · Tạo {formatDateTimeVi(group.createdAt)}
                    </span>
                    <span className="font-semibold text-teal-700 group-hover:text-teal-800">
                      Chi tiết →
                    </span>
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
