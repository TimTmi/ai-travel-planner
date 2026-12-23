import { BrandLogo } from './ui/brand-logo';

// Set by next.config.ts from Vercel's build; empty in local builds.
const APP_COMMIT = process.env.NEXT_PUBLIC_APP_COMMIT ?? '';

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-stone-200/80 bg-[#F3F0E9]/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-7 text-xs text-stone-600 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <BrandLogo compact />
          <div>
            <p className="font-bold text-stone-900">AI Travel Planner</p>
            <p className="text-stone-500">
              Lịch trình &amp; kế hoạch chi tiêu cuối tuần tại TP. Hồ Chí Minh
            </p>
            <p
              className="mt-0.5 font-mono text-[11px] text-stone-500"
              title={APP_COMMIT || undefined}
            >
              Phiên bản {APP_COMMIT ? APP_COMMIT.slice(0, 7) : 'local'}
            </p>
          </div>
        </div>

        <p className="max-w-2xl leading-relaxed text-stone-600 lg:text-right">
          Nguồn dữ liệu: Bản đồ ©{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-stone-800 underline decoration-stone-400 underline-offset-2 transition-colors hover:text-[#0D6E5B] hover:decoration-[#0D6E5B]"
          >
            OpenStreetMap
          </a>{' '}
          contributors (ODbL) · Định tuyến{' '}
          <a
            href="https://project-osrm.org/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-stone-800 underline decoration-stone-400 underline-offset-2 transition-colors hover:text-[#0D6E5B] hover:decoration-[#0D6E5B]"
          >
            OSRM
          </a>{' '}
          · Hình ảnh{' '}
          <a
            href="https://commons.wikimedia.org/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-stone-800 underline decoration-stone-400 underline-offset-2 transition-colors hover:text-[#0D6E5B] hover:decoration-[#0D6E5B]"
          >
            Wikimedia Commons
          </a>{' '}
          · Thời tiết{' '}
          <a
            href="https://open-meteo.com/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-stone-800 underline decoration-stone-400 underline-offset-2 transition-colors hover:text-[#0D6E5B] hover:decoration-[#0D6E5B]"
          >
            Open-Meteo
          </a>{' '}
          (CC BY 4.0).
        </p>
      </div>
    </footer>
  );
}
