'use client';

import { CalendarDays, Clock, MapPin, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { PlaceSummary } from '../lib/places-api';
import { defaultWeekendDates, type StartPlanRunRequest, type StartPoint } from '../lib/plans-api';

const DAY_START_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_END_REGEX = /^([0-4]\d):([0-5]\d)$/;

/** The trip both modes plan: dates, hours and start (plan-runs.md §4 and §9). */
export type TripRequest = Omit<StartPlanRunRequest, 'sessionId'>;

function clockToMinutes(clock: string): number | null {
  const match = DAY_END_REGEX.exec(clock);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 47) return null;
  return h * 60 + m;
}

/**
 * The trip request form of the agent page and the manual page: it checks the fields as the API
 * does and hands a valid trip to `onSubmit`. `children` is the form's footer (notice, error,
 * submit button), and `error` an error of the caller's, shown when the form has none of its own.
 */
export function TripRequestForm({
  places,
  error,
  onSubmit,
  children,
}: {
  places: readonly PlaceSummary[];
  error: string | null;
  onSubmit: (trip: TripRequest) => void;
  children: ReactNode;
}) {
  const [dates, setDates] = useState<string[]>(() => [defaultWeekendDates()[0]]);
  const [dayStart, setDayStart] = useState('08:00');
  const [dayEnd, setDayEnd] = useState('21:00');
  const [startMode, setStartMode] = useState<'place' | 'coords'>('place');
  const [startPlaceId, setStartPlaceId] = useState('p001');
  const [startLat, setStartLat] = useState('10.7795');
  const [startLon, setStartLon] = useState('106.6920');
  const [formError, setFormError] = useState<string | null>(null);

  // p001 by default, or the catalog's first place when it has no p001.
  const chosenPlaceId = places.some((p) => p.id === startPlaceId)
    ? startPlaceId
    : (places[0]?.id ?? startPlaceId);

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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const trimmedDates = dates.map((d) => d.trim()).filter(Boolean);
    if (trimmedDates.length === 0 || new Set(trimmedDates).size !== trimmedDates.length) {
      setFormError('Vui lòng chọn từ 1 đến 7 ngày khác nhau (không trùng ngày).');
      return;
    }
    if (!DAY_START_REGEX.test(dayStart.trim())) {
      setFormError('Giờ bắt đầu phải có dạng HH:MM từ 00:00 đến 23:59.');
      return;
    }
    const startMin = clockToMinutes(dayStart.trim());
    const endMin = clockToMinutes(dayEnd.trim());
    if (startMin === null || endMin === null || endMin <= startMin) {
      setFormError(
        'Giờ kết thúc phải lớn hơn giờ bắt đầu (có thể vượt 24:00 nếu đi chơi khuya, ví dụ 25:30).',
      );
      return;
    }

    let start: StartPoint;
    if (startMode === 'place') {
      if (!chosenPlaceId) {
        setFormError('Vui lòng chọn địa điểm xuất phát.');
        return;
      }
      start = { placeId: chosenPlaceId };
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
        setFormError('Tọa độ không hợp lệ (lat từ -90..90, lon từ -180..180).');
        return;
      }
      start = { lat, lon };
    }

    onSubmit({ dates: trimmedDates, dayStart: dayStart.trim(), dayEnd: dayEnd.trim(), start });
  };

  return (
    <form
      onSubmit={handleSubmit}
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
            value={chosenPlaceId}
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

      {(formError ?? error) && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {formError ?? error}
        </div>
      )}

      {children}
    </form>
  );
}
