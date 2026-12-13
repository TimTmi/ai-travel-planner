export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D6E5B] to-[#095244] shadow-sm ring-1 ring-[#0D6E5B]/20">
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="h-5 w-5 text-white">
          <path
            d="M16 4.5C11.305 4.5 7.5 8.21 7.5 12.785C7.5 18.75 16 27.5 16 27.5C16 27.5 24.5 18.75 24.5 12.785C24.5 8.21 20.695 4.5 16 4.5Z"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="12.8" r="3.2" fill="#FBBF24" />
        </svg>
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="text-base font-bold tracking-tight text-stone-900">
            AI Travel Planner
          </span>
          <span className="mt-0.5 text-[10px] font-semibold tracking-wider text-[#0D6E5B] uppercase">
            Sài Gòn · Cuối tuần
          </span>
        </span>
      )}
    </span>
  );
}
