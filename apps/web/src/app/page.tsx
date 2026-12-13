import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Heart,
  MapPin,
  ShieldCheck,
  Sparkles,
  Users,
  Utensils,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';

const STATS = [
  {
    value: '150',
    label: 'Địa điểm kiểm chứng',
    detail: 'Giờ mở cửa & nghỉ trưa thực tế',
    icon: MapPin,
    accent: 'bg-[#E6F4F1] text-[#0D6E5B]',
  },
  {
    value: '20',
    label: 'Quận TP.HCM',
    detail: 'Tính thời gian xe máy theo OSRM',
    icon: Compass,
    accent: 'bg-amber-50 text-amber-700',
  },
  {
    value: '602',
    label: 'Món & vé có giá thật',
    detail: 'Tổng chi phí do máy chủ tính',
    icon: Utensils,
    accent: 'bg-orange-50 text-orange-700',
  },
  {
    value: '2 bước',
    label: 'Xác nhận minh bạch',
    detail: 'Kiểm duyệt trước khi chia sẻ nhóm',
    icon: ShieldCheck,
    accent: 'bg-emerald-50 text-emerald-700',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Tạo nhóm & chọn sở thích',
    description:
      'Mời bạn bè bằng đường dẫn riêng, đặt tổng ngân sách nhóm và tự chọn hạn mức chi tiêu cùng 17 thẻ sở thích du lịch.',
    icon: Users,
    badgeClass: 'bg-[#E6F4F1] text-[#095244] ring-[#0D6E5B]/20',
  },
  {
    step: '02',
    title: 'AI gợi ý & ghim địa điểm',
    description:
      'Bước 1 chọn khung ngày và chấm điểm 0–10 từng địa điểm theo sở thích cả nhóm. Bạn ghim điểm muốn giữ hoặc loại bỏ trước khi dựng lịch.',
    icon: Sparkles,
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  {
    step: '03',
    title: 'Chỉnh tay, kiểm duyệt & chia sẻ',
    description:
      'Bước 2 dựng lịch theo giờ kèm thực đơn và dự báo mưa. Chỉnh tay tự do, bộ kiểm duyệt 15 quy tắc xác nhận hợp lệ trước khi chia sẻ cho cả nhóm.',
    icon: CheckCircle2,
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  },
] as const;

const FEATURES = [
  {
    title: 'Khám phá 150 địa điểm TP.HCM',
    description:
      'Lọc theo loại hình, quận, khung giờ mở cửa thực tế (kể cả nghỉ trưa và mở qua nửa đêm) và mức giá kèm thực đơn chi tiết.',
    href: '/places',
    cta: 'Tìm địa điểm',
    icon: Compass,
    iconBg: 'bg-[#E6F4F1] text-[#0D6E5B]',
  },
  {
    title: 'Nhóm đi chơi & Hạn mức chi tiêu',
    description:
      'Tạo nhóm, mời bạn bè qua đường dẫn riêng, đặt tổng ngân sách nhóm và tự quản lý hạn mức chi tiêu của chính mình.',
    href: '/groups',
    cta: 'Quản lý nhóm',
    icon: Users,
    iconBg: 'bg-amber-50 text-amber-700',
  },
  {
    title: 'Hồ sơ sở thích cá nhân',
    description:
      'Chọn các sở thích du lịch để AI gợi ý lịch trình phù hợp cho cả nhóm mà không bao giờ gửi tên hay email lên mô hình.',
    href: '/profile',
    cta: 'Cập nhật hồ sơ',
    icon: Heart,
    iconBg: 'bg-rose-50 text-rose-700',
  },
] as const;

export default function HomePage() {
  return (
    <div className="animate-fade-up space-y-12">
      {/* Editorial Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-stone-200/80 bg-gradient-to-br from-white via-[#FAF9F6] to-[#E6F4F1]/60 p-6 shadow-sm sm:p-10 lg:p-12">
        <div
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[#0D6E5B]/8 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-amber-400/12 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#0D6E5B]/20 bg-[#E6F4F1] px-3.5 py-1 text-xs font-semibold text-[#095244]">
              <Sparkles className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
              <span>TP. Hồ Chí Minh · Lập lịch cuối tuần cho nhóm bạn</span>
            </span>

            <h1 className="mt-4 text-3xl leading-[1.15] font-extrabold tracking-tight text-stone-900 sm:text-4xl lg:text-[2.75rem]">
              Lập lịch trình &amp; ngân sách đi chơi Sài Gòn{' '}
              <span className="text-[#0D6E5B]">chỉn chu đến từng khung giờ</span>
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-stone-600">
              AI Travel Planner xây dựng lịch trình theo giờ từ 150 địa điểm đã kiểm chứng giờ mở
              cửa, giá vé và thời gian di chuyển xe máy. Mọi lịch trình đều đi qua hai bước xác nhận
              và bộ kiểm duyệt ở máy chủ trước khi chia sẻ cho cả nhóm.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/places"
                className="inline-flex items-center gap-2 rounded-xl bg-[#0D6E5B] px-5 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:-translate-y-0.5 hover:bg-[#095244] hover:shadow-md"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>Xem danh sách địa điểm</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/groups"
                className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#0D6E5B]/40 hover:bg-[#E6F4F1]/40 hover:text-[#095244]"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>Tạo hoặc vào nhóm</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="relative overflow-hidden rounded-2xl border border-stone-200/80 bg-white p-2 shadow-md">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#FAF9F6]">
                <Image
                  src="/images/hero-saigon.jpg"
                  alt="Minh họa hành trình cuối tuần TP. Hồ Chí Minh với Bưu điện Thành phố, Nhà hát Lớn, xe máy và cà phê sữa đá"
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 440px"
                  className="object-cover"
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800">
                  <MapPin className="h-3.5 w-3.5 text-[#0D6E5B]" aria-hidden="true" />
                  <span>Bưu điện · Nhà hát · Cà phê Sài Gòn</span>
                </span>
                <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-semibold text-[#B45309] tabular-nums">
                  150 điểm kiểm chứng
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Metrics Strip */}
      <section aria-label="Thông số nổi bật" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STATS.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="flex items-start gap-3.5 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md"
            >
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${stat.accent}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-2xl font-extrabold tracking-tight text-stone-900 tabular-nums">
                  {stat.value}
                </p>
                <p className="text-sm font-semibold text-stone-800">{stat.label}</p>
                <p className="mt-0.5 text-xs text-stone-500">{stat.detail}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* How it works — 3 Steps */}
      <section className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[#0D6E5B] uppercase">
              Quy trình 2 lần xác nhận
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-stone-900">
              Cách hoạt động trong 3 bước
            </h2>
          </div>
          <Link
            href="/groups"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] hover:text-[#095244]"
          >
            <span>Bắt đầu lập lịch ngay</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="relative flex flex-col rounded-2xl border border-stone-200/80 bg-[#FAF9F6]/70 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 tabular-nums ${item.badgeClass}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Bước {item.step}</span>
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-stone-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">{item.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Quick Explore Feature Cards */}
      <section className="grid gap-5 sm:grid-cols-3">
        {FEATURES.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-white p-6 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#0D6E5B]/40 hover:shadow-md"
            >
              <div>
                <div
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${item.iconBg}`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="mt-4 text-lg font-bold text-stone-900 group-hover:text-[#0D6E5B]">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">{item.description}</p>
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D6E5B] group-hover:text-[#095244]">
                <span>{item.cta}</span>
                <ArrowRight
                  className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
