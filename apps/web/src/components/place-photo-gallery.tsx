'use client';

import { Camera, ChevronLeft, ChevronRight, ExternalLink, Maximize2, X } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import type { PlaceImage } from '../lib/places-api';
import { getCategoryVisual } from './ui/category-visuals';

interface PlacePhotoGalleryProps {
  placeName: string;
  category: string;
  categoryVi: string;
  district: string;
  images: PlaceImage[];
}

export function PlacePhotoGallery({
  placeName,
  category,
  categoryVi,
  district,
  images,
}: PlacePhotoGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const visibleImages = images.filter((img) => !failedUrls[img.url]);
  const safeIndex =
    visibleImages.length === 0 ? 0 : Math.min(selectedIndex, visibleImages.length - 1);
  const activeImage = visibleImages[safeIndex] ?? null;

  useEffect(() => {
    if (!lightboxOpen || visibleImages.length === 0) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxOpen(false);
      } else if (event.key === 'ArrowRight') {
        setSelectedIndex((prev) => (prev + 1) % visibleImages.length);
      } else if (event.key === 'ArrowLeft') {
        setSelectedIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, visibleImages.length]);

  const { icon: CategoryIcon, badgeClass, accentBar } = getCategoryVisual(category);

  if (!activeImage) {
    return (
      <section
        aria-label="Hình ảnh địa điểm"
        className="overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-xs"
      >
        <div className="relative overflow-hidden bg-gradient-to-br from-[#FAF9F6] via-[#E6F4F1]/50 to-amber-50/70 px-6 py-8 sm:px-8 sm:py-10">
          <div className={`absolute inset-x-0 top-0 h-1.5 ${accentBar}`} aria-hidden="true" />
          <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
            <div
              className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl shadow-xs ring-1 ${badgeClass}`}
            >
              <CategoryIcon className="h-8 w-8" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-stone-600">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-0.5 ring-1 ring-stone-200/80">
                  <Camera className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
                  <span>Ảnh đại diện theo loại hình</span>
                </span>
                <span className="rounded-full bg-white/90 px-2.5 py-0.5 ring-1 ring-stone-200/80">
                  {categoryVi} · {district}
                </span>
              </div>
              <p className="text-sm font-semibold text-stone-900">
                {placeName} hiện chưa có ảnh giấy phép mở trên Wikimedia Commons.
              </p>
              <p className="max-w-2xl text-xs leading-relaxed text-stone-600">
                Để tôn trọng bản quyền và tính trung thực dữ liệu, ứng dụng chỉ hiển thị ảnh có giấy
                phép mở rõ ràng từ bộ dữ liệu công bố và không tự tạo ảnh thay thế.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Thư viện ảnh địa điểm"
      className="overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="h-5 w-5 text-[#0D6E5B]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-stone-900">Hình ảnh địa điểm</h2>
        </div>
        <span className="rounded-full bg-[#E6F4F1] px-3 py-1 text-xs font-semibold text-[#095244] tabular-nums">
          {safeIndex + 1} / {visibleImages.length} ảnh · Wikimedia Commons
        </span>
      </div>

      {/* Main featured photo */}
      <div className="group relative mt-4 aspect-[16/9] max-h-[460px] w-full overflow-hidden rounded-2xl border border-stone-200/80 bg-stone-100">
        <Image
          src={activeImage.url}
          alt={`${placeName} — ảnh ${safeIndex + 1}`}
          fill
          unoptimized
          loading="eager"
          sizes="(max-width: 1024px) 100vw, 1080px"
          onError={() => {
            setFailedUrls((prev) => ({ ...prev, [activeImage.url]: true }));
          }}
          className="object-cover transition-transform duration-500 group-hover:scale-[1.015]"
        />

        {visibleImages.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Ảnh trước"
              onClick={() =>
                setSelectedIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length)
              }
              className="absolute top-1/2 left-3 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-stone-900/65 text-white backdrop-blur-xs transition-all hover:bg-stone-900/85 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Ảnh tiếp theo"
              onClick={() => setSelectedIndex((prev) => (prev + 1) % visibleImages.length)}
              className="absolute top-1/2 right-3 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-stone-900/65 text-white backdrop-blur-xs transition-all hover:bg-stone-900/85 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-xl bg-stone-900/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xs transition-colors hover:bg-stone-900/90"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Xem lớn</span>
        </button>
      </div>

      {/* Attribution bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/70 bg-[#FAF9F6] px-4 py-2.5 text-xs text-stone-600">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            Tác giả: <strong className="font-semibold text-stone-800">{activeImage.author}</strong>
          </span>
          <span aria-hidden="true" className="text-stone-300">
            ·
          </span>
          <span>
            Giấy phép:{' '}
            {activeImage.licenseUrl ? (
              <a
                href={activeImage.licenseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#0D6E5B] underline-offset-2 hover:underline"
              >
                {activeImage.license}
              </a>
            ) : (
              <strong className="font-semibold text-stone-800">{activeImage.license}</strong>
            )}
          </span>
        </div>

        <a
          href={activeImage.page}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[#0D6E5B] hover:text-[#095244] hover:underline"
        >
          <span>Trang gốc Wikimedia Commons</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>

      {/* Thumbnail strip */}
      {visibleImages.length > 1 && (
        <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
          {visibleImages.map((img, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={img.url}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                aria-label={`Chọn ảnh ${idx + 1}`}
                aria-pressed={isSelected}
                className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition-all ${
                  isSelected
                    ? 'border-[#0D6E5B] ring-2 ring-[#0D6E5B]/25'
                    : 'border-transparent opacity-75 hover:opacity-100'
                }`}
              >
                <Image
                  src={img.url}
                  alt={`${placeName} — hình nhỏ ${idx + 1}`}
                  fill
                  unoptimized
                  sizes="96px"
                  className="object-cover"
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Lightbox modal */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xem ảnh lớn ${placeName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/90 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-5xl flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-sm text-white">
              <span className="font-semibold">
                {placeName} ({safeIndex + 1}/{visibleImages.length})
              </span>
              <button
                type="button"
                aria-label="Đóng xem ảnh lớn"
                onClick={() => setLightboxOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-stone-900">
              <Image
                src={activeImage.url}
                alt={`${placeName} — ảnh phóng to ${safeIndex + 1}`}
                fill
                unoptimized
                sizes="100vw"
                className="object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-300">
              <span>
                © {activeImage.author} · {activeImage.license} (Wikimedia Commons)
              </span>
              <a
                href={activeImage.page}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline"
              >
                <span>Mở trên Wikimedia Commons</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
