'use client';

import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flag,
  Home,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  ScrollText,
  SlidersHorizontal,
  Trash2,
  Trees,
  Utensils,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { ReportStopButton } from '../../../components/report-stop-button';
import { BudgetBar } from '../../../components/ui/budget-bar';
import { CategoryBadge, getMenuKindVisual } from '../../../components/ui/category-visuals';
import { EmptyState } from '../../../components/ui/empty-state';
import { DetailPageSkeleton } from '../../../components/ui/skeleton';
import {
  computeLowestCap,
  formatDateTimeVi,
  formatVnd,
  getGroup,
  type GroupDetail,
} from '../../../lib/groups-api';
import {
  formatMenuKindVi,
  getPlaceDetailApi,
  searchPlacesApi,
  type PlaceDetail,
  type PlaceSummary,
} from '../../../lib/places-api';
import {
  editPlan,
  formatLimitLabelVi,
  formatPlanProblemMessage,
  formatViolationRuleVi,
  getPlanDetail,
  labelFromMemberMap,
  pickDefaultMenuItemId,
  savePlanApi,
  type PlanConflict,
  type PlanDetail,
  type PlanViolation,
  type ScheduleStop,
} from '../../../lib/plans-api';

function countItem(list: readonly string[], itemId: string): number {
  let count = 0;
  for (const id of list) {
    if (id === itemId) count += 1;
  }
  return count;
}

function addOneItem(list: readonly string[], itemId: string): string[] {
  return [...list, itemId];
}

function removeOneItem(list: readonly string[], itemId: string): string[] {
  const idx = list.indexOf(itemId);
  if (idx === -1) return [...list];
  return [...list.slice(0, idx), ...list.slice(idx + 1)];
}

function groupChosenItems(chosenIds: readonly string[]): { itemId: string; quantity: number }[] {
  const counts = new Map<string, number>();
  for (const id of chosenIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([itemId, quantity]) => ({ itemId, quantity }));
}

