'use client';

import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Clock,
  LogIn,
  MapPin,
  Megaphone,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { CategoryBadge } from '../../../components/ui/category-visuals';
import { EmptyState } from '../../../components/ui/empty-state';
import { CardListSkeleton } from '../../../components/ui/skeleton';
import { formatDateTimeVi } from '../../../lib/groups-api';
import {
  decideAdminPostApi,
  formatPostsProblem,
  formatPostStatusVi,
  listAdminPostsApi,
  type AdminPostStatusFilter,
  type PostSummary,
} from '../../../lib/posts-api';
import { getMyProfile, type UserProfile } from '../../../lib/profile-api';

export default function AdminPostsPage() {
  const { user, accessToken, loading: authLoading } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileToken, setProfileToken] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<AdminPostStatusFilter>('PENDING');
  const [allPromos, setAllPromos] = useState<PostSummary[]>([]);
  const [loadedListToken, setLoadedListToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !accessToken) return;
    let active = true;
    void getMyProfile(accessToken)
      .then((res) => {
        if (!active) return;
        setProfile(res);
      })
      .catch(() => {
        if (!active) return;
        setProfile(null);
      })
      .finally(() => {
        if (!active) return;
        setProfileToken(accessToken);
      });
    return () => {
      active = false;
    };
  }, [authLoading, accessToken]);

  const checkingRole = Boolean(accessToken) && profileToken !== accessToken;
  const isAdmin = Boolean(accessToken && profileToken === accessToken && profile?.role === 'ADMIN');

  useEffect(() => {
    if (!accessToken || !isAdmin) return;
    let active = true;

    void listAdminPostsApi(accessToken, 'ALL')
      .then((res) => {
        if (!active) return;
        setAllPromos(res.posts);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(formatPostsProblem(err, 'Không thể tải danh sách bài quảng cáo.'));
      })
      .finally(() => {
        if (!active) return;
        setLoadedListToken(accessToken);
      });

    return () => {
      active = false;
    };
  }, [accessToken, isAdmin]);

  const loadingList = isAdmin && loadedListToken !== accessToken;

  const handleDecision = async (postId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (!accessToken) return;
    setDecidingId(postId);
    setFeedback(null);
    setError(null);
    try {
      const updated = await decideAdminPostApi(accessToken, postId, decision);
      setAllPromos((prev) => prev.map((item) => (item.id === postId ? updated : item)));
      setFeedback(
        decision === 'APPROVED'
          ? 'Đã duyệt bài quảng cáo — bài hiện đã hiển thị công khai trên Cộng đồng.'
          : 'Đã từ chối bài quảng cáo — bài sẽ không xuất hiện trên bảng tin công khai.',
      );
    } catch (err: unknown) {
      setError(formatPostsProblem(err, 'Không thể cập nhật trạng thái duyệt bài.'));
    } finally {
      setDecidingId(null);
    }
  };

  if (authLoading || checkingRole) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="animate-shimmer h-32 rounded-3xl" />
        <CardListSkeleton count={3} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="animate-fade-up mx-auto max-w-2xl">
        <EmptyState
          title="Đăng nhập tài khoản Quản trị viên"
          description="Trang kiểm duyệt bài quảng cáo chỉ dành cho tài khoản có vai trò ADMIN."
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

  if (!isAdmin) {
    return (
      <div className="animate-fade-up mx-auto max-w-2xl space-y-4">
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-7 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-700" aria-hidden="true" />
          <h1 className="mt-3 text-xl font-extrabold text-stone-900">
            Không có quyền truy cập trang Quản trị
          </h1>
          <p className="mt-2 text-sm text-stone-700">
            Chỉ tài khoản có vai trò <strong>ADMIN</strong> mới được xem danh sách chờ duyệt và phê
            duyệt bài quảng cáo từ doanh nghiệp (mọi yêu cầu trực tiếp lên API đều bị từ chối với mã{' '}
            <code>403 Forbidden</code>).
          </p>
          <div className="mt-5">
            <Link
              href="/posts"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#095244]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Quay lại Cộng đồng</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const pendingCount = allPromos.filter((p) => p.status === 'PENDING').length;
  const approvedCount = allPromos.filter((p) => p.status === 'APPROVED').length;
  const rejectedCount = allPromos.filter((p) => p.status === 'REJECTED').length;

  const filteredPosts =
    statusFilter === 'ALL' ? allPromos : allPromos.filter((p) => p.status === statusFilter);

  return (
    <div className="animate-fade-up mx-auto max-w-4xl space-y-7">
      <div>
        <Link
          href="/posts"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại Cộng đồng</span>
        </Link>

        {/* Admin Header Card */}
        <section className="relative mt-3 overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
          <div
            className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#D97706] via-amber-500 to-[#0D6E5B]"
            aria-hidden="true"
          />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kiểm duyệt Quản trị viên (Rule P3)</span>
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
            Duyệt bài quảng cáo Doanh nghiệp
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-stone-600">
            Bài quảng cáo từ tài khoản <strong>BUSINESS</strong> chỉ xuất hiện công khai sau khi bạn
            phê duyệt. Dù được duyệt, nội dung quảng cáo vẫn tách biệt hoàn toàn khỏi AI Agent.
          </p>

          <dl className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="flex items-center gap-3.5 rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-[#D97706]">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-xs font-medium text-amber-900/80">Chờ duyệt</dt>
                <dd className="mt-0.5 text-2xl font-extrabold text-stone-900 tabular-nums">
                  {pendingCount}
                </dd>
              </div>
            </div>

            <div className="flex items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
                <BadgeCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-xs font-medium text-stone-500">Đã duyệt</dt>
                <dd className="mt-0.5 text-2xl font-extrabold text-stone-900 tabular-nums">
                  {approvedCount}
                </dd>
              </div>
            </div>

            <div className="flex items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <XCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <dt className="text-xs font-medium text-stone-500">Đã từ chối</dt>
                <dd className="mt-0.5 text-2xl font-extrabold text-stone-900 tabular-nums">
                  {rejectedCount}
                </dd>
              </div>
            </div>
          </dl>
        </section>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-medium text-emerald-900"
        >
          {feedback}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm font-medium text-red-700"
        >
          {error}
        </div>
      )}

      {/* Status Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc trạng thái duyệt"
        className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-stone-200/80 bg-white p-1.5 shadow-2xs"
      >
        {(
          [
            { id: 'PENDING', label: 'Chờ duyệt', count: pendingCount },
            { id: 'APPROVED', label: 'Đã duyệt', count: approvedCount },
            { id: 'REJECTED', label: 'Đã từ chối', count: rejectedCount },
            { id: 'ALL', label: 'Tất cả', count: allPromos.length },
          ] as const
        ).map(({ id, label, count }) => {
          const active = statusFilter === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                active
                  ? 'bg-[#0D6E5B] text-white shadow-xs'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <span>{label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {loadingList ? (
        <CardListSkeleton count={3} />
      ) : filteredPosts.length === 0 ? (
        <EmptyState
          title={
            statusFilter === 'PENDING'
              ? 'Không còn bài quảng cáo nào chờ duyệt'
              : 'Chưa có bài quảng cáo nào ở trạng thái này'
          }
          description="Khi tài khoản Doanh nghiệp gửi bài quảng cáo mới, bài sẽ xuất hiện trong hàng đợi Chờ duyệt này."
          compact
        />
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => (
            <article
              key={post.id}
              className="overflow-hidden rounded-3xl border border-amber-200/90 bg-white shadow-xs"
            >
              <div className="h-1.5 w-full bg-gradient-to-r from-[#D97706] to-amber-400" />
              <div className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 ring-1 ring-amber-300">
                        <Megaphone className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                        <span>{post.authorLabel}</span>
                      </span>
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                        {formatPostStatusVi(post.status)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      Gửi lúc {formatDateTimeVi(post.createdAt)}
                      {post.reviewedAt ? ` · Duyệt lúc ${formatDateTimeVi(post.reviewedAt)}` : ''}
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed whitespace-pre-wrap text-stone-800">
                  {post.text}
                </p>

                {post.place && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-[#FAF9F6] px-3.5 py-2.5 text-xs">
                    <MapPin className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
                    <Link
                      href={`/places/${post.place.placeId}`}
                      className="font-bold text-stone-900 hover:text-[#0D6E5B]"
                    >
                      {post.place.name}
                    </Link>
                    <CategoryBadge category={post.place.category} label={post.place.categoryVi} />
                    <span className="text-stone-500">{post.place.district}</span>
                  </div>
                )}

                {post.status === 'PENDING' && (
                  <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-stone-100 pt-4">
                    <button
                      type="button"
                      disabled={decidingId === post.id}
                      onClick={() => void handleDecision(post.id, 'APPROVED')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#095244] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Duyệt &amp; Công khai</span>
                    </button>

                    <button
                      type="button"
                      disabled={decidingId === post.id}
                      onClick={() => void handleDecision(post.id, 'REJECTED')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Từ chối</span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
