'use client';

import { ArrowLeft, Hand, Loader2, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../../../components/auth-provider';
import { TripRequestForm, type TripRequest } from '../../../../../components/trip-request-form';
import { DetailPageSkeleton } from '../../../../../components/ui/skeleton';
import { usePlanSession } from '../../../../../components/use-plan-session';
import {
  computeLowestCap,
  formatProblemMessage,
  formatVnd,
  getGroup,
  type GroupDetail,
} from '../../../../../lib/groups-api';
import { searchPlacesApi, type PlaceSummary } from '../../../../../lib/places-api';
import { createManualPlan, formatPlanProblemMessage } from '../../../../../lib/plans-api';

/**
 * Manual mode (part 6, D19): the person plans the trip without the agent. The page opens a manual
 * session, creates an empty draft for the trip, and hands it to the plan editor (/plans/{id}),
 * where stops are searched, ordered, timed and given items, checked by the same validator, and
 * shared with Save (Confirmation 2).
 */
export default function ManualPlanPage() {
  const params = useParams<{ id: string }>();
  const groupId = params.id;
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();
  const sessionId = usePlanSession(accessToken, groupId, 'manual');

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/groups/${groupId}/plan/manual`)}`);
    }
  }, [authLoading, user, router, groupId]);

  useEffect(() => {
    if (!accessToken || !groupId) return;
    let active = true;
    void Promise.all([getGroup(accessToken, groupId), searchPlacesApi({})])
      .then(([detail, catalog]) => {
        if (!active) return;
        setGroup(detail);
        setPlaces(catalog.places);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(
            formatProblemMessage(err, 'Không thể tải thông tin nhóm hoặc danh sách địa điểm.'),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [accessToken, groupId]);

  if (authLoading || !user) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading ? 'Đang kiểm tra phiên đăng nhập…' : 'Vui lòng đăng nhập để lập lịch trình.'}
        </p>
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
          href={`/groups/${groupId}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại nhóm</span>
        </Link>
      </div>
    );
  }

  if (!group || !accessToken) {
    return <DetailPageSkeleton />;
  }

  const lowestCap = computeLowestCap(group.members);

  const handleCreate = async (trip: TripRequest) => {
    setCreateError(null);
    setCreating(true);
    try {
      const plan = await createManualPlan(accessToken, group.id, {
        ...trip,
        sessionId: await sessionId(),
      });
      // The editor offers the trip's first date for the first stop.
      router.push(`/plans/${plan.id}?date=${encodeURIComponent(trip.dates[0] ?? '')}`);
    } catch (err) {
      setCreateError(
        formatPlanProblemMessage(err, 'Không thể tạo bản nháp thủ công. Vui lòng thử lại.').message,
      );
      setCreating(false);
    }
  };

  return (
    <div className="animate-fade-up space-y-7 pb-6">
      <div>
        <Link
          href={`/groups/${group.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] transition-colors hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại chi tiết nhóm</span>
        </Link>

        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          Lập lịch trình thủ công
        </h1>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-600 tabular-nums">
          <span className="rounded-full bg-white px-3 py-1 font-semibold text-stone-800 ring-1 ring-stone-200">
            Tổng ngân sách: <strong className="text-[#0D6E5B]">{formatVnd(group.totalVnd)}</strong>
          </span>
          <span className="rounded-full bg-white px-3 py-1 font-semibold text-stone-800 ring-1 ring-stone-200">
            {group.members.length} thành viên
          </span>
          <span className="rounded-full bg-white px-3 py-1 font-semibold text-stone-800 ring-1 ring-stone-200">
            Hạn mức thấp nhất:{' '}
            <strong className="text-amber-700">
              {lowestCap !== null ? formatVnd(lowestCap) : 'Chưa đặt'}
            </strong>
          </span>
        </div>
      </div>

      <TripRequestForm
        places={places}
        error={createError}
        onSubmit={(trip) => void handleCreate(trip)}
      >
        <div className="flex items-start gap-3 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/55 px-4 py-3.5 text-xs leading-relaxed text-stone-700">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
          <div>
            <strong className="text-stone-900">Tự lập, cùng bộ kiểm duyệt:</strong> bạn tự tìm địa
            điểm, sắp xếp thứ tự, đặt giờ và chọn vé/món cho từng thành viên. Bấm{' '}
            <strong>Kiểm tra</strong> để xem vi phạm; lịch trình chỉ chia sẻ cho cả nhóm khi bạn bấm{' '}
            <strong>Lưu</strong> và không còn vi phạm nào.
          </div>
        </div>

        <button
          type="submit"
          disabled={creating}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
        >
          {creating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Hand className="h-4 w-4 text-amber-300" aria-hidden="true" />
          )}
          <span>{creating ? 'Đang tạo bản nháp…' : 'Bắt đầu lập lịch thủ công'}</span>
        </button>
      </TripRequestForm>
    </div>
  );
}
