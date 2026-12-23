'use client';

import {
  Bookmark,
  Compass,
  LogIn,
  LogOut,
  Menu,
  SlidersHorizontal,
  User,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from './auth-provider';
import { BrandLogo } from './ui/brand-logo';

const NAV_LINKS = [
  { href: '/places', label: 'Địa điểm', icon: Compass },
  { href: '/my-places', label: 'Của tôi', icon: Bookmark },
  { href: '/groups', label: 'Nhóm', icon: Users },
  { href: '/profile', label: 'Hồ sơ', icon: SlidersHorizontal },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSignOut = async () => {
    setMobileOpen(false);
    await signOut();
    router.push('/');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#FAF9F6]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6 lg:gap-8">
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="rounded-xl transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#0D6E5B]/40 focus-visible:outline-none"
          >
            <BrandLogo />
          </Link>

          <nav aria-label="Điều hướng chính" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all ${
                    active
                      ? 'bg-[#E6F4F1] text-[#095244] ring-1 ring-[#0D6E5B]/20'
                      : 'text-stone-600 hover:bg-stone-200/60 hover:text-stone-900'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {loading ? (
            <span className="hidden rounded-full bg-stone-200/70 px-3 py-1.5 text-xs font-medium text-stone-500 sm:inline">
              Đang kiểm tra…
            </span>
          ) : user ? (
            <div className="hidden items-center gap-2.5 sm:flex">
              <span className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-stone-200/80 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 shadow-2xs">
                <User className="h-3.5 w-3.5 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
                <span className="truncate">{user.email}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-stone-400 hover:bg-stone-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="hidden items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#095244] sm:inline-flex"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Đăng nhập</span>
            </Link>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? 'Đóng menu' : 'Mở menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-100 md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-stone-200/80 bg-white px-4 py-4 shadow-md md:hidden">
          <nav aria-label="Điều hướng di động" className="space-y-1">
            {NAV_LINKS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                    active ? 'bg-[#E6F4F1] text-[#095244]' : 'text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-stone-100 pt-3">
            {user ? (
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-xs font-medium text-stone-600">{user.email}</span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2.5 text-sm font-semibold text-white"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Đăng nhập</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
