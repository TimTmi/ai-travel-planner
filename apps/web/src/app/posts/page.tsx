'use client';

import {
  ArrowRight,
  BadgeCheck,
  Clock,
  Heart,
  LogIn,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquareHeart,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';
import { CategoryBadge } from '../../components/ui/category-visuals';
import { EmptyState } from '../../components/ui/empty-state';
import { CardListSkeleton } from '../../components/ui/skeleton';
import { formatDateTimeVi } from '../../lib/groups-api';
import { filterPlacesByText, searchPlacesApi, type PlaceSummary } from '../../lib/places-api';
import {
  addPostCommentApi,
  createPostApi,
  formatAuthorRoleVi,
  formatPostsProblem,
  formatPostStatusVi,
  likePostApi,
  listMyPostsApi,
  listPostCommentsApi,
  listPublicPostsApi,
  unlikePostApi,
  type PostComment,
  type PostKind,
  type PostStatus,
  type PostSummary,
} from '../../lib/posts-api';
import { getMyProfile, type UserProfile } from '../../lib/profile-api';

type FeedTab = 'ALL' | 'MOMENT' | 'PROMO' | 'MINE';

function StatusPill({ status }: { status: PostStatus }) {
  const styles: Record<PostStatus, string> = {
    PUBLISHED: 'bg-[#E6F4F1] text-[#095244] ring-[#0D6E5B]/20',
    APPROVED: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
    PENDING: 'bg-amber-50 text-amber-900 ring-amber-300',
    REJECTED: 'bg-red-50 text-red-700 ring-red-200',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${styles[status]}`}
    >
      {status === 'PENDING' && <Clock className="h-3 w-3" aria-hidden="true" />}
      {status === 'APPROVED' && <BadgeCheck className="h-3 w-3" aria-hidden="true" />}
      <span>{formatPostStatusVi(status)}</span>
    </span>
  );
}

export default function PostsPage() {
  const { user, accessToken } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);

  const [tab, setTab] = useState<FeedTab>('ALL');
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Composer state
  const [kind, setKind] = useState<PostKind>('MOMENT');
  const [text, setText] = useState('');
  const [placeQuery, setPlaceQuery] = useState('');
  const [selectedPlace, setSelectedPlace] = useState<PlaceSummary | null>(null);
  const [placeDropdownOpen, setPlaceDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [composerFeedback, setComposerFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Likes & comments per post
  const [likingId, setLikingId] = useState<string | null>(null);
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [commentsLoading, setCommentsLoading] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentSubmitting, setCommentSubmitting] = useState<Record<string, boolean>>({});
  const [commentError, setCommentError] = useState<Record<string, string | null>>({});

  // Load places catalog once for optional tagging
  useEffect(() => {
    let active = true;
    void searchPlacesApi()
      .then((res) => {
        if (!active) return;
        setPlaces(res.places);
      })
      .catch(() => {
        // Optional helper; posting still works without place tagging.
      });
    return () => {
      active = false;
    };
  }, []);

  // Load user role/profile when signed in
  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void getMyProfile(accessToken)
      .then((res) => {
        if (!active) return;
        setProfile(res);
      })
      .catch(() => {
        if (!active) return;
        setProfile(null);
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  const effectiveProfile = accessToken ? profile : null;
  const isBusiness = effectiveProfile?.role === 'BUSINESS';
  const isAdmin = effectiveProfile?.role === 'ADMIN';
  const effectiveKind: PostKind = isBusiness ? kind : 'MOMENT';

  const loadFeed = useCallback(async () => {
    setLoadingFeed(true);
    setFeedError(null);
    try {
      if (tab === 'MINE') {
        if (!accessToken) {
          setPosts([]);
          return;
        }
        const res = await listMyPostsApi(accessToken);
        setPosts(res.posts);
      } else {
        const res = await listPublicPostsApi({
          kind: tab === 'ALL' ? undefined : tab,
          accessToken,
        });
        setPosts(res.posts);
      }
    } catch (err: unknown) {
      setFeedError(formatPostsProblem(err, 'Không thể tải danh sách bài đăng.'));
    } finally {
      setLoadingFeed(false);
    }
  }, [tab, accessToken]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const matchingPlaces = useMemo(() => {
    if (!placeQuery.trim()) return places.slice(0, 8);
    return filterPlacesByText(places, placeQuery).slice(0, 8);
  }, [places, placeQuery]);

  const handleCreatePost = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken) return;

    const trimmed = text.trim();
    if (!trimmed) {
      setComposerFeedback({ tone: 'err', text: 'Vui lòng nhập nội dung bài đăng.' });
      return;
    }

    setSubmitting(true);
    setComposerFeedback(null);
    try {
      const created = await createPostApi(accessToken, {
        kind: effectiveKind,
        text: trimmed,
        placeId: selectedPlace?.id ?? null,
      });
      setText('');
      setSelectedPlace(null);
      setPlaceQuery('');
      setPlaceDropdownOpen(false);

      if (created.kind === 'PROMO') {
        setComposerFeedback({
          tone: 'ok',
          text: 'Đã gửi bài quảng cáo ở trạng thái Chờ Admin duyệt. Bạn có thể theo dõi trong mục "Bài của tôi".',
        });
        if (tab === 'MINE') {
          setPosts((prev) => [created, ...prev]);
        }
      } else {
        setComposerFeedback({
          tone: 'ok',
          text: 'Đã đăng khoảnh khắc lên bảng tin cộng đồng!',
        });
        if (tab === 'ALL' || tab === 'MOMENT' || tab === 'MINE') {
          setPosts((prev) => [created, ...prev]);
        }
      }
    } catch (err: unknown) {
      setComposerFeedback({
        tone: 'err',
        text: formatPostsProblem(err, 'Không thể đăng bài lúc này.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLike = async (post: PostSummary) => {
    if (!accessToken) return;
    setLikingId(post.id);
    try {
      const result = post.likedByMe
        ? await unlikePostApi(accessToken, post.id)
        : await likePostApi(accessToken, post.id);
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? { ...item, likedByMe: result.likedByMe, likeCount: result.likeCount }
            : item,
        ),
      );
    } catch (err: unknown) {
      setFeedError(formatPostsProblem(err, 'Không thể cập nhật lượt thích.'));
    } finally {
      setLikingId(null);
    }
  };

  const commentScope = accessToken ?? 'anon';
  const commentKey = (postId: string) => `${commentScope}:${postId}`;

  const handleToggleComments = async (postId: string) => {
    const key = commentKey(postId);
    const nextOpen = !openComments[key];
    setOpenComments((prev) => ({ ...prev, [key]: nextOpen }));
    if (!nextOpen || commentsByPost[key]) return;

    setCommentsLoading((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await listPostCommentsApi(postId, accessToken);
      setCommentsByPost((prev) => ({ ...prev, [key]: res.comments }));
    } catch (err: unknown) {
      setCommentError((prev) => ({
        ...prev,
        [key]: formatPostsProblem(err, 'Không thể tải bình luận.'),
      }));
    } finally {
      setCommentsLoading((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleAddComment = async (event: FormEvent, postId: string) => {
    event.preventDefault();
    if (!accessToken) return;
    const key = commentKey(postId);
    const draft = (commentDrafts[postId] ?? '').trim();
    if (!draft) return;

    setCommentSubmitting((prev) => ({ ...prev, [postId]: true }));
    setCommentError((prev) => ({ ...prev, [key]: null }));
    try {
      const created = await addPostCommentApi(accessToken, postId, draft);
      setCommentsByPost((prev) => ({
        ...prev,
        [key]: [...(prev[key] ?? []), created],
      }));
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setPosts((prev) =>
        prev.map((item) =>
          item.id === postId ? { ...item, commentCount: item.commentCount + 1 } : item,
        ),
      );
    } catch (err: unknown) {
      setCommentError((prev) => ({
        ...prev,
        [key]: formatPostsProblem(err, 'Không thể gửi bình luận.'),
      }));
    } finally {
      setCommentSubmitting((prev) => ({ ...prev, [postId]: false }));
    }
  };

  return (
    <div className="animate-fade-up mx-auto max-w-4xl space-y-7">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div
          className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#0D6E5B] via-emerald-500 to-[#D97706]"
          aria-hidden="true"
        />
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244]">
                <MessageSquareHeart className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cộng đồng du lịch TP.HCM</span>
              </span>
              {isBusiness && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-300">
                  <Megaphone className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                  <span>Tài khoản Doanh nghiệp</span>
                </span>
              )}
              {isAdmin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950 ring-1 ring-amber-300">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-800" aria-hidden="true" />
                  <span>Quản trị viên</span>
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
              Khoảnh khắc &amp; Ưu đãi địa phương
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-stone-600">
              Chia sẻ trải nghiệm đi chơi cuối tuần của bạn hoặc xem các ưu đãi đã được Quản trị
              viên kiểm duyệt. Bài quảng cáo luôn tách biệt và không bao giờ ảnh hưởng lịch trình
              AI.
            </p>
          </div>

          {isAdmin && (
            <Link
              href="/admin/posts"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-amber-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Mở trang Duyệt bài</span>
            </Link>
          )}
        </div>
      </section>

      {/* Post Composer */}
      {user ? (
        <section className="rounded-3xl border border-stone-200/80 bg-white p-5 shadow-xs sm:p-6">
          <form onSubmit={(e) => void handleCreatePost(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
                <h2 className="text-base font-bold text-stone-900">Tạo bài đăng mới</h2>
              </div>

              {isBusiness && (
                <div
                  role="radiogroup"
                  aria-label="Loại bài đăng"
                  className="inline-flex rounded-xl border border-stone-200 bg-[#FAF9F6] p-1"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveKind === 'MOMENT'}
                    onClick={() => setKind('MOMENT')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                      effectiveKind === 'MOMENT'
                        ? 'bg-[#0D6E5B] text-white shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    Khoảnh khắc
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveKind === 'PROMO'}
                    onClick={() => setKind('PROMO')}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                      effectiveKind === 'PROMO'
                        ? 'bg-[#D97706] text-white shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quảng cáo (PROMO)</span>
                  </button>
                </div>
              )}
            </div>

            {effectiveKind === 'PROMO' && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-950">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span>
                  Bài quảng cáo sẽ ở trạng thái <strong>Chờ Admin duyệt</strong> và chỉ hiển thị
                  công khai sau khi được phê duyệt. Theo quy tắc cố định của hệ thống, nội dung
                  quảng cáo không bao giờ được đưa vào AI lập lịch trình.
                </span>
              </div>
            )}

            <div>
              <label htmlFor="post-text" className="sr-only">
                Nội dung bài đăng
              </label>
              <textarea
                id="post-text"
                rows={3}
                maxLength={2000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  effectiveKind === 'PROMO'
                    ? 'Nhập thông tin ưu đãi, khung giờ áp dụng và điểm nổi bật của địa điểm…'
                    : 'Chia sẻ một góc Sài Gòn đẹp, quán ăn ngon hoặc mẹo nhỏ cho chuyến đi cuối tuần…'
                }
                className="w-full rounded-2xl border border-stone-200 bg-[#FAF9F6]/60 px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:bg-white focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
            </div>

            {/* Optional place tagger */}
            <div className="space-y-2">
              {selectedPlace ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1]/50 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <MapPin className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
                    <span className="font-bold text-stone-900">{selectedPlace.name}</span>
                    <CategoryBadge
                      category={selectedPlace.category}
                      label={selectedPlace.categoryVi}
                    />
                    <span className="text-stone-500">{selectedPlace.district}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPlace(null)}
                    aria-label="Bỏ chọn địa điểm"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-stone-500 hover:bg-white hover:text-stone-900"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={placeQuery}
                      onFocus={() => setPlaceDropdownOpen(true)}
                      onChange={(e) => {
                        setPlaceQuery(e.target.value);
                        setPlaceDropdownOpen(true);
                      }}
                      placeholder="Gắn thẻ một địa điểm TP.HCM (tùy chọn — tìm theo tên hoặc quận)…"
                      className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pr-4 pl-10 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                    />
                  </div>

                  {placeDropdownOpen && matchingPlaces.length > 0 && (
                    <div className="absolute right-0 left-0 z-20 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-1.5 shadow-lg">
                      <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold text-stone-400">
                        <span>Chọn từ danh mục 150 địa điểm kiểm chứng</span>
                        <button
                          type="button"
                          onClick={() => setPlaceDropdownOpen(false)}
                          className="text-stone-500 hover:text-stone-800"
                        >
                          Đóng
                        </button>
                      </div>
                      {matchingPlaces.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSelectedPlace(p);
                            setPlaceDropdownOpen(false);
                            setPlaceQuery('');
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors hover:bg-[#FAF9F6]"
                        >
                          <span className="truncate font-semibold text-stone-900">{p.name}</span>
                          <span className="shrink-0 text-[11px] text-stone-500">{p.district}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-stone-500 tabular-nums">
                {text.length} / 2000 ký tự
              </span>
              <button
                type="submit"
                disabled={submitting || !text.trim()}
                className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all disabled:opacity-50 ${
                  effectiveKind === 'PROMO'
                    ? 'bg-[#D97706] hover:bg-amber-700'
                    : 'bg-[#0D6E5B] hover:bg-[#095244]'
                }`}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>
                  {submitting
                    ? 'Đang gửi…'
                    : effectiveKind === 'PROMO'
                      ? 'Gửi quảng cáo chờ duyệt'
                      : 'Đăng khoảnh khắc'}
                </span>
              </button>
            </div>

            {composerFeedback && (
              <div
                role={composerFeedback.tone === 'err' ? 'alert' : 'status'}
                className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
                  composerFeedback.tone === 'err'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                {composerFeedback.text}
              </div>
            )}
          </form>
        </section>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/80 bg-white px-5 py-4 shadow-2xs">
          <div className="flex items-center gap-2.5 text-sm text-stone-700">
            <LogIn className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
            <span>Đăng nhập để chia sẻ khoảnh khắc, thích và bình luận bài viết.</span>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095244]"
          >
            <span>Đăng nhập</span>
          </Link>
        </div>
      )}

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc bài đăng"
        className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-stone-200/80 bg-white p-1.5 shadow-2xs"
      >
        {(
          [
            { id: 'ALL', label: 'Tất cả' },
            { id: 'MOMENT', label: 'Khoảnh khắc' },
            { id: 'PROMO', label: 'Quảng cáo đã duyệt' },
            ...(user ? [{ id: 'MINE' as const, label: 'Bài của tôi' }] : []),
          ] as { id: FeedTab; label: string }[]
        ).map(({ id, label }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                active
                  ? 'bg-[#0D6E5B] text-white shadow-xs'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {feedError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700"
        >
          {feedError}
        </div>
      )}

      {/* Feed List */}
      {loadingFeed ? (
        <CardListSkeleton count={3} />
      ) : posts.length === 0 ? (
        <EmptyState
          title={
            tab === 'MINE'
              ? 'Bạn chưa có bài đăng nào'
              : tab === 'PROMO'
                ? 'Chưa có bài quảng cáo nào được duyệt'
                : 'Chưa có bài đăng nào trong mục này'
          }
          description={
            tab === 'MINE'
              ? 'Hãy chia sẻ khoảnh khắc đầu tiên của bạn ở khung đăng bài phía trên.'
              : 'Các bài khoảnh khắc và bài quảng cáo đã được Quản trị viên phê duyệt sẽ xuất hiện tại đây.'
          }
          compact
        />
      ) : (
        <div className="space-y-4">
          {posts.map((post) => {
            const isPromo = post.kind === 'PROMO';
            const isPublic = post.status === 'PUBLISHED' || post.status === 'APPROVED';
            const roleLabel = formatAuthorRoleVi(post.authorRole);
            const cKey = commentKey(post.id);
            const commentsExpanded = Boolean(openComments[cKey]);
            const postComments = commentsByPost[cKey] ?? [];

            return (
              <article
                key={post.id}
                className={`overflow-hidden rounded-3xl border bg-white shadow-xs transition-shadow hover:shadow-md ${
                  isPromo ? 'border-amber-200/90' : 'border-stone-200/80'
                }`}
              >
                <div
                  className={`h-1.5 w-full ${isPromo ? 'bg-gradient-to-r from-[#D97706] to-amber-400' : 'bg-[#0D6E5B]'}`}
                  aria-hidden="true"
                />

                <div className="p-5 sm:p-6">
                  {/* Card header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                          isPromo
                            ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                            : post.isMine
                              ? 'bg-[#0D6E5B] text-white'
                              : 'bg-[#E6F4F1] text-[#095244]'
                        }`}
                      >
                        {post.authorLabel.slice(0, 1).toUpperCase() || (
                          <UserIcon className="h-4 w-4" />
                        )}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-stone-900">
                            {post.authorLabel}
                          </span>
                          {post.isMine && post.authorLabel !== 'Bạn' && (
                            <span className="rounded-full bg-[#0D6E5B] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                              Bạn
                            </span>
                          )}
                          {roleLabel && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                              {roleLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500">{formatDateTimeVi(post.createdAt)}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isPromo ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-300">
                          <Megaphone className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                          <span>Quảng cáo</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244]">
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Khoảnh khắc</span>
                        </span>
                      )}
                      {(tab === 'MINE' || !isPublic) && <StatusPill status={post.status} />}
                    </div>
                  </div>

                  {/* Body text */}
                  <p className="mt-4 text-sm leading-relaxed whitespace-pre-wrap text-stone-800">
                    {post.text}
                  </p>

                  {/* Attached HCMC place */}
                  {post.place && (
                    <Link
                      href={`/places/${post.place.placeId}`}
                      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] px-4 py-3 transition-colors hover:border-[#0D6E5B]/35 hover:bg-[#E6F4F1]/35"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <MapPin className="h-4 w-4 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
                        <span className="text-sm font-bold text-stone-900">{post.place.name}</span>
                        <CategoryBadge
                          category={post.place.category}
                          label={post.place.categoryVi}
                        />
                        <span className="text-xs text-stone-500">{post.place.district}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6E5B]">
                        <span>Xem địa điểm</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </Link>
                  )}

                  {isPromo && isPublic && (
                    <p className="mt-3 text-[11px] text-amber-800/80">
                      Nội dung tài trợ đã được Quản trị viên phê duyệt · Không ảnh hưởng lịch trình
                      do AI tạo.
                    </p>
                  )}

                  {/* Actions bar */}
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-stone-100 pt-3.5">
                    {isPublic ? (
                      <>
                        {user ? (
                          <button
                            type="button"
                            disabled={likingId === post.id}
                            onClick={() => void handleToggleLike(post)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all disabled:opacity-60 ${
                              post.likedByMe
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                : 'bg-[#FAF9F6] text-stone-700 ring-1 ring-stone-200/80 hover:bg-rose-50/60 hover:text-rose-700'
                            }`}
                          >
                            <Heart
                              className={`h-4 w-4 ${post.likedByMe ? 'fill-rose-600 text-rose-600' : ''}`}
                              aria-hidden="true"
                            />
                            <span className="tabular-nums">{post.likeCount} Thích</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#FAF9F6] px-3.5 py-2 text-xs font-semibold text-stone-600 ring-1 ring-stone-200/80 tabular-nums">
                            <Heart className="h-4 w-4" aria-hidden="true" />
                            <span>{post.likeCount} Thích</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleToggleComments(post.id)}
                          aria-expanded={commentsExpanded}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                            commentsExpanded
                              ? 'bg-[#E6F4F1] text-[#095244] ring-1 ring-[#0D6E5B]/25'
                              : 'bg-[#FAF9F6] text-stone-700 ring-1 ring-stone-200/80 hover:bg-stone-100'
                          }`}
                        >
                          <MessageCircle className="h-4 w-4" aria-hidden="true" />
                          <span className="tabular-nums">{post.commentCount} Bình luận</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-stone-500">
                        Bài chưa được công khai — chỉ bạn và Quản trị viên có thể xem.
                      </span>
                    )}
                  </div>

                  {/* Comments Drawer */}
                  {commentsExpanded && isPublic && (
                    <div className="mt-4 space-y-3 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4">
                      {commentsLoading[cKey] ? (
                        <div className="animate-shimmer h-12 rounded-xl" />
                      ) : postComments.length === 0 ? (
                        <p className="text-xs text-stone-500">
                          Chưa có bình luận nào. Hãy để lại bình luận đầu tiên!
                        </p>
                      ) : (
                        <ul className="space-y-2.5">
                          {postComments.map((comment) => (
                            <li
                              key={comment.id}
                              className="rounded-xl border border-stone-200/70 bg-white px-3.5 py-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-stone-900">
                                  {comment.authorLabel}
                                </span>
                                <span className="text-[11px] text-stone-400">
                                  {formatDateTimeVi(comment.createdAt)}
                                </span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-stone-700">
                                {comment.text}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}

                      {user ? (
                        <form
                          onSubmit={(e) => void handleAddComment(e, post.id)}
                          className="flex items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            maxLength={1000}
                            value={commentDrafts[post.id] ?? ''}
                            onChange={(e) =>
                              setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            placeholder="Viết bình luận của bạn…"
                            className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={
                              Boolean(commentSubmitting[post.id]) ||
                              !(commentDrafts[post.id] ?? '').trim()
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#0D6E5B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095244] disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Gửi</span>
                          </button>
                        </form>
                      ) : (
                        <p className="text-xs text-stone-500">
                          <Link href="/login" className="font-semibold text-[#0D6E5B] underline">
                            Đăng nhập
                          </Link>{' '}
                          để tham gia bình luận.
                        </p>
                      )}

                      {commentError[cKey] && (
                        <p role="alert" className="text-xs font-medium text-red-600">
                          {commentError[cKey]}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
