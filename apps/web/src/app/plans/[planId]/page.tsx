'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { formatDateTimeVi, formatProblemMessage, formatVnd } from '../../../lib/groups-api';
import {
  formatMenuKindVi,
  getPlaceDetailApi,
  searchPlacesApi,
  type PlaceDetail,
  type PlaceSummary,
} from '../../../lib/places-api';
import {
  editDraftPlan,
  formatLimitLabelVi,
  formatPlanProblemMessage,
  formatViolationRuleVi,
  getPlanDetail,
  labelFromMemberMap,
  pickDefaultMenuItemId,
  savePlanApi,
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

export default function PlanDetailPage() {
  const params = useParams<{ planId: string }>();
  const planId = params.planId;
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [stops, setStops] = useState<ScheduleStop[]>([]);
  const [dirty, setDirty] = useState(false);

  const [catalogPlaces, setCatalogPlaces] = useState<PlaceSummary[]>([]);
  const [placeDetails, setPlaceDetails] = useState<Record<string, PlaceDetail>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  const [addPlaceId, setAddPlaceId] = useState('');
  const [updating, setUpdating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveViolations, setSaveViolations] = useState<PlanViolation[]>([]);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/plans/${planId}`)}`);
    }
  }, [authLoading, user, router, planId]);

  useEffect(() => {
    if (!accessToken || !planId) return;
    let active = true;

    void Promise.all([getPlanDetail(accessToken, planId), searchPlacesApi({})])
      .then(([detail, catalog]) => {
        if (!active) return;
        setPlan(detail);
        setStops(detail.schedule.stops);
        setDirty(false);
        setCatalogPlaces(catalog.places);
        if (catalog.places.length > 0) {
          setAddPlaceId(catalog.places[0]!.id);
        }
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setPlan(null);
        setLoadError(
          formatProblemMessage(
            err,
            'Không tìm thấy lịch trình này hoặc bạn không có quyền xem bản nháp này.',
          ),
        );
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
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-slate-600">
          {authLoading ? 'Đang kiểm tra phiên đăng nhập…' : 'Vui lòng đăng nhập để xem lịch trình.'}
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
          href="/groups"
          className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          ← Quay lại danh sách nhóm
        </Link>
      </div>
    );
  }

  if (!plan || !user || !accessToken) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Đang tải chi tiết lịch trình…
      </div>
    );
  }

  const selfId = user.id.toLowerCase();
  const isCreator = plan.createdBy?.toLowerCase() === selfId;
  const canEdit = isCreator && plan.status === 'DRAFT';
  const canSave = isCreator && (plan.status === 'DRAFT' || plan.needsReview);
  const memberLabels = labelFromMemberMap(plan.memberMap, selfId);
  const placeById = new Map(catalogPlaces.map((p) => [p.id, p]));

  const visibleViolations = saveViolations.length > 0 ? saveViolations : plan.violations;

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

  const handleAddStop = async () => {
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

    const lastStop = stops[stops.length - 1];
    const defaultDate = lastStop?.date ?? new Date().toISOString().slice(0, 10);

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
    setDirty(true);
    setActionSuccess(null);
  };

  const handlePreviewPut = async (): Promise<boolean> => {
    setUpdating(true);
    setActionError(null);
    setSaveViolations([]);
    setActionSuccess(null);

    try {
      const updated = await editDraftPlan(accessToken, plan.id, { stops });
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
      setActionError(parsed.message);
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
      if (canEdit && dirty) {
        const synced = await editDraftPlan(accessToken, plan.id, { stops });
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
      setActionError(parsed.message);
      setSaveViolations(parsed.validationErrors);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/groups/${plan.groupId}`}
            className="text-sm font-medium text-teal-700 hover:text-teal-800 hover:underline"
          >
            ← Quay lại chi tiết nhóm
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {plan.status === 'DRAFT' ? 'Xem & duyệt bản nháp lịch trình' : 'Lịch trình đã lưu'}
            </h1>
            {plan.status === 'SAVED' ? (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                Đã lưu &amp; Chia sẻ nhóm
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                Bản nháp · Chỉ mình bạn thấy
              </span>
            )}
            {plan.needsReview && (
              <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">
                Cần xem lại do hạn mức thay đổi
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">Tạo lúc {formatDateTimeVi(plan.createdAt)}</p>
        </div>

        {canSave && (
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <button
                type="button"
                disabled={updating || saving}
                onClick={() => void handlePreviewPut()}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {updating ? 'Đang kiểm tra…' : 'Cập nhật xem trước'}
              </button>
            )}
            <button
              type="button"
              disabled={updating || saving}
              onClick={() => void handleSaveAndShare()}
              className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? 'Đang kiểm duyệt & lưu…' : 'Lưu & Chia sẻ cho nhóm'}
            </button>
          </div>
        )}
      </div>

      {/* Prominent Red Warning Banner when Agent hit a limit */}
      {plan.warning && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-red-400 bg-red-50 p-5 text-sm text-red-900 shadow-xs"
        >
          <p className="text-base font-extrabold text-red-800">
            ⚠ Cảnh báo: AI đã chạm giới hạn ({formatLimitLabelVi(plan.warning.limit)})
          </p>
          <p className="mt-1 leading-relaxed">{plan.warning.message}</p>
          {plan.status === 'DRAFT' && (
            <p className="mt-2 text-xs font-semibold text-red-800">
              Đây là bản nháp tốt nhất tới thời điểm dừng và CHƯA được chia sẻ cho nhóm. Bạn có thể
              tự chỉnh sửa bên dưới trước khi bấm Lưu.
            </p>
          )}
        </div>
      )}

      {/* Backend-calculated Cost Breakdown */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Chi phí ước tính (tính ở máy chủ)</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Mọi số tiền đều do backend tính trực tiếp từ bảng giá danh mục, không lấy từ AI.
            </p>
          </div>
          <p className="text-2xl font-extrabold text-teal-700">
            Tổng: {formatVnd(plan.cost.totalVnd)}
          </p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {plan.memberMap.map((entry) => (
            <div
              key={entry.label}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
            >
              <p className="text-xs font-medium text-slate-500">
                {memberLabels[entry.label] ?? entry.label}
              </p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {formatVnd(plan.cost.perMemberVnd[entry.label] ?? 0)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Action feedback & Validation Violations */}
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {actionSuccess}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-slate-900">Kết quả kiểm duyệt quy tắc</h2>
        {visibleViolations.length === 0 ? (
          <p className="mt-2 text-sm font-medium text-emerald-700">
            ✓ Không phát hiện vi phạm quy tắc nào
            {dirty ? ' (bấm Cập nhật xem trước để kiểm tra lại bản vừa sửa)' : ''}.
          </p>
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
                    <span className="text-xs font-semibold text-red-800">
                      Điểm dừng #{v.stopIndex + 1}
                    </span>
                  )}
                  {v.member && (
                    <span className="text-xs font-semibold text-red-800">
                      · {memberLabels[v.member] ?? v.member}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-red-800">{v.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Schedule Timeline & Manual Editor */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Lịch trình chi tiết ({stops.length} điểm dừng)
            </h2>
            {canEdit && (
              <p className="text-xs text-slate-600">
                Bạn có thể tự sửa ngày/giờ, đổi món ăn/vé (mỗi thành viên cần ít nhất 1 món tại mỗi
                điểm dừng) hoặc thêm/xóa điểm dừng trước khi Lưu.
              </p>
            )}
          </div>
          {dirty && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
              Có thay đổi chưa cập nhật xem trước
            </span>
          )}
        </div>

        {stops.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            Chưa có điểm dừng nào trong lịch trình.
          </div>
        ) : (
          <div className="space-y-4">
            {stops.map((stop, stopIdx) => {
              const summary = placeById.get(stop.placeId);
              const detail = placeDetails[stop.placeId];
              const menuMap = new Map((detail?.menu ?? []).map((m) => [m.id, m]));

              return (
                <div
                  key={`${stop.placeId}-${stopIdx}`}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">
                          {stopIdx + 1}
                        </span>
                        <Link
                          href={`/places/${encodeURIComponent(stop.placeId)}`}
                          target="_blank"
                          className="text-base font-bold text-slate-900 hover:text-teal-700 hover:underline"
                        >
                          {summary?.name ?? stop.placeId}
                        </Link>
                      </div>
                      {summary && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {summary.categoryVi} · {summary.district} ·{' '}
                          {summary.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'}
                        </p>
                      )}
                    </div>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveStop(stopIdx)}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        Xóa điểm dừng
                      </button>
                    )}
                  </div>

                  {/* Time fields */}
                  {canEdit ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Ngày</label>
                        <input
                          type="date"
                          value={stop.date}
                          onChange={(e) => updateStopField(stopIdx, 'date', e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Giờ đến (HH:MM)
                        </label>
                        <input
                          type="text"
                          value={stop.start}
                          onChange={(e) => updateStopField(stopIdx, 'start', e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Giờ rời đi (HH:MM)
                        </label>
                        <input
                          type="text"
                          value={stop.end}
                          onChange={(e) => updateStopField(stopIdx, 'end', e.target.value)}
                          className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-sm font-semibold text-teal-800">
                      {stop.date} · {stop.start} – {stop.end}
                    </p>
                  )}

                  {/* Per-member items */}
                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                    <p className="text-xs font-semibold text-slate-700">
                      Món / Vé đã chọn cho từng thành viên
                    </p>

                    {plan.memberMap.map((entry) => {
                      const chosen = stop.items[entry.label] ?? [];
                      return (
                        <div
                          key={entry.label}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                        >
                          <p className="text-xs font-bold text-slate-900">
                            {memberLabels[entry.label] ?? entry.label}
                          </p>

                          {!canEdit ? (
                            chosen.length === 0 ? (
                              <p className="mt-1 text-xs text-slate-500">Không có món nào.</p>
                            ) : (
                              <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                                {chosen.map((itemId, idx) => {
                                  const menuItem = menuMap.get(itemId);
                                  return (
                                    <li key={`${itemId}-${idx}`} className="flex justify-between">
                                      <span>• {menuItem?.name ?? itemId}</span>
                                      {menuItem && (
                                        <span className="font-semibold">
                                          {formatVnd(menuItem.priceVnd)}
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            )
                          ) : detail && detail.menu.length > 0 ? (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {detail.menu.map((menuItem) => {
                                const qty = countItem(chosen, menuItem.id);
                                return (
                                  <div
                                    key={menuItem.id}
                                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                      qty > 0
                                        ? 'border-teal-400 bg-teal-50/70'
                                        : 'border-slate-200 bg-white'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-slate-900">
                                        {menuItem.name}
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        {formatMenuKindVi(menuItem.kind)} ·{' '}
                                        {formatVnd(menuItem.priceVnd)}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={qty === 0}
                                        aria-label={`Giảm ${menuItem.name}`}
                                        onClick={() =>
                                          adjustMemberItem(stopIdx, entry.label, menuItem.id, -1)
                                        }
                                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                      >
                                        −
                                      </button>
                                      <span className="w-4 text-center font-bold text-slate-900">
                                        {qty}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={`Thêm ${menuItem.name}`}
                                        onClick={() =>
                                          adjustMemberItem(stopIdx, entry.label, menuItem.id, 1)
                                        }
                                        className="flex h-6 w-6 items-center justify-center rounded border border-teal-500 bg-teal-600 font-bold text-white hover:bg-teal-700"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="mt-1 text-xs text-slate-500">
                              Đang tải thực đơn… ({chosen.length} món đã chọn)
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canEdit && catalogPlaces.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-slate-300 bg-white p-5 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="addStopPlace" className="block text-xs font-semibold text-slate-700">
                Thêm điểm dừng thủ công từ danh mục (tự chọn sẵn vé/món mặc định)
              </label>
              <select
                id="addStopPlace"
                value={addPlaceId}
                onChange={(e) => setAddPlaceId(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {catalogPlaces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.district} ({p.categoryVi})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleAddStop()}
              className="rounded-lg border border-teal-600 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-100"
            >
              + Thêm điểm dừng
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
