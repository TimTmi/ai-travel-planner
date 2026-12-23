'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  Clock,
  ExternalLink,
  Home,
  Loader2,
  MapPin,
  Pin,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  Trash2,
  Trees,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../../../components/auth-provider';
import { CategoryBadge, TimeOfDayIcon } from '../../../../components/ui/category-visuals';
import { DetailPageSkeleton } from '../../../../components/ui/skeleton';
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
  openPlanSession,
  startPlanRun,
  togglePinOrRemoval,
  type PlanRunProposal,
  type StartPoint,
} from '../../../../lib/plans-api';

const DAY_START_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_END_REGEX = /^([0-4]\d):([0-5]\d)$/;

const STAGE1_PROGRESS_STEPS = [
  'Đọc hồ sơ sở thích ẩn danh (m1, m2…) của nhóm',
  'Lọc địa điểm TP.HCM đang mở cửa & phù hợp khung giờ',
  'AI chấm điểm 0–10 từng địa điểm và dựng khung ngày gợi ý',
] as const;

const STAGE2_PROGRESS_STEPS = [
  'Kiểm tra thời gian di chuyển xe máy (OSRM) & dự báo thời tiết',
  'Sắp xếp khung giờ chi tiết và chọn thực đơn khớp hạn mức',
  'Chạy bộ kiểm duyệt 15 quy tắc và lưu bản nháp riêng tư',
] as const;

function clockToMinutes(clock: string): number | null {
  const match = DAY_END_REGEX.exec(clock);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 47) return null;
  return h * 60 + m;
}

function scoreTone(score: number): { pill: string; bar: string } {
  if (score >= 8) {
    return {
      pill: 'bg-[#E6F4F1] text-[#095244] ring-[#0D6E5B]/25',
      bar: 'bg-[#0D6E5B]',
    };
  }
  if (score >= 5) {
    return {
      pill: 'bg-amber-50 text-amber-900 ring-amber-200',
      bar: 'bg-amber-500',
    };
  }
  return {
    pill: 'bg-stone-100 text-stone-700 ring-stone-200',
    bar: 'bg-stone-400',
  };
}

