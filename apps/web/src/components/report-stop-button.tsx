'use client';

import { CheckCircle2, Flag } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  NOTE_MAX_CODE_POINTS,
  STOP_REPORT_REASONS,
  formatReasonVi,
  formatReportProblem,
  noteLength,
  reportStop,
  type StopReportReason,
} from '../lib/reports-api';

/**
 * "Báo lỗi" on one stop of a saved plan (reports.md §3). Sent with the version the page shows, so
 * the report names the stop the person saw: if the plan changed meanwhile the API answers 412.
 * Show it only while the page has no unsaved edit, since the index must be the stored stop's.
 */
export function ReportStopButton({
  accessToken,
  planId,
  stopIndex,
  version,
  placeLabel,
}: {
  accessToken: string;
  planId: string;
  stopIndex: number;
  version: number;
  placeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<StopReportReason>('closed');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const tooLong = noteLength(note) > NOTE_MAX_CODE_POINTS;

  async function submit() {
    setSending(true);
    setError(null);
    try {
      const trimmed = note.trim();
      await reportStop(accessToken, planId, stopIndex, version, {
        reason,
        ...(trimmed ? { note: trimmed } : {}),
      });
      setSent(true);
      setOpen(false);
      setNote('');
    } catch (err: unknown) {
      setError(formatReportProblem(err));
    } finally {
      setSending(false);
    }
  }

  if (sent && !open) {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>
          Đã gửi báo lỗi.{' '}
          <Link href="/reports" className="underline hover:text-emerald-900">
            Xem danh sách
          </Link>
        </span>
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100"
      >
        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Báo lỗi</span>
      </button>
    );
  }

  const formId = `report-${planId}-${stopIndex}`;
  return (
    <form
      aria-label={`Báo lỗi điểm dừng ${stopIndex + 1}: ${placeLabel}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooLong) void submit();
      }}
      className="w-full space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm"
    >
      <fieldset>
        <legend className="mb-2 font-semibold text-stone-900">
          Điểm dừng {stopIndex + 1} có vấn đề gì?
        </legend>
        <div className="flex flex-wrap gap-2">
          {STOP_REPORT_REASONS.map((r) => (
            <label
              key={r}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
                reason === r
                  ? 'bg-amber-600 text-white ring-amber-600'
                  : 'bg-white text-stone-700 ring-stone-300 hover:ring-amber-400'
              }`}
            >
              <input
                type="radio"
                name={`${formId}-reason`}
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="sr-only"
              />
              {formatReasonVi(r)}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label
          htmlFor={`${formId}-note`}
          className="mb-1 block text-xs font-semibold text-stone-700"
        >
          Ghi chú (không bắt buộc)
        </label>
        <textarea
          id={`${formId}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
          aria-describedby={`${formId}-count`}
        />
        <p
          id={`${formId}-count`}
          className={`mt-1 text-right text-[11px] ${tooLong ? 'font-semibold text-red-700' : 'text-stone-500'}`}
        >
          {noteLength(note)}/{NOTE_MAX_CODE_POINTS}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={sending || tooLong}
          className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? 'Đang gửi…' : 'Gửi báo lỗi'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          Hủy
        </button>
      </div>
    </form>
  );
}
