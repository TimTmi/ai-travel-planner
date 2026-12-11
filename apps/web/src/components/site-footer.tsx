export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="font-medium text-slate-700">
          AI Travel Planner · Lịch trình cuối tuần tại TP.HCM
        </p>
        <p className="leading-relaxed">
          Nguồn dữ liệu: Bản đồ ©{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-teal-700"
          >
            OpenStreetMap
          </a>{' '}
          contributors (ODbL) · Định tuyến{' '}
          <a
            href="https://project-osrm.org/"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-teal-700"
          >
            OSRM
          </a>{' '}
          · Hình ảnh{' '}
          <a
            href="https://commons.wikimedia.org/"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-teal-700"
          >
            Wikimedia Commons
          </a>{' '}
          · Thời tiết{' '}
          <a
            href="https://open-meteo.com/"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-teal-700"
          >
            Open-Meteo
          </a>{' '}
          (CC BY 4.0).
        </p>
      </div>
    </footer>
  );
}
