import Image from 'next/image';
import type { ReactNode } from 'react';

export function EmptyState({
  title,
  description,
  action,
  compact = false,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white text-center ${
        compact ? 'px-6 py-8' : 'px-6 py-12'
      }`}
    >
      <div
        className={`relative overflow-hidden rounded-2xl bg-[#FAF9F6] ring-1 ring-stone-200/70 ${
          compact ? 'h-24 w-24' : 'h-32 w-32'
        }`}
      >
        <Image
          src="/images/empty-trip.jpg"
          alt="Minh họa bản đồ hành trình"
          fill
          sizes={compact ? '96px' : '128px'}
          className="object-cover"
        />
      </div>
      <h3 className="mt-4 text-base font-bold text-stone-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-stone-600">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
