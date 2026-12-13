import { formatVnd } from '../../lib/groups-api';

export function BudgetBar({
  label,
  valueVnd,
  limitVnd,
  compact = false,
}: {
  label?: string;
  valueVnd: number;
  limitVnd: number;
  compact?: boolean;
}) {
  const ratio = limitVnd > 0 ? valueVnd / limitVnd : valueVnd > 0 ? 1.1 : 0;
  const pct = Math.min(100, Math.round(ratio * 100));
  const over = limitVnd > 0 ? valueVnd > limitVnd : valueVnd > 0;
  const near = !over && ratio >= 0.85;

  const barClass = over
    ? 'bg-red-600'
    : near
      ? 'bg-amber-500'
      : 'bg-gradient-to-r from-[#0D6E5B] to-emerald-500';

  const statusTextClass = over
    ? 'text-red-700 font-semibold'
    : near
      ? 'text-amber-800 font-semibold'
      : 'text-stone-600';

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
        {label ? <span className="font-medium text-stone-700">{label}</span> : <span />}
        <span className={statusTextClass}>
          {formatVnd(valueVnd)} / {formatVnd(limitVnd)}
          {over ? ' · Vượt mức' : ` (${Math.round(ratio * 100)}%)`}
        </span>
      </div>
      <div
        className={`w-full overflow-hidden rounded-full bg-stone-100 ring-1 ring-stone-200/70 ${
          compact ? 'h-1.5' : 'h-2'
        }`}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
