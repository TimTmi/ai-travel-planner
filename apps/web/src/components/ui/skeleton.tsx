export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-shimmer rounded-xl ${className}`} />;
}

export function PlaceCardSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Đang tải địa điểm">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
          <div className="flex gap-2">
            <SkeletonBlock className="h-5 w-24 rounded-full" />
            <SkeletonBlock className="h-5 w-16 rounded-full" />
          </div>
          <SkeletonBlock className="mt-4 h-5 w-3/4" />
          <SkeletonBlock className="mt-2 h-3.5 w-1/2" />
          <SkeletonBlock className="mt-4 h-8 w-full" />
          <div className="mt-5 flex justify-between border-t border-stone-100 pt-3">
            <SkeletonBlock className="h-4 w-28" />
            <SkeletonBlock className="h-4 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailPageSkeleton() {
  return (
    <div className="space-y-6" aria-label="Đang tải chi tiết">
      <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs">
        <div className="flex gap-2">
          <SkeletonBlock className="h-6 w-28 rounded-full" />
          <SkeletonBlock className="h-6 w-20 rounded-full" />
          <SkeletonBlock className="h-6 w-24 rounded-full" />
        </div>
        <SkeletonBlock className="mt-4 h-8 w-2/3" />
        <SkeletonBlock className="mt-3 h-14 w-full" />
        <div className="mt-5 grid gap-4 border-t border-stone-100 pt-4 sm:grid-cols-3">
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <SkeletonBlock className="h-72 w-full rounded-2xl" />
        <SkeletonBlock className="h-72 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function CardListSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2" aria-label="Đang tải danh sách">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs">
          <SkeletonBlock className="h-4 w-32" />
          <SkeletonBlock className="mt-2 h-7 w-40" />
          <SkeletonBlock className="mt-5 h-4 w-full" />
        </div>
      ))}
    </div>
  );
}
