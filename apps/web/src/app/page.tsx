import Link from 'next/link';

const FEATURES = [
  {
    title: 'Khám phá 150 địa điểm TP.HCM',
    description:
      'Lọc theo loại hình, quận, khung giờ mở cửa thực tế (kể cả nghỉ trưa và mở qua nửa đêm) và mức giá kèm thực đơn chi tiết.',
    href: '/places',
    cta: 'Tìm địa điểm',
  },
  {
    title: 'Nhóm đi chơi & Hạn mức chi tiêu',
    description:
      'Tạo nhóm, mời bạn bè qua đường dẫn riêng, đặt tổng ngân sách nhóm và tự quản lý hạn mức chi tiêu của chính mình.',
    href: '/groups',
    cta: 'Quản lý nhóm',
  },
  {
    title: 'Hồ sơ sở thích cá nhân',
    description:
      'Chọn các sở thích du lịch để AI gợi ý lịch trình phù hợp cho cả nhóm mà không bao giờ gửi tên hay email lên mô hình.',
    href: '/profile',
    cta: 'Cập nhật hồ sơ',
  },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="rounded-3xl border border-teal-100 bg-gradient-to-br from-teal-50 via-white to-slate-50 p-8 shadow-xs sm:p-10">
        <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase">
          TP. Hồ Chí Minh · Cuối tuần
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Lập lịch trình &amp; ngân sách đi chơi cuối tuần cùng nhóm bạn
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
          AI Travel Planner xây dựng lịch trình theo giờ từ 150 địa điểm đã kiểm chứng giờ mở cửa,
          giá vé và thời gian di chuyển xe máy. Mọi lịch trình đều đi qua hai bước xác nhận và bộ
          kiểm duyệt ở máy chủ trước khi chia sẻ cho cả nhóm.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/places"
            className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
          >
            Xem danh sách địa điểm
          </Link>
          <Link
            href="/groups"
            className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
          >
            Tạo hoặc vào nhóm
          </Link>
        </div>
      </section>

      <section className="grid gap-5 sm:grid-cols-3">
        {FEATURES.map((item) => (
          <div
            key={item.href}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            <div>
              <h2 className="text-lg font-bold text-slate-900">{item.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
            </div>
            <Link
              href={item.href}
              className="mt-5 inline-flex items-center text-sm font-semibold text-teal-700 hover:text-teal-800"
            >
              {item.cta} →
            </Link>
          </div>
        ))}
      </section>
    </div>
  );
}
