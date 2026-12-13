'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export type PageToken = number | 'ellipsis';

export function buildPageNumbers(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: PageToken[] = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

export function Pagination({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'địa điểm',
}: {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems === 0) return null;

  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);
  const tokens = buildPageNumbers(safePage, totalPages);

  return (
    <nav
      aria-label="Phân trang danh sách"
      className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white px-5 py-3.5 shadow-xs sm:flex-row"
    >
      <p className="text-xs text-stone-600 tabular-nums">
        Đang xem{' '}
        <span className="font-semibold text-stone-900">
          {startItem}–{endItem}
        </span>{' '}
        trong tổng <span className="font-semibold text-stone-900">{totalItems}</span> {itemLabel}
      </p>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 tabular-nums">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/60 hover:text-[#095244] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trước</span>
          </button>

          {tokens.map((token, idx) =>
            token === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-xs font-semibold text-stone-400"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <button
                key={token}
                type="button"
                aria-current={token === safePage ? 'page' : undefined}
                onClick={() => onPageChange(token)}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-xl px-2.5 text-xs font-semibold transition-all ${
                  token === safePage
                    ? 'bg-[#0D6E5B] text-white shadow-xs'
                    : 'border border-stone-200 bg-white text-stone-700 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/60 hover:text-[#095244]'
                }`}
              >
                {token}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/60 hover:text-[#095244] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>Sau</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
}
