'use client';

import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { useAuth } from '../../components/auth-provider';

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

const AUTH_HIGHLIGHTS = [
  {
    icon: Compass,
    text: '150 địa điểm TP.HCM kiểm chứng giờ mở cửa & thực đơn',
  },
  {
    icon: ShieldCheck,
    text: 'Bảo mật quyền riêng tư: không gửi tên hay email lên AI',
  },
  {
    icon: Sparkles,
    text: 'Xác nhận 2 bước & bộ kiểm duyệt chi phí trước khi chia sẻ',
  },
] as const;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, signIn, signUp } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const nextPath = safeNextPath(searchParams.get('next'));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const result = await signIn(email.trim(), password);
        if (result.error) {
          setError(result.error);
          return;
        }
        router.push(nextPath);
      } else {
        const result = await signUp(email.trim(), password);
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.needsEmailConfirmation) {
          setNotice(
            'Đăng ký thành công. Vui lòng kiểm tra hộp thư để xác nhận email trước khi đăng nhập.',
          );
        } else {
          router.push(nextPath);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đã xảy ra lỗi khi xác thực.');
    } finally {
      setSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="animate-fade-up mx-auto max-w-md rounded-3xl border border-stone-200/80 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F4F1] text-[#0D6E5B]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-extrabold tracking-tight text-stone-900">
          Bạn đã đăng nhập
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Đang sử dụng tài khoản <span className="font-semibold text-stone-900">{user.email}</span>.
        </p>
        <button
          type="button"
          onClick={() => router.push(nextPath)}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#095244]"
        >
          <span>Tiếp tục</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="animate-fade-up mx-auto max-w-4xl overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-sm lg:grid lg:grid-cols-12">
      {/* Left Saigon Editorial Visual Panel */}
      <div className="relative flex flex-col justify-between bg-[#095244] p-6 text-white sm:p-8 lg:col-span-5">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-amber-200">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI Travel Planner · TP.HCM</span>
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
            Lên lịch cuối tuần Sài Gòn cùng hội bạn
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-emerald-100/90">
            Cà phê sáng, bảo tàng buổi trưa, ẩm thực chiều tối — khớp ngân sách từng thành viên.
          </p>

          <div className="relative mt-5 aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-white/10 shadow-md lg:aspect-[3/3.2]">
            <Image
              src="/images/auth-saigon.jpg"
              alt="Minh họa quán cà phê Sài Gòn với hai ly cà phê sữa đá, bản đồ tuyến đường và sổ tay du lịch"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 360px"
              className="object-cover"
            />
          </div>
        </div>

        <ul className="mt-6 space-y-2.5 text-xs text-emerald-50/95">
          {AUTH_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.text} className="flex items-start gap-2.5">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                <span className="leading-snug">{item.text}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-7">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            {mode === 'signin' ? 'Chào mừng trở lại' : 'Tạo tài khoản mới'}
          </h1>
          <p className="mt-1.5 text-sm text-stone-600">
            Sử dụng tài khoản để tạo nhóm, đặt hạn mức chi tiêu và lập lịch trình cùng bạn bè.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-2 rounded-xl bg-stone-100 p-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-lg py-2 transition-all ${
              mode === 'signin'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-lg py-2 transition-all ${
              mode === 'signup'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Đăng ký
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-stone-700">
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                className="block w-full rounded-xl border border-stone-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-stone-700">
              Mật khẩu
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                id="password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="block w-full rounded-xl border border-stone-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#0D6E5B] focus:ring-2 focus:ring-[#0D6E5B]/20 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="rounded-xl border border-[#0D6E5B]/25 bg-[#E6F4F1] px-4 py-3 text-sm text-[#095244]"
            >
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D6E5B] px-4 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mode === 'signup' && <UserPlus className="h-4 w-4" aria-hidden="true" />}
            <span>
              {submitting ? 'Đang xử lý…' : mode === 'signin' ? 'Đăng nhập' : 'Đăng ký tài khoản'}
            </span>
            {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl rounded-3xl border border-stone-200/80 bg-white p-8 text-sm text-stone-500">
          Đang tải trang đăng nhập…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
