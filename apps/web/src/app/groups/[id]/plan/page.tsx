'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../../../components/auth-provider';
import {
  computeLowestCap,
  formatProblemMessage,
  formatVnd,
  getGroup,
  type GroupDetail,
} from '../../../../lib/groups-api';
import { searchPlacesApi, type PlaceSummary } from '../../../../lib/places-api';
import {
  confirmPlanRun,
  defaultWeekendDates,
  formatLimitLabelVi,
  formatPlanProblemMessage,
  formatTimeOfDayVi,
  labelFromMemberMap,
  startPlanRun,
  togglePinOrRemoval,
  type PlanRunProposal,
  type StartPoint,
} from '../../../../lib/plans-api';

const DAY_START_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_END_REGEX = /^([0-4]\d):([0-5]\d)$/;

function clockToMinutes(clock: string): number | null {
  const match = DAY_END_REGEX.exec(clock);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 47) return null;
  return h * 60 + m;
}

export default function GroupPlanBuilderPage() {
  const params = useParams<{ id: string }>();
  const groupId = params.id;
  const router = useRouter();
  const { user, accessToken, loading: authLoading } = useAuth();

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Step 1: Request form state
  const [dates, setDates] = useState<string[]>(() => [defaultWeekendDates()[0]]);
  const [dayStart, setDayStart] = useState('08:00');
  const [dayEnd, setDayEnd] = useState('21:00');
  const [startMode, setStartMode] = useState<'place' | 'coords'>('place');
  const [startPlaceId, setStartPlaceId] = useState('p001');
  const [startLat, setStartLat] = useState('10.7795');
  const [startLon, setStartLon] = useState('106.6920');

  const [proposing, setProposing] = useState(false);
  const [proposeError, setProposeError] = useState<string | null>(null);

  // Step 2: Confirm 1 state
  const [proposal, setProposal] = useState<PlanRunProposal | null>(null);
  const [selection, setSelection] = useState<{ pins: string[]; removals: string[] }>({
    pins: [],
    removals: [],
  });
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmRetryable, setConfirmRetryable] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/groups/${groupId}/plan`)}`);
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
        if (catalog.places.length > 0 && !catalog.places.some((p) => p.id === 'p001')) {
          setStartPlaceId(catalog.places[0]!.id);
        }
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          formatProblemMessage(err, 'Không thể tải thông tin nhóm hoặc danh sách địa điểm.'),
        );
      });

    return () => {
      active = false;
    };
  }, [accessToken, groupId]);

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <p className="text-sm text-slate-600">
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
          className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          ← Quay lại nhóm
        </Link>
      </div>
    );
  }

  if (!group || !user || !accessToken) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Đang tải thông tin nhóm và danh mục địa điểm…
      </div>
    );
  }

  const placeById = new Map(places.map((p) => [p.id, p]));
  const lowestCap = computeLowestCap(group.members);

  const handleAddDate = () => {
    if (dates.length >= 7) return;
    const last = dates[dates.length - 1] ?? defaultWeekendDates()[0];
    const [y, m, d] = last.split('-').map(Number) as [number, number, number];
    const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    setDates([...dates, next]);
  };

  const handleDateChange = (index: number, value: string) => {
    setDates((prev) => prev.map((item, i) => (i === index ? value : item)));
  };

  const handleRemoveDate = (index: number) => {
    if (dates.length <= 1) return;
    setDates((prev) => prev.filter((_, i) => i !== index));
  };

  const handlePropose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProposeError(null);

    const trimmedDates = dates.map((d) => d.trim()).filter(Boolean);
    if (trimmedDates.length === 0 || new Set(trimmedDates).size !== trimmedDates.length) {
      setProposeError('Vui lòng chọn từ 1 đến 7 ngày khác nhau (không trùng ngày).');
      return;
    }
    if (!DAY_START_REGEX.test(dayStart.trim())) {
      setProposeError('Giờ bắt đầu phải có dạng HH:MM từ 00:00 đến 23:59.');
      return;
    }
    const startMin = clockToMinutes(dayStart.trim());
    const endMin = clockToMinutes(dayEnd.trim());
    if (startMin === null || endMin === null || endMin <= startMin) {
      setProposeError(
        'Giờ kết thúc phải lớn hơn giờ bắt đầu (có thể vượt 24:00 nếu đi chơi khuya, ví dụ 25:30).',
      );
      return;
    }

    let start: StartPoint;
    if (startMode === 'place') {
      if (!startPlaceId) {
        setProposeError('Vui lòng chọn địa điểm xuất phát.');
        return;
      }
      start = { placeId: startPlaceId };
    } else {
      const lat = Number(startLat);
      const lon = Number(startLon);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        setProposeError('Tọa độ không hợp lệ (lat từ -90..90, lon từ -180..180).');
        return;
      }
      start = { lat, lon };
    }

    setProposing(true);
    try {
      const result = await startPlanRun(accessToken, group.id, {
        dates: trimmedDates,
        dayStart: dayStart.trim(),
        dayEnd: dayEnd.trim(),
        start,
      });
      setProposal(result);
      setSelection({ pins: [], removals: [] });
      setConfirmError(null);
      setConfirmRetryable(false);
    } catch (err) {
      const parsed = formatPlanProblemMessage(
        err,
        'Không thể tạo danh sách gợi ý địa điểm. Vui lòng thử lại.',
      );
      setProposeError(parsed.message);
    } finally {
      setProposing(false);
    }
  };

  const handleConfirm = async () => {
    if (!proposal) return;
    setConfirming(true);
    setConfirmError(null);
    setConfirmRetryable(false);

    try {
      const confirmed = await confirmPlanRun(
        accessToken,
        proposal.runId,
        selection.pins,
        selection.removals,
      );
      router.push(`/plans/${confirmed.plan.id}`);
    } catch (err) {
      const parsed = formatPlanProblemMessage(
        err,
        'Không thể dựng lịch trình nháp. Vui lòng thử lại.',
      );
      setConfirmError(parsed.message);
      setConfirmRetryable(parsed.retryable);
      setConfirming(false);
    }
  };

  const memberLabels = proposal ? labelFromMemberMap(proposal.memberMap, user.id) : {};

  return (
    <div className="space-y-8">
      <div>
        <Link
          href={`/groups/${group.id}`}
          className="text-sm font-medium text-teal-700 hover:text-teal-800 hover:underline"
        >
          ← Quay lại chi tiết nhóm
        </Link>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Lập lịch trình nhóm với AI
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Tổng ngân sách: <strong>{formatVnd(group.totalVnd)}</strong> · {group.members.length}{' '}
          thành viên · Hạn mức thấp nhất:{' '}
          <strong>{lowestCap !== null ? formatVnd(lowestCap) : 'Chưa đặt'}</strong>
        </p>
      </div>

      {/* Stepper */}
      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          { step: 1, title: 'Yêu cầu chuyến đi', active: !proposal, done: Boolean(proposal) },
          { step: 2, title: 'Xác nhận 1: Chọn ứng viên', active: Boolean(proposal), done: false },
          { step: 3, title: 'Xác nhận 2: Xem, sửa & Lưu', active: false, done: false },
        ].map((item) => (
          <li
            key={item.step}
            className={`rounded-xl border px-4 py-3 text-sm ${
              item.active
                ? 'border-teal-600 bg-teal-50/70 font-semibold text-teal-900'
                : item.done
                  ? 'border-emerald-200 bg-emerald-50/60 font-medium text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-500'
            }`}
          >
            <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-bold ring-1 ring-current">
              {item.done ? '✓' : item.step}
            </span>
            {item.title}
          </li>
        ))}
      </ol>

      {!proposal ? (
        <form
          onSubmit={(e) => void handlePropose(e)}
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div>
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-900">
                Ngày đi chơi (1–7 ngày)
              </label>
              <button
                type="button"
                disabled={dates.length >= 7}
                onClick={handleAddDate}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-40"
              >
                + Thêm ngày
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {dates.map((dateValue, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="date"
                    required
                    aria-label={`Ngày đi thứ ${idx + 1}`}
                    value={dateValue}
                    onChange={(e) => handleDateChange(idx, e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                  />
                  {dates.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDate(idx)}
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Xóa
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="dayStart" className="block text-sm font-semibold text-slate-900">
                Giờ bắt đầu trong ngày (HH:MM)
              </label>
              <input
                id="dayStart"
                type="text"
                required
                value={dayStart}
                onChange={(e) => setDayStart(e.target.value)}
                placeholder="08:00"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">Giờ Việt Nam, từ 00:00 đến 23:59.</p>
            </div>

            <div>
              <label htmlFor="dayEnd" className="block text-sm font-semibold text-slate-900">
                Giờ kết thúc trong ngày (HH:MM)
              </label>
              <input
                id="dayEnd"
                type="text"
                required
                value={dayEnd}
                onChange={(e) => setDayEnd(e.target.value)}
                placeholder="21:00"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Hỗ trợ đi chơi khuya qua nửa đêm (vd <code>25:00</code> = 01:00 sáng hôm sau).
              </p>
            </div>
          </div>

          <div>
            <span className="block text-sm font-semibold text-slate-900">Điểm xuất phát</span>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => setStartMode('place')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  startMode === 'place'
                    ? 'bg-teal-600 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Chọn từ 150 địa điểm
              </button>
              <button
                type="button"
                onClick={() => setStartMode('coords')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  startMode === 'coords'
                    ? 'bg-teal-600 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Nhập tọa độ (lat, lon)
              </button>
            </div>

            {startMode === 'place' ? (
              <select
                aria-label="Chọn địa điểm xuất phát"
                value={startPlaceId}
                onChange={(e) => setStartPlaceId(e.target.value)}
                className="mt-3 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              >
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.district} ({p.categoryVi})
                  </option>
                ))}
              </select>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="startLat" className="block text-xs font-medium text-slate-600">
                    Vĩ độ (lat)
                  </label>
                  <input
                    id="startLat"
                    type="text"
                    value={startLat}
                    onChange={(e) => setStartLat(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="startLon" className="block text-xs font-medium text-slate-600">
                    Kinh độ (lon)
                  </label>
                  <input
                    id="startLon"
                    type="text"
                    value={startLon}
                    onChange={(e) => setStartLon(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <strong>Quy trình 2 bước xác nhận:</strong> Bước 1 chỉ đề xuất 8–12 địa điểm ứng viên
            kèm điểm số và lý do để bạn duyệt (ghim hoặc loại). Lịch trình chỉ được AI dựng sau khi
            bạn xác nhận ở Bước 1, và chỉ chia sẻ cho cả nhóm khi bạn bấm <strong>Lưu</strong> ở
            Bước 2.
          </div>

          {proposeError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {proposeError}
            </div>
          )}

          <button
            type="submit"
            disabled={proposing}
            className="w-full rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {proposing
              ? 'AI đang thu thập và chấm điểm địa điểm (có thể mất 10–30 giây)…'
              : 'Gợi ý địa điểm ứng viên (Bước 1)'}
          </button>
        </form>
      ) : (
        <div className="space-y-6">
          {proposal.warning && (
            <div
              role="alert"
              className="rounded-2xl border-2 border-red-300 bg-red-50 p-5 text-sm text-red-800"
            >
              <p className="font-bold">
                Cảnh báo giới hạn AI ({formatLimitLabelVi(proposal.warning.limit)})
              </p>
              <p className="mt-1">{proposal.warning.message}</p>
            </div>
          )}

          {proposal.frame.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-bold text-slate-900">Khung ngày gợi ý</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {proposal.frame.map((slot, idx) => (
                  <div
                    key={`${slot.date}-${slot.timeOfDay}-${idx}`}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <p className="text-xs font-bold text-teal-800">
                      {slot.date} · {formatTimeOfDayVi(slot.timeOfDay)}
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                      {slot.placeIds.map((pid) => (
                        <li key={pid}>• {placeById.get(pid)?.name ?? pid}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Xác nhận 1: Chọn địa điểm ứng viên ({proposal.candidates.length} gợi ý)
                </h2>
                <p className="text-sm text-slate-600">
                  Bấm <strong>Ghim</strong> cho địa điểm bắt buộc có trong lịch, hoặc{' '}
                  <strong>Loại</strong> nếu không muốn ghé.
                </p>
              </div>
              <button
                type="button"
                disabled={confirming}
                onClick={() => {
                  setProposal(null);
                  setConfirmError(null);
                }}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
              >
                ← Tạo yêu cầu khác
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {proposal.candidates.map((candidate) => {
                const place = placeById.get(candidate.placeId);
                const isPinned = selection.pins.includes(candidate.placeId);
                const isRemoved = selection.removals.includes(candidate.placeId);

                return (
                  <div
                    key={candidate.placeId}
                    className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                      isPinned
                        ? 'border-teal-500 bg-teal-50/40 ring-2 ring-teal-500/20'
                        : isRemoved
                          ? 'border-red-200 bg-red-50/30 opacity-75'
                          : 'border-slate-200 bg-white shadow-xs'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            href={`/places/${encodeURIComponent(candidate.placeId)}`}
                            target="_blank"
                            className="text-base font-bold text-slate-900 hover:text-teal-700 hover:underline"
                          >
                            {place?.name ?? candidate.placeId}
                          </Link>
                          {place && (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {place.categoryVi} · {place.district} ·{' '}
                              {place.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'} ·{' '}
                              {place.ticketPriceVnd > 0
                                ? `Vé ${formatVnd(place.ticketPriceVnd)}`
                                : 'Miễn phí vé'}
                            </p>
                          )}
                        </div>
                        {isPinned && (
                          <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                            Đã ghim
                          </span>
                        )}
                        {isRemoved && (
                          <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                            Đã loại
                          </span>
                        )}
                      </div>

                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                        {candidate.scores.map((item) => (
                          <div key={item.member} className="text-xs leading-relaxed">
                            <span className="font-semibold text-slate-900">
                              {memberLabels[item.member] ?? item.member}
                            </span>
                            <span className="mx-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-bold text-teal-800">
                              {item.score}/10
                            </span>
                            <span className="text-slate-600">{item.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        disabled={confirming}
                        onClick={() =>
                          setSelection((prev) => togglePinOrRemoval(prev, candidate.placeId, 'pin'))
                        }
                        className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                          isPinned
                            ? 'bg-teal-600 text-white hover:bg-teal-700'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-teal-50 hover:text-teal-800'
                        }`}
                      >
                        {isPinned ? '✓ Bỏ ghim' : 'Ghim địa điểm'}
                      </button>
                      <button
                        type="button"
                        disabled={confirming}
                        onClick={() =>
                          setSelection((prev) =>
                            togglePinOrRemoval(prev, candidate.placeId, 'remove'),
                          )
                        }
                        className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                          isRemoved
                            ? 'bg-red-600 text-white hover:bg-red-700'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-red-50 hover:text-red-700'
                        }`}
                      >
                        {isRemoved ? 'Hoàn tác loại' : 'Loại bỏ'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {confirmError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              <p>{confirmError}</p>
              {confirmRetryable && (
                <p className="mt-1 text-xs">
                  Các lựa chọn Ghim/Loại của bạn vẫn được giữ nguyên — bạn có thể bấm nút Xác nhận
                  bên dưới để thử lại ngay.
                </p>
              )}
            </div>
          )}

          <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-teal-200 bg-white/95 p-4 shadow-lg backdrop-blur">
            <div className="text-sm text-slate-700">
              Đã ghim <strong className="text-teal-700">{selection.pins.length}</strong> · Đã loại{' '}
              <strong className="text-red-700">{selection.removals.length}</strong> địa điểm
            </div>
            <button
              type="button"
              disabled={confirming}
              onClick={() => void handleConfirm()}
              className="rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {confirming
                ? 'AI đang dựng lịch trình nháp & kiểm tra thời tiết…'
                : 'Xác nhận & Dựng lịch trình (Bước 2)'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