export default function PlanDetailPage() {
  const params = useParams<{ planId: string }>();
  const planId = params.planId;
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [stops, setStops] = useState<ScheduleStop[]>([]);
  const [dirty, setDirty] = useState(false);

  const [catalogPlaces, setCatalogPlaces] = useState<PlaceSummary[]>([]);
  const [placeDetails, setPlaceDetails] = useState<Record<string, PlaceDetail>>({});
  const [expandedMenus, setExpandedMenus] = useState<Record<number, boolean>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  const [addPlaceId, setAddPlaceId] = useState('');
  const [placeQuery, setPlaceQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [updating, setUpdating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveViolations, setSaveViolations] = useState<PlanViolation[]>([]);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  // D17: another member's edit was stored first (412); shown until reloaded.
  const [conflict, setConflict] = useState<PlanConflict | null>(null);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/plans/${planId}`)}`);
    }
  }, [authLoading, user, router, planId]);

  useEffect(() => {
    if (!accessToken || !planId) return;
    let active = true;

    void Promise.all([getPlanDetail(accessToken, planId), searchPlacesApi({})])
      .then(async ([detail, catalog]) => {
        if (!active) return;
        setPlan(detail);
        setStops(detail.schedule.stops);
        setDirty(false);
        setCatalogPlaces(catalog.places);
        if (catalog.places.length > 0) {
          setAddPlaceId(catalog.places[0]!.id);
        }
        setLoadError(null);

        const groupInfo = await getGroup(accessToken, detail.groupId).catch(() => null);
        if (active) {
          setGroup(groupInfo);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setPlan(null);
        setGroup(null);
        const parsed = formatPlanProblemMessage(
          err,
          'Không tìm thấy lịch trình hoặc bạn không có quyền xem bản nháp này.',
        );
        setLoadError(parsed.message);
      });

    return () => {
      active = false;
    };
  }, [accessToken, planId]);

  // Lazy-load menu details for every place present in the current schedule.
  const stopPlaceKey = Array.from(new Set(stops.map((s) => s.placeId)))
    .sort()
    .join(',');

  useEffect(() => {
    if (!stopPlaceKey) return;
    const ids = stopPlaceKey.split(',').filter((id) => !placeDetails[id]);
    if (ids.length === 0) return;

    let active = true;
    void Promise.all(
      ids.map((id) =>
        getPlaceDetailApi(id)
          .then((detail) => [id, detail] as const)
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!active) return;
      const loaded = entries.filter((e): e is readonly [string, PlaceDetail] => e !== null);
      if (loaded.length === 0) return;
      setPlaceDetails((prev) => {
        const next = { ...prev };
        for (const [id, detail] of loaded) {
          next[id] = detail;
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [stopPlaceKey, placeDetails]);

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-stone-600">
          {authLoading ? 'Đang kiểm tra phiên đăng nhập…' : 'Vui lòng đăng nhập để xem lịch trình.'}
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="animate-fade-up mx-auto max-w-xl rounded-3xl border border-stone-200/80 bg-white p-8 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-extrabold text-stone-900">
          Không thể truy cập lịch trình
        </h1>
        <div
          role="alert"
          className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm font-medium text-red-800"
        >
          {loadError}
        </div>
        <p className="mt-3 text-xs text-stone-500">
          Bản nháp (DRAFT) chỉ hiển thị riêng cho người tạo cho tới khi được kiểm duyệt và Lưu chia
          sẻ cho cả nhóm.
        </p>
        <Link
          href="/groups"
          className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại danh sách nhóm</span>
        </Link>
      </div>
    );
  }

  if (!plan || !user || !accessToken) {
    return <DetailPageSkeleton />;
  }

  const selfId = user.id.toLowerCase();
  const isCreator = plan.createdBy?.toLowerCase() === selfId;
  // A draft is its creator's alone; a saved plan is the group's, so every member may edit it, and
  // each edit is that member's own Save (plan-runs.md §6, D17).
  const isSaved = plan.status === 'SAVED';
  const canEdit = isSaved || (isCreator && plan.status === 'DRAFT');
  const canSave = isCreator && (plan.status === 'DRAFT' || plan.needsReview);
  const memberLabels = labelFromMemberMap(plan.memberMap, selfId);
  const placeById = new Map(catalogPlaces.map((p) => [p.id, p]));
  const lowestCap = group ? computeLowestCap(group.members) : null;

  const visibleViolations = saveViolations.length > 0 ? saveViolations : plan.violations;

  const toggleMenuEditor = (stopIndex: number) => {
    setExpandedMenus((prev) => ({ ...prev, [stopIndex]: !prev[stopIndex] }));
  };

  const updateStopField = (index: number, field: 'date' | 'start' | 'end', value: string) => {
    setStops((prev) => prev.map((s, i) => (i === index ? { ...s, [field]: value } : s)));
    setDirty(true);
    setActionSuccess(null);
  };

  const adjustMemberItem = (
    stopIndex: number,
    memberLabel: string,
    itemId: string,
    delta: 1 | -1,
  ) => {
    setStops((prev) =>
      prev.map((stop, i) => {
        if (i !== stopIndex) return stop;
        const current = stop.items[memberLabel] ?? [];
        const updated = delta === 1 ? addOneItem(current, itemId) : removeOneItem(current, itemId);
        return {
          ...stop,
          items: { ...stop.items, [memberLabel]: updated },
        };
      }),
    );
    setDirty(true);
    setActionSuccess(null);
  };

  const handleRemoveStop = (index: number) => {
    setStops((prev) => prev.filter((_, i) => i !== index));
    setDirty(true);
    setActionSuccess(null);
  };

  // Search the catalog by name, district or category; the chosen place is the first match when
  // the one picked before no longer matches.
  const query = placeQuery.trim().toLocaleLowerCase('vi');
  const matchingPlaces = query
    ? catalogPlaces.filter((p) =>
        [p.name, p.nameEn, p.district, p.categoryVi, p.id].some((field) =>
          field?.toLocaleLowerCase('vi').includes(query),
        ),
      )
    : catalogPlaces;
  const chosenAddId = matchingPlaces.some((p) => p.id === addPlaceId)
    ? addPlaceId
    : (matchingPlaces[0]?.id ?? '');

  /** Moves a stop to another place in the order (drag and drop, or the up/down buttons). */
  const moveStop = (from: number, to: number) => {
    if (from === to || to < 0 || to >= stops.length) return;
    setStops((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
    setExpandedMenus({});
    setDirty(true);
    setActionSuccess(null);
  };

  const handleAddStop = async () => {
    const addPlaceId = chosenAddId;
    if (!addPlaceId) return;
    let detail = placeDetails[addPlaceId];
    if (!detail) {
      try {
        detail = await getPlaceDetailApi(addPlaceId);
        setPlaceDetails((prev) => ({ ...prev, [addPlaceId]: detail! }));
      } catch {
        detail = undefined;
      }
    }

    const defaultItemId = detail ? pickDefaultMenuItemId(detail.menu) : null;
    const defaultItems: Record<string, string[]> = {};
    for (const member of plan.memberMap) {
      defaultItems[member.label] = defaultItemId ? [defaultItemId] : [];
    }

    // A manual draft opens with ?date=<the trip's first date> (groups/[id]/plan/manual).
    const lastStop = stops[stops.length - 1];
    const tripDate = new URLSearchParams(window.location.search).get('date');
    const defaultDate =
      lastStop?.date ??
      (tripDate && /^\d{4}-\d{2}-\d{2}$/.test(tripDate)
        ? tripDate
        : new Date().toISOString().slice(0, 10));
    const nextIdx = stops.length;

    setStops((prev) => [
      ...prev,
      {
        placeId: addPlaceId,
        date: defaultDate,
        start: '15:00',
        end: '16:30',
        items: defaultItems,
      },
    ]);
    setExpandedMenus((prev) => ({ ...prev, [nextIdx]: true }));
    setDirty(true);
    setActionSuccess(null);
  };

  const handlePreviewPut = async (): Promise<boolean> => {
    setUpdating(true);
    setActionError(null);
    setSaveViolations([]);
    setActionSuccess(null);

    try {
      const updated = await editPlan(accessToken, plan.id, { stops }, plan.version);
      setPlan(updated);
      setStops(updated.schedule.stops);
      setDirty(false);
      setActionSuccess(
        updated.violations.length === 0
          ? 'Đã cập nhật bản nháp — hiện không có vi phạm, bạn có thể bấm Lưu & Chia sẻ cho nhóm.'
          : `Đã cập nhật bản nháp — phát hiện ${updated.violations.length} vi phạm cần chỉnh trước khi lưu.`,
      );
      return true;
    } catch (err) {
      const parsed = formatPlanProblemMessage(
        err,
        'Không thể cập nhật bản nháp. Kiểm tra lại định dạng ngày và giờ (HH:MM).',
      );
      showError(parsed);
      return false;
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveAndShare = async () => {
    setSaving(true);
    setActionError(null);
    setSaveViolations([]);
    setActionSuccess(null);

    try {
      // Auto-sync unsaved manual edits first so backend Save validates the exact visible schedule.
      if (plan.status === 'DRAFT' && dirty) {
        const synced = await editPlan(accessToken, plan.id, { stops }, plan.version);
        setPlan(synced);
        setStops(synced.schedule.stops);
        setDirty(false);
      }

      const saved = await savePlanApi(accessToken, plan.id);
      setPlan(saved);
      setStops(saved.schedule.stops);
      setDirty(false);
      setSaveViolations([]);
      setActionSuccess(
        'Đã lưu và chia sẻ lịch trình thành công! Toàn bộ thành viên trong nhóm đã có thể xem lịch trình này.',
      );
    } catch (err) {
      const parsed = formatPlanProblemMessage(
        err,
        'Không thể lưu lịch trình. Vui lòng kiểm tra lại các quy tắc.',
      );
      showError(parsed);
    } finally {
      setSaving(false);
    }
  };

  /** A 412 shows the conflict banner instead of a plain error; a 422 lists the violations. */
  function showError(parsed: ReturnType<typeof formatPlanProblemMessage>) {
    if (parsed.conflict) {
      setConflict(parsed.conflict);
      setActionError(null);
      return;
    }
    setActionError(parsed.message);
    setSaveViolations(parsed.validationErrors);
  }

  /**
   * D17: an edit of a saved plan is this member's own Save. They confirm it, the server checks it
   * like a Save, and only then does the group see it.
   */
  const handleSaveSavedEdit = async () => {
    if (
      !window.confirm(
        'Thay đổi sẽ được máy chủ kiểm duyệt và hiển thị ngay cho cả nhóm. Bạn có muốn lưu?',
      )
    ) {
      return;
    }
    setSaving(true);
    setActionError(null);
    setSaveViolations([]);
    setActionSuccess(null);
    try {
      const saved = await editPlan(accessToken, plan.id, { stops }, plan.version);
      setPlan(saved);
      setStops(saved.schedule.stops);
      setDirty(false);
      setActionSuccess('Đã lưu thay đổi. Cả nhóm đã thấy lịch trình mới.');
    } catch (err) {
      showError(
        formatPlanProblemMessage(
          err,
          'Không thể lưu thay đổi. Lịch trình của nhóm vẫn giữ nguyên như trước.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  /**
   * "Reload and re-apply": read the version now stored, keep this member's changes on screen, and
   * let the next Save send them against that version. `keepMine: false` drops them instead.
   */
  const handleReload = async (keepMine: boolean) => {
    setReloading(true);
    try {
      const latest = await getPlanDetail(accessToken, plan.id);
      setPlan(latest);
      setConflict(null);
      setActionError(null);
      setSaveViolations([]);
      if (keepMine) {
        setDirty(true);
        setActionSuccess(
          `Đã tải phiên bản mới nhất của ${latest.updatedByLabel}. Thay đổi của bạn vẫn được giữ: kiểm tra lại rồi bấm Lưu thay đổi để áp dụng lên phiên bản này.`,
        );
      } else {
        setStops(latest.schedule.stops);
        setDirty(false);
        setExpandedMenus({});
        setActionSuccess(`Đã tải phiên bản mới nhất của ${latest.updatedByLabel}.`);
      }
    } catch (err) {
      setActionError(
        formatPlanProblemMessage(err, 'Không thể tải lại lịch trình. Hãy thử lại.').message,
      );
    } finally {
      setReloading(false);
    }
  };

  return (
    <div className="animate-fade-up space-y-7">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/groups/${plan.groupId}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] transition-colors hover:text-[#095244]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại chi tiết nhóm</span>
          </Link>

          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
              {plan.status === 'DRAFT' ? 'Xem & duyệt bản nháp lịch trình' : 'Lịch trình đã lưu'}
            </h1>
            {plan.status === 'SAVED' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đã lưu &amp; Chia sẻ nhóm</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bản nháp · Chỉ mình bạn thấy</span>
              </span>
            )}
            {plan.needsReview && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700 ring-1 ring-red-200">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cần xem lại do hạn mức thay đổi</span>
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Tạo lúc {formatDateTimeVi(plan.createdAt)}
            {plan.version > 1 && (
              <>
                {' · '}Sửa lần cuối bởi <strong>{plan.updatedByLabel}</strong> lúc{' '}
                {formatDateTimeVi(plan.updatedAt)}
              </>
            )}
          </p>
          {(plan.runId || isSaved) && (
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
              {plan.runId && (
                <Link
                  href={`/runs/${plan.runId}`}
                  className="inline-flex items-center gap-1 text-[#0D6E5B] hover:underline"
                >
                  <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Nhật ký lượt AI</span>
                </Link>
              )}
              {isSaved && (
                <Link
                  href="/reports"
                  className="inline-flex items-center gap-1 text-[#0D6E5B] hover:underline"
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Báo lỗi của nhóm</span>
                </Link>
              )}
            </p>
          )}
        </div>

        {isSaved && (
          <div className="flex flex-wrap gap-2.5">
            {canSave && !dirty && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveAndShare()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 shadow-xs transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{saving ? 'Đang kiểm duyệt…' : 'Kiểm duyệt lại'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={!dirty || saving || conflict !== null}
              onClick={() => void handleSaveSavedEdit()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Đang kiểm duyệt & lưu…' : 'Lưu thay đổi cho nhóm'}</span>
            </button>
          </div>
        )}

        {!isSaved && canSave && (
          <div className="flex flex-wrap gap-2.5">
            {canEdit && (
              <button
                type="button"
                disabled={updating || saving}
                onClick={() => void handlePreviewPut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 shadow-xs transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${updating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{updating ? 'Đang kiểm tra…' : 'Kiểm tra'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={updating || saving}
              onClick={() => void handleSaveAndShare()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Đang kiểm duyệt & lưu…' : 'Lưu & Chia sẻ cho nhóm'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Prominent Red Warning Banner when Agent hit a limit */}
      {plan.warning && (
        <div
          role="alert"
          className="flex items-start gap-3.5 rounded-2xl border-2 border-red-400 bg-red-50 p-5 text-sm text-red-900 shadow-xs"
        >
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <p className="text-base font-extrabold text-red-800">
              Cảnh báo: AI đã chạm giới hạn ({formatLimitLabelVi(plan.warning.limit)})
            </p>
            <p className="mt-1 leading-relaxed">{plan.warning.message}</p>
            {plan.status === 'DRAFT' && (
              <p className="mt-2 text-xs font-semibold text-red-800">
                Đây là bản nháp tốt nhất tới thời điểm dừng và CHƯA được chia sẻ cho nhóm. Bạn có
                thể tự chỉnh sửa bên dưới trước khi bấm Lưu.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Backend-calculated Cost Breakdown with BudgetBars */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0D6E5B]">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                Chi phí ước tính (tính ở máy chủ)
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Mọi số tiền đều do backend tính trực tiếp từ bảng giá danh mục, không lấy từ AI.
              </p>
            </div>
          </div>

          <div className="text-right tabular-nums">
            <p className="text-xs font-medium text-stone-500">Tổng chi phí cả nhóm</p>
            <p className="text-2xl font-extrabold tracking-tight text-[#0D6E5B]">
              {formatVnd(plan.cost.totalVnd)}
            </p>
          </div>
        </div>

        {group && group.totalVnd > 0 && (
          <div className="mt-4 rounded-xl border border-stone-200/70 bg-[#FAF9F6] px-4 py-3">
            <BudgetBar
              label="Tổng chi tiêu nhóm so với ngân sách nhóm"
              valueVnd={plan.cost.totalVnd}
              limitVnd={group.totalVnd}
            />
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {plan.memberMap.map((entry) => {
            const memberSpend = plan.cost.perMemberVnd[entry.label] ?? 0;
            const displayLabel = memberLabels[entry.label] ?? entry.label;
            const isSelf = entry.userId.toLowerCase() === selfId;
            return (
              <div
                key={entry.label}
                className={`rounded-2xl border px-4 py-3.5 ${
                  isSelf
                    ? 'border-[#0D6E5B]/30 bg-[#E6F4F1]/45'
                    : 'border-stone-200/80 bg-[#FAF9F6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-stone-600">{displayLabel}</p>
                  {isSelf && (
                    <span className="rounded-full bg-[#0D6E5B] px-2 py-0.5 text-[10px] font-bold text-white">
                      Bạn
                    </span>
                  )}
                </div>
                <p className="mt-1 text-lg font-extrabold text-stone-900 tabular-nums">
                  {formatVnd(memberSpend)}
                </p>
                {lowestCap !== null && lowestCap > 0 && (
                  <div className="mt-2">
                    <BudgetBar valueVnd={memberSpend} limitVnd={lowestCap} compact />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* D17: someone else's edit was stored first; this member's change is not written. */}
      {conflict && (
        <div
          role="alert"
          className="flex flex-wrap items-start gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 text-sm text-amber-950 shadow-xs"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">
              {conflict.updatedByLabel} đã thay đổi lịch trình này
              {conflict.updatedAt ? ` lúc ${formatDateTimeVi(conflict.updatedAt)}` : ''}.
            </p>
            <p className="mt-1 leading-relaxed">
              Thay đổi của bạn chưa được lưu, nên không ghi đè lên thay đổi của họ. Hãy tải lại
              phiên bản mới nhất và áp dụng lại thay đổi của bạn.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={reloading}
                onClick={() => void handleReload(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${reloading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Tải lại và áp dụng lại</span>
              </button>
              <button
                type="button"
                disabled={reloading}
                onClick={() => void handleReload(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>Bỏ thay đổi của tôi</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action feedback banners */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm font-medium text-red-800"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Validator Rules Section */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2">
          {visibleViolations.length === 0 ? (
            <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-5 w-5 text-red-600" aria-hidden="true" />
          )}
          <h2 className="text-lg font-bold text-stone-900">Kết quả kiểm duyệt quy tắc</h2>
        </div>

        {visibleViolations.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>
              Không phát hiện vi phạm quy tắc nào
              {dirty
                ? isSaved
                  ? ' (bản bạn vừa sửa sẽ được kiểm duyệt khi bấm Lưu thay đổi)'
                  : ' (bấm Kiểm tra để kiểm tra lại bản vừa sửa)'
                : ''}
              .
            </span>
          </div>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {visibleViolations.map((v, idx) => (
              <li
                key={`${v.rule}-${v.stopIndex ?? 'all'}-${v.member ?? 'all'}-${idx}`}
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-red-700 px-2.5 py-0.5 text-xs font-semibold text-white">
                    {formatViolationRuleVi(v.rule)}
                  </span>
                  {v.stopIndex !== undefined && (
                    <span className="text-xs font-bold text-red-800 tabular-nums">
                      Điểm dừng #{v.stopIndex + 1}
                    </span>
                  )}
                  {v.member && (
                    <span className="text-xs font-bold text-red-800">
                      · {memberLabels[v.member] ?? v.member}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-red-800">{v.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Vertical Timeline Schedule & Manual Editor */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-stone-900">
              Lịch trình chi tiết ({stops.length} điểm dừng)
            </h2>
            {isSaved && (
              <p className="mt-0.5 text-xs text-stone-600">
                Mọi thành viên đều có thể sửa lịch trình đã lưu. Thay đổi chỉ hiện cho cả nhóm sau
                khi bạn xác nhận và máy chủ kiểm duyệt đạt mọi quy tắc.
              </p>
            )}
            {canEdit && !isSaved && (
              <p className="mt-0.5 text-xs text-stone-600">
                Bạn có thể sửa ngày/giờ, bấm <strong>Chỉnh sửa thực đơn</strong> để đổi món ăn/vé
                (mỗi thành viên cần ít nhất 1 món tại mỗi điểm dừng) hoặc thêm/xóa điểm dừng trước
                khi Lưu.
              </p>
            )}
          </div>
          {dirty && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-300">
              Có thay đổi chưa cập nhật xem trước
            </span>
          )}
        </div>

        {stops.length === 0 ? (
          <EmptyState
            compact
            title="Chưa có điểm dừng nào trong lịch trình"
            description="Hãy thêm ít nhất một điểm dừng từ danh mục bên dưới để hoàn thiện lịch trình."
          />
        ) : (
          <div className="space-y-5">
            {stops.map((stop, stopIdx) => {
              const summary = placeById.get(stop.placeId);
              const detail = placeDetails[stop.placeId];
              const menuMap = new Map((detail?.menu ?? []).map((m) => [m.id, m]));
              const isLast = stopIdx === stops.length - 1;
              const isMenuExpanded = Boolean(expandedMenus[stopIdx]);

              return (
                <div
                  key={`${stop.placeId}-${stopIdx}`}
                  draggable={canEdit}
                  onDragStart={() => setDragIndex(stopIdx)}
                  onDragOver={(e) => {
                    if (canEdit && dragIndex !== null) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (dragIndex !== null) moveStop(dragIndex, stopIdx);
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={`relative flex flex-col gap-3 md:flex-row md:gap-5 ${
                    canEdit ? 'cursor-grab' : ''
                  } ${dragIndex === stopIdx ? 'opacity-50' : ''}`}
                >
                  {/* Left Timeline Rail (Desktop) */}
                  <div className="flex items-center gap-3 md:w-40 md:shrink-0 md:flex-col md:items-end md:gap-1 md:pt-5">
                    <div className="flex items-center gap-2 md:flex-row-reverse">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0D6E5B] text-xs font-extrabold text-white shadow-xs tabular-nums">
                        {stopIdx + 1}
                      </span>
                      <div className="md:text-right">
                        <p className="text-sm font-extrabold whitespace-nowrap text-stone-900 tabular-nums">
                          {stop.start} – {stop.end}
                        </p>
                        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 tabular-nums">
                          <CalendarDays className="h-3 w-3 md:hidden" aria-hidden="true" />
                          <span>{stop.date}</span>
                        </p>
                      </div>
                    </div>

                    {!isLast && (
                      <div
                        className="mt-2 mr-3.5 hidden w-0.5 flex-1 rounded-full bg-stone-200 md:block"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  {/* Right Stop Card */}
                  <div className="min-w-0 flex-1 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs transition-shadow hover:shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {summary && (
                            <CategoryBadge category={summary.category} label={summary.categoryVi} />
                          )}
                          {summary && (
                            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                              {summary.district}
                            </span>
                          )}
                          {summary && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">
                              {summary.indoorOutdoor === 'indoor' ? (
                                <Home className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Trees className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>
                                {summary.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'}
                              </span>
                            </span>
                          )}
                        </div>

                        <Link
                          href={`/places/${encodeURIComponent(stop.placeId)}`}
                          target="_blank"
                          className="mt-2 inline-flex items-center gap-1.5 text-base font-bold text-stone-900 hover:text-[#0D6E5B] hover:underline"
                        >
                          <span>{summary?.name ?? stop.placeId}</span>
                          <ExternalLink className="h-3.5 w-3.5 text-stone-400" />
                        </Link>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Chuyển điểm dừng ${stopIdx + 1} lên trước`}
                            disabled={stopIdx === 0}
                            onClick={() => moveStop(stopIdx, stopIdx - 1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Chuyển điểm dừng ${stopIdx + 1} xuống sau`}
                            disabled={isLast}
                            onClick={() => moveStop(stopIdx, stopIdx + 1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveStop(stopIdx)}
                            className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Xóa điểm dừng</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Report a problem (reports.md §3): only on the stored stops of a saved plan,
                        so the index sent is the one the group sees. */}
                    {isSaved && !dirty && conflict === null && (
                      <div className="mt-3">
                        <ReportStopButton
                          key={`${plan.version}-${stopIdx}`}
                          accessToken={accessToken}
                          planId={plan.id}
                          stopIndex={stopIdx}
                          version={plan.version}
                          placeLabel={summary?.name ?? stop.placeId}
                        />
                      </div>
                    )}

                    {/* Editable Date/Time fields in DRAFT mode */}
                    {canEdit ? (
                      <div className="mt-4 grid gap-3 rounded-xl border border-stone-200/70 bg-[#FAF9F6] p-3.5 sm:grid-cols-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-stone-600">
                            Ngày
                          </label>
                          <input
                            type="date"
                            value={stop.date}
                            onChange={(e) => updateStopField(stopIdx, 'date', e.target.value)}
                            className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-stone-600">
                            Giờ đến (HH:MM)
                          </label>
                          <input
                            type="text"
                            value={stop.start}
                            onChange={(e) => updateStopField(stopIdx, 'start', e.target.value)}
                            className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-stone-600">
                            Giờ rời đi (HH:MM)
                          </label>
                          <input
                            type="text"
                            value={stop.end}
                            onChange={(e) => updateStopField(stopIdx, 'end', e.target.value)}
                            className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:outline-none"
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D6E5B] tabular-nums md:hidden">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {stop.date} · {stop.start} – {stop.end}
                        </span>
                      </p>
                    )}

                    {/* Per-member Menu / Items Section */}
                    <div className="mt-4 space-y-3 border-t border-stone-100 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-700">
                          <Utensils className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
                          <span>Món / Vé đã chọn cho từng thành viên</span>
                        </p>

                        {canEdit && detail && detail.menu.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleMenuEditor(stopIdx)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1]/70 px-3 py-1.5 text-xs font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isMenuExpanded
                                ? 'Thu gọn thực đơn'
                                : `Chỉnh sửa thực đơn (${detail.menu.length} món)`}
                            </span>
                            {isMenuExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>

                      <div className={isMenuExpanded ? 'space-y-3' : 'grid gap-2.5 sm:grid-cols-2'}>
                        {plan.memberMap.map((entry) => {
                          const chosen = stop.items[entry.label] ?? [];
                          const groupedChosen = groupChosenItems(chosen);
                          return (
                            <div
                              key={entry.label}
                              className="rounded-xl border border-stone-200/80 bg-[#FAF9F6] p-3.5"
                            >
                              <p className="text-xs font-bold text-stone-900">
                                {memberLabels[entry.label] ?? entry.label}
                              </p>

                              {!canEdit || !isMenuExpanded ? (
                                groupedChosen.length === 0 ? (
                                  <p className="mt-1.5 text-xs text-stone-500">
                                    Chưa chọn món nào.
                                  </p>
                                ) : (
                                  <ul className="mt-1.5 space-y-1.5 text-xs text-stone-700">
                                    {groupedChosen.map(({ itemId, quantity }) => {
                                      const menuItem = menuMap.get(itemId);
                                      return (
                                        <li
                                          key={itemId}
                                          className="flex items-center justify-between gap-2"
                                        >
                                          <span className="truncate">
                                            • {menuItem?.name ?? itemId}
                                            {quantity > 1 && (
                                              <span className="ml-1 rounded bg-[#E6F4F1] px-1.5 py-0.5 text-[10px] font-bold text-[#095244] tabular-nums">
                                                ×{quantity}
                                              </span>
                                            )}
                                          </span>
                                          {menuItem && (
                                            <span className="shrink-0 font-semibold text-stone-900 tabular-nums">
                                              {formatVnd(menuItem.priceVnd)}
                                            </span>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )
                              ) : detail && detail.menu.length > 0 ? (
                                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                  {detail.menu.map((menuItem) => {
                                    const qty = countItem(chosen, menuItem.id);
                                    const { badgeClass } = getMenuKindVisual(menuItem.kind);
                                    return (
                                      <div
                                        key={menuItem.id}
                                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                                          qty > 0
                                            ? 'border-[#0D6E5B]/40 bg-[#E6F4F1]/60'
                                            : 'border-stone-200 bg-white'
                                        }`}
                                      >
                                        <div className="min-w-0">
                                          <p className="truncate font-semibold text-stone-900">
                                            {menuItem.name}
                                          </p>
                                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                                            <span
                                              className={`rounded-full px-1.5 py-0.2 font-semibold ring-1 ${badgeClass}`}
                                            >
                                              {formatMenuKindVi(menuItem.kind)}
                                            </span>
                                            <span className="font-medium text-stone-600">
                                              {formatVnd(menuItem.priceVnd)}
                                            </span>
                                          </div>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
                                          <button
                                            type="button"
                                            disabled={qty === 0}
                                            aria-label={`Giảm ${menuItem.name}`}
                                            onClick={() =>
                                              adjustMemberItem(
                                                stopIdx,
                                                entry.label,
                                                menuItem.id,
                                                -1,
                                              )
                                            }
                                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-stone-300 bg-white font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                                          >
                                            −
                                          </button>
                                          <span className="w-4 text-center font-bold text-stone-900">
                                            {qty}
                                          </span>
                                          <button
                                            type="button"
                                            aria-label={`Thêm ${menuItem.name}`}
                                            onClick={() =>
                                              adjustMemberItem(stopIdx, entry.label, menuItem.id, 1)
                                            }
                                            className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0D6E5B] font-bold text-white hover:bg-[#095244]"
                                          >
                                            +
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="mt-1 text-xs text-stone-500">
                                  Đang tải thực đơn… ({chosen.length} món đã chọn)
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add Manual Stop Card */}
        {canEdit && catalogPlaces.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-stone-300 bg-white p-5 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="addStopSearch" className="block text-xs font-semibold text-stone-700">
                Tìm địa điểm trong danh mục (tên, quận, loại)
              </label>
              <input
                id="addStopSearch"
                type="search"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="vd: bảo tàng, Quận 1, cà phê…"
                className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:outline-none"
              />
              <label
                htmlFor="addStopPlace"
                className="mt-3 block text-xs font-semibold text-stone-700"
              >
                Thêm điểm dừng thủ công từ danh mục (tự chọn sẵn vé/món mặc định) ·{' '}
                {matchingPlaces.length} kết quả
              </label>
              <select
                id="addStopPlace"
                value={chosenAddId}
                onChange={(e) => setAddPlaceId(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:outline-none"
              >
                {matchingPlaces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.district} ({p.categoryVi})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!chosenAddId}
              onClick={() => void handleAddStop()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0D6E5B] bg-[#E6F4F1] px-4 py-2.5 text-sm font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Thêm điểm dừng</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