function AiProgressCard({
  title,
  subtitle,
  steps,
}: {
  title: string;
  subtitle: string;
  steps: readonly string[];
}) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev < steps.length - 1 ? prev + 1 : prev));
    }, 6500);
    return () => clearInterval(interval);
  }, [steps.length]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-[#0D6E5B]/25 bg-gradient-to-br from-[#E6F4F1]/80 via-white to-amber-50/40 p-5 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D6E5B] text-white">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        </div>
        <div>
          <p className="text-sm font-bold text-stone-900">{title}</p>
          <p className="mt-0.5 text-xs text-stone-600">{subtitle}</p>
        </div>
      </div>

      <ol className="mt-4 space-y-2">
        {steps.map((stepText, idx) => {
          const isDone = idx < activeIndex;
          const isCurrent = idx === activeIndex;
          return (
            <li
              key={stepText}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-colors ${
                isCurrent
                  ? 'bg-white font-semibold text-[#095244] shadow-xs ring-1 ring-[#0D6E5B]/20'
                  : isDone
                    ? 'text-emerald-800'
                    : 'text-stone-400'
              }`}
            >
              {isDone ? (
                <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : isCurrent ? (
                <Sparkles className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full bg-stone-300" aria-hidden="true" />
              )}
              <span>{stepText}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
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

  // D19: the session opens with the page, so the server times the whole plan up to Save. If the
  // first open fails, starting the run tries again.
  const sessionRef = useRef<Promise<string> | null>(null);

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
    if (!accessToken || !groupId || sessionRef.current) return;
    const opening = openPlanSession(accessToken, groupId, 'agent').then((s) => s.id);
    opening.catch(() => {
      if (sessionRef.current === opening) sessionRef.current = null;
    });
    sessionRef.current = opening;
  }, [accessToken, groupId]);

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

  if (!group || !user || !accessToken) {
    return <DetailPageSkeleton />;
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
      sessionRef.current ??= openPlanSession(accessToken, group.id, 'agent').then((s) => s.id);
      const sessionId = await sessionRef.current.catch((err: unknown) => {
        sessionRef.current = null;
        throw err;
      });
      const result = await startPlanRun(accessToken, group.id, {
        dates: trimmedDates,
        dayStart: dayStart.trim(),
        dayEnd: dayEnd.trim(),
        start,
        sessionId,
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
    <div className="animate-fade-up space-y-7 pb-6">
      {/* Header */}
      <div>
        <Link
          href={`/groups/${group.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] transition-colors hover:text-[#095244]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại chi tiết nhóm</span>
        </Link>

        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          Lập lịch trình nhóm với AI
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

      {/* Connected 3-step Stepper */}
      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          {
            step: 1,
            title: 'Yêu cầu chuyến đi',
            hint: 'Ngày, khung giờ & điểm xuất phát',
            active: !proposal,
            done: Boolean(proposal),
          },
          {
            step: 2,
            title: 'Xác nhận 1: Chọn ứng viên',
            hint: 'Ghim hoặc loại địa điểm AI gợi ý',
            active: Boolean(proposal),
            done: false,
          },
          {
            step: 3,
            title: 'Xác nhận 2: Xem, sửa & Lưu',
            hint: 'Kiểm duyệt & chia sẻ cho cả nhóm',
            active: false,
            done: false,
          },
        ].map((item) => (
          <li
            key={item.step}
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 transition-all ${
              item.active
                ? 'border-[#0D6E5B] bg-[#E6F4F1]/75 text-[#095244] shadow-xs ring-2 ring-[#0D6E5B]/15'
                : item.done
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : 'border-stone-200/80 bg-white text-stone-500'
            }`}
          >
            <span
              className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                item.active
                  ? 'bg-[#0D6E5B] text-white'
                  : item.done
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-100 text-stone-500'
              }`}
            >
              {item.done ? <Check className="h-3.5 w-3.5 stroke-[3]" /> : item.step}
            </span>
            <div>
              <p className="text-sm font-bold">{item.title}</p>
              <p className="text-[11px] opacity-80">{item.hint}</p>
            </div>
          </li>
        ))}
      </ol>

      {!proposal ? (
        <form
          onSubmit={(e) => void handlePropose(e)}
          className="space-y-6 rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8"
        >
          {/* Dates */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-sm font-bold text-stone-900">
                <CalendarDays className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
                <span>Ngày đi chơi (1–7 ngày)</span>
              </label>
              <button
                type="button"
                disabled={dates.length >= 7}
                onClick={handleAddDate}
                className="inline-flex items-center gap-1 rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244] transition-colors hover:bg-[#0D6E5B] hover:text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Thêm ngày</span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2.5">
              {dates.map((dateValue, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="date"
                    required
                    aria-label={`Ngày đi thứ ${idx + 1}`}
                    value={dateValue}
                    onChange={(e) => handleDateChange(idx, e.target.value)}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
                  />
                  {dates.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Xóa ngày thứ ${idx + 1}`}
                      onClick={() => handleRemoveDate(idx)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 text-stone-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Day Start & End */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="dayStart"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900"
              >
                <Clock className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
                <span>Giờ bắt đầu trong ngày (HH:MM)</span>
              </label>
              <input
                id="dayStart"
                type="text"
                required
                value={dayStart}
                onChange={(e) => setDayStart(e.target.value)}
                placeholder="08:00"
                className="mt-1.5 block w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
              <p className="mt-1 text-xs text-stone-500">Giờ Việt Nam, từ 00:00 đến 23:59.</p>
            </div>

            <div>
              <label
                htmlFor="dayEnd"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900"
              >
                <Clock className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                <span>Giờ kết thúc trong ngày (HH:MM)</span>
              </label>
              <input
                id="dayEnd"
                type="text"
                required
                value={dayEnd}
                onChange={(e) => setDayEnd(e.target.value)}
                placeholder="21:00"
                className="mt-1.5 block w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 tabular-nums focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
              <p className="mt-1 text-xs text-stone-500">
                Hỗ trợ đi chơi khuya qua nửa đêm (vd <code>25:00</code> = 01:00 sáng hôm sau).
              </p>
            </div>
          </div>

          {/* Start Point */}
          <div>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <MapPin className="h-4 w-4 text-[#0D6E5B]" aria-hidden="true" />
              <span>Điểm xuất phát</span>
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setStartMode('place')}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                  startMode === 'place'
                    ? 'bg-[#0D6E5B] text-white shadow-xs'
                    : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                Chọn từ 150 địa điểm
              </button>
              <button
                type="button"
                onClick={() => setStartMode('coords')}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                  startMode === 'coords'
                    ? 'bg-[#0D6E5B] text-white shadow-xs'
                    : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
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
                className="mt-3 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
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
                  <label htmlFor="startLat" className="block text-xs font-semibold text-stone-600">
                    Vĩ độ (lat)
                  </label>
                  <input
                    id="startLat"
                    type="text"
                    value={startLat}
                    onChange={(e) => setStartLat(e.target.value)}
                    className="mt-1 block w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="startLon" className="block text-xs font-semibold text-stone-600">
                    Kinh độ (lon)
                  </label>
                  <input
                    id="startLon"
                    type="text"
                    value={startLon}
                    onChange={(e) => setStartLon(e.target.value)}
                    className="mt-1 block w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-stone-900 tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-[#0D6E5B]/20 bg-[#E6F4F1]/55 px-4 py-3.5 text-xs leading-relaxed text-stone-700">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
            <div>
              <strong className="text-stone-900">Quy trình 2 bước xác nhận:</strong> Bước 1 chỉ đề
              xuất 8–12 địa điểm ứng viên kèm điểm số và lý do để bạn duyệt (ghim hoặc loại). Lịch
              trình chỉ được AI dựng sau khi bạn xác nhận ở Bước 1, và chỉ chia sẻ cho cả nhóm khi
              bạn bấm <strong>Lưu</strong> ở Bước 2.
            </div>
          </div>

          {proposeError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {proposeError}
            </div>
          )}

          {proposing ? (
            <AiProgressCard
              title="AI đang chọn lọc & chấm điểm địa điểm ứng viên…"
              subtitle="Quá trình thường mất 15–35 giây. Hệ thống chỉ dùng dữ liệu danh mục kiểm chứng."
              steps={STAGE1_PROGRESS_STEPS}
            />
          ) : (
            <button
              type="submit"
              disabled={proposing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span>Gợi ý địa điểm ứng viên (Bước 1)</span>
            </button>
          )}
        </form>
      ) : (
        <div className="space-y-6">
          {proposal.warning && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border-2 border-red-300 bg-red-50 p-5 text-sm text-red-900"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
              <div>
                <p className="font-bold">
                  Cảnh báo giới hạn AI ({formatLimitLabelVi(proposal.warning.limit)})
                </p>
                <p className="mt-1">{proposal.warning.message}</p>
              </div>
            </div>
          )}

          {/* Suggested Day Frame with Time-of-Day Icons */}
          {proposal.frame.length > 0 && (
            <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
                <h2 className="text-base font-bold text-stone-900">Khung ngày gợi ý</h2>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {proposal.frame.map((slot, idx) => (
                  <div
                    key={`${slot.date}-${slot.timeOfDay}-${idx}`}
                    className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-[#095244]">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0D6E5B]">
                        <TimeOfDayIcon timeOfDay={slot.timeOfDay} className="h-4 w-4" />
                      </span>
                      <span className="tabular-nums">
                        {slot.date} · {formatTimeOfDayVi(slot.timeOfDay)}
                      </span>
                    </div>
                    <ul className="mt-2.5 space-y-1 text-xs text-stone-700">
                      {slot.placeIds.map((pid) => (
                        <li key={pid} className="flex items-start gap-1.5">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D6E5B]" />
                          <span className="font-medium">{placeById.get(pid)?.name ?? pid}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Candidate Selection Grid */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-stone-900">
                  Xác nhận 1: Chọn địa điểm ứng viên ({proposal.candidates.length} gợi ý)
                </h2>
                <p className="text-sm text-stone-600">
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tạo yêu cầu khác</span>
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
                    className={`flex flex-col justify-between overflow-hidden rounded-2xl border transition-all ${
                      isPinned
                        ? 'border-[#0D6E5B] bg-[#E6F4F1]/35 shadow-sm ring-2 ring-[#0D6E5B]/20'
                        : isRemoved
                          ? 'border-red-200 bg-red-50/35 opacity-65'
                          : 'border-stone-200/80 bg-white shadow-xs hover:shadow-sm'
                    }`}
                  >
                    <div className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {place && (
                            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                              <CategoryBadge category={place.category} label={place.categoryVi} />
                              <span className="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
                                {place.district}
                              </span>
                            </div>
                          )}
                          <Link
                            href={`/places/${encodeURIComponent(candidate.placeId)}`}
                            target="_blank"
                            className="inline-flex items-center gap-1.5 text-base font-bold text-stone-900 hover:text-[#0D6E5B] hover:underline"
                          >
                            <span>{place?.name ?? candidate.placeId}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                          </Link>
                          {place && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500 tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                {place.indoorOutdoor === 'indoor' ? (
                                  <Home className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Trees className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>
                                  {place.indoorOutdoor === 'indoor' ? 'Trong nhà' : 'Ngoài trời'}
                                </span>
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Ticket className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                                <span>
                                  {place.ticketPriceVnd > 0
                                    ? `Vé ${formatVnd(place.ticketPriceVnd)}`
                                    : 'Miễn phí vé'}
                                </span>
                              </span>
                            </div>
                          )}
                        </div>

                        {isPinned && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-xs font-bold text-[#B45309] ring-1 ring-amber-300">
                            <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                            <span>Đã ghim</span>
                          </span>
                        )}
                        {isRemoved && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Đã loại</span>
                          </span>
                        )}
                      </div>

                      {/* Member Scores with Color Bars */}
                      <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-3.5">
                        {candidate.scores.map((item) => {
                          const tone = scoreTone(item.score);
                          const pct = Math.min(100, Math.max(0, (item.score / 10) * 100));
                          return (
                            <div
                              key={item.member}
                              className="rounded-xl bg-[#FAF9F6] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-stone-900">
                                  {memberLabels[item.member] ?? item.member}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 tabular-nums ${tone.pill}`}
                                >
                                  {item.score}/10
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200/80">
                                <div
                                  className={`h-full rounded-full ${tone.bar}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <p className="mt-1.5 leading-relaxed text-stone-600">{item.reason}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex gap-2 border-t border-stone-100 bg-[#FAF9F6]/60 px-5 py-3.5">
                      <button
                        type="button"
                        disabled={confirming}
                        onClick={() =>
                          setSelection((prev) => togglePinOrRemoval(prev, candidate.placeId, 'pin'))
                        }
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all ${
                          isPinned
                            ? 'bg-[#0D6E5B] text-white shadow-xs hover:bg-[#095244]'
                            : 'border border-stone-300 bg-white text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1] hover:text-[#095244]'
                        }`}
                      >
                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isPinned ? 'Bỏ ghim' : 'Ghim địa điểm'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={confirming}
                        onClick={() =>
                          setSelection((prev) =>
                            togglePinOrRemoval(prev, candidate.placeId, 'remove'),
                          )
                        }
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all ${
                          isRemoved
                            ? 'bg-red-600 text-white shadow-xs hover:bg-red-700'
                            : 'border border-stone-300 bg-white text-stone-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700'
                        }`}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isRemoved ? 'Hoàn tác loại' : 'Loại bỏ'}</span>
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
              className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              <p className="font-semibold">{confirmError}</p>
              {confirmRetryable && (
                <p className="mt-1 text-xs">
                  Các lựa chọn Ghim/Loại của bạn vẫn được giữ nguyên — bạn có thể bấm nút Xác nhận
                  bên dưới để thử lại ngay.
                </p>
              )}
            </div>
          )}

          {confirming && (
            <AiProgressCard
              title="AI đang dựng lịch trình chi tiết & kiểm duyệt 15 quy tắc…"
              subtitle="Quá trình thường mất 20–45 giây (tính thời gian di chuyển OSRM, kiểm tra mưa & ngân sách)."
              steps={STAGE2_PROGRESS_STEPS}
            />
          )}

          {/* Frosted Sticky Bottom Action Bar */}
          <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#0D6E5B]/25 bg-white/95 px-5 py-4 shadow-lg backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-3 text-sm text-stone-700 tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-bold text-[#B45309]">
                <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                <span>Đã ghim: {selection.pins.length}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đã loại: {selection.removals.length}</span>
              </span>
            </div>

            <button
              type="button"
              disabled={confirming}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
            >
              {confirming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Đang dựng lịch trình nháp…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span>Xác nhận &amp; Dựng lịch trình (Bước 2)</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
