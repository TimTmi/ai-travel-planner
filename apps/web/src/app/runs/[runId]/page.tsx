'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Flag,
  ScrollText,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { EmptyState } from '../../../components/ui/empty-state';
import { DetailPageSkeleton } from '../../../components/ui/skeleton';
import { ApiProblemError } from '../../../lib/api-client';
import { formatDateTimeVi } from '../../../lib/groups-api';
import { formatPlanProblemMessage, formatViolationRuleVi } from '../../../lib/plans-api';
import {
  formatReasonVi,
  getRunLog,
  grafanaTraceUrl,
  type BlockedAnswer,
  type RunLog,
} from '../../../lib/reports-api';

const STAGE_VI: Record<RunLog['stage'], string> = {
  PROPOSING: 'Đang gợi ý',
  PROPOSED: 'Chờ xác nhận 1',
  BUILDING: 'Đang dựng lịch',
  BUILT: 'Đã dựng lịch',
};

function problemText(problem: BlockedAnswer['problems'][number]): string {
  if (typeof problem === 'string') return problem;
  const where = problem.stopIndex !== undefined ? ` (điểm dừng ${problem.stopIndex + 1})` : '';
  return `${formatViolationRuleVi(problem.rule)}${where}: ${problem.detail}`;
}

// The log of one plan run (reports.md §5): what PA#3's run log holds in the database (tool calls,
// repair rounds, violations blocked, usage), the reports on the plan it built, and its trace.
export default function RunLogPage() {
  const params = useParams<{ runId: string }>();
  const runId = params.runId;
  const { user, accessToken, loading: authLoading } = useAuth();
  const [log, setLog] = useState<RunLog | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken || !runId) return;
    let active = true;
    void getRunLog(accessToken, runId)
      .then((res) => {
        if (active) setLog(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiProblemError && err.problem.status === 404
            ? 'Không tìm thấy nhật ký này, hoặc bạn không có quyền xem.'
            : formatPlanProblemMessage(err, 'Không thể tải nhật ký lượt AI.').message,
        );
      });
    return () => {
      active = false;
    };
  }, [accessToken, runId]);

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          title="Đăng nhập để xem nhật ký"
          description="Nhật ký lượt AI chỉ dành cho thành viên nhóm và quản trị viên."
        />
      </div>
    );
  }
  if (error) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState title="Không mở được nhật ký" description={error} />
      </div>
    );
  }
  if (!log) return <DetailPageSkeleton />;

  const traceUrl = grafanaTraceUrl(log.traceId);
  const warnings = Object.entries(log.warning ?? {});

  return (
    <div className="animate-fade-up mx-auto max-w-5xl space-y-6">
      <div>
        {log.planId && (
          <Link
            href={`/plans/${log.planId}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại lịch trình</span>
          </Link>
        )}
        <h1 className="mt-2 inline-flex items-center gap-2 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          <ScrollText className="h-6 w-6 text-[#0D6E5B]" aria-hidden="true" />
          <span>Nhật ký lượt AI</span>
        </h1>
        <p className="mt-1 text-xs text-stone-500">
          Bắt đầu {formatDateTimeVi(log.startedAt)} · {STAGE_VI[log.stage]}
          {log.planStatus && ` · lịch trình ${log.planStatus === 'SAVED' ? 'đã lưu' : 'bản nháp'}`}
        </p>
        <p className="mt-2 text-xs text-stone-600">
          Mã lượt: <code className="font-mono">{log.runId}</code>
          <br />
          Trace: <code className="font-mono">{log.traceId}</code>{' '}
          {traceUrl ? (
            <a
              href={traceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] hover:underline"
            >
              <span>Mở trace trên Grafana</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-stone-500">(tìm mã này trong Grafana Tempo)</span>
          )}
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Lượt gọi công cụ', `${log.toolCalls} / 12`],
          ['Vòng sửa lỗi', `${log.repairRounds} / 2`],
          ['Thời gian AI', `${(log.durationMs / 1000).toFixed(1)} s / 90 s`],
          ['Câu trả lời bị chặn', String(log.violationsBlocked.length)],
          ['Token (vào / ra)', `${log.inputTokens} / ${log.outputTokens}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold text-stone-500">{label}</p>
            <p className="mt-1 text-lg font-extrabold text-stone-900 tabular-nums">{value}</p>
          </div>
        ))}
      </section>

      {warnings.length > 0 && (
        <div role="alert" className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          {warnings.map(([stage, w]) => (
            <p key={stage} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Giai đoạn {stage === 'propose' ? 'gợi ý' : 'dựng lịch'} chạm giới hạn: {w.message}
              </span>
            </p>
          ))}
        </div>
      )}

      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <h2 className="text-lg font-bold text-stone-900">Công cụ đã gọi</h2>
        {log.toolLog.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Chưa có lượt gọi công cụ nào.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Công cụ</th>
                  <th className="py-2 pr-3">Tham số (nguyên văn)</th>
                  <th className="py-2 pr-3">Kết quả</th>
                  <th className="py-2 text-right">ms</th>
                </tr>
              </thead>
              <tbody>
                {log.toolLog.map((call) => (
                  <tr key={call.seq} className="border-t border-stone-100 align-top">
                    <td className="py-2 pr-3 tabular-nums">{call.seq}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{call.tool}</td>
                    <td className="max-w-md py-2 pr-3 font-mono text-xs break-all text-stone-700">
                      {call.args}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {call.ok ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Đúng cấu trúc
                        </span>
                      ) : (
                        <span className="inline-flex items-start gap-1 text-red-700">
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{call.error ?? 'Bị từ chối'}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums">{call.durationMs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <h2 className="inline-flex items-center gap-2 text-lg font-bold text-stone-900">
          <ShieldAlert className="h-5 w-5 text-red-600" aria-hidden="true" />
          <span>Vi phạm đã chặn</span>
        </h2>
        {log.violationsBlocked.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Không có câu trả lời nào bị chặn.</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {log.violationsBlocked.map((answer, i) => (
              <li key={i} className="rounded-xl bg-red-50/60 p-3 text-sm">
                <p className="text-xs font-semibold text-red-800">
                  Lần {i + 1} · giai đoạn {answer.stage === 'propose' ? 'gợi ý' : 'dựng lịch'}
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-800">
                  {answer.problems.map((p, j) => (
                    <li key={j}>{problemText(p)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <h2 className="inline-flex items-center gap-2 text-lg font-bold text-stone-900">
          <Flag className="h-5 w-5 text-amber-600" aria-hidden="true" />
          <span>Báo lỗi trên lượt này</span>
        </h2>
        {log.reports.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Chưa có điểm dừng nào bị báo lỗi.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {log.reports.map((r) => (
              <li key={r.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-sm">
                <p>
                  <strong>{formatReasonVi(r.reason)}</strong> · {r.placeName ?? r.placeId} ·{' '}
                  {r.date} · điểm dừng {r.stopIndex + 1} (phiên bản {r.planVersion})
                </p>
                {r.note && <p className="mt-1 whitespace-pre-line text-stone-700">{r.note}</p>}
                <p className="mt-1 text-xs text-stone-500">
                  {r.reporterLabel} · {formatDateTimeVi(r.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
