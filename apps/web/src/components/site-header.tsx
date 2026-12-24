'use client';

import {
  Bookmark,
  Compass,
  Flag,
  HeartHandshake,
  LogIn,
  LogOut,
  Menu,
  MessageSquareHeart,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getMyProfile, type UserRole } from '../lib/profile-api';
import { useAuth } from './auth-provider';
import { BrandLogo } from './ui/brand-logo';

const BASE_NAV_LINKS = [
  { href: '/places', label: 'Địa điểm', icon: Compass },
  { href: '/my-places', label: 'Của tôi', icon: Bookmark },
  { href: '/posts', label: 'Cộng đồng', icon: MessageSquareHeart },
  { href: '/companions', label: 'Đồng hành', icon: HeartHandshake },
  { href: '/groups', label: 'Nhóm', icon: Users },
  { href: '/reports', label: 'Báo lỗi', icon: Flag },
  { href: '/profile', label: 'Hồ sơ', icon: SlidersHorizontal },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, accessToken, loading, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [roleState, setRoleState] = useState<{ token: string; role: UserRole } | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    void getMyProfile(accessToken)
      .then((profile) => {
        if (!active) return;
        setRoleState({ token: accessToken, role: profile.role });
      })
      .catch(() => {
        // Non-fatal: header still renders base links.
      });

    return () => {
      active = false;
    };
  }, [accessToken]);

  const currentRole: UserRole | null =
    accessToken && roleState?.token === accessToken ? roleState.role : null;

  const navLinks =
    currentRole === 'ADMIN'
      ? [...BASE_NAV_LINKS, { href: '/admin/posts', label: 'Duyệt bài', icon: ShieldCheck }]
      : [...BASE_NAV_LINKS];

  const handleSignOut = async () => {
    setMobileOpen(false);
    await signOut();
    router.push('/');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#FAF9F6]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 xl:gap-6">
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="shrink-0 rounded-xl transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#0D6E5B]/40 focus-visible:outline-none"
          >
            <BrandLogo />
          </Link>

          <nav aria-label="Điều hướng chính" className="hidden items-center gap-0.5 lg:flex">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              const isAdminLink = href === '/admin/posts';
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2 py-2 text-[13px] font-semibold whitespace-nowrap transition-all xl:px-2.5 xl:text-sm ${
                    active
                      ? isAdminLink
                        ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-300'
                        : 'bg-[#E6F4F1] text-[#095244] ring-1 ring-[#0D6E5B]/20'
                      : isAdminLink
                        ? 'text-amber-800 hover:bg-amber-50 hover:text-amber-950'
                        : 'text-stone-600 hover:bg-stone-200/60 hover:text-stone-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {loading ? (
            <span className="hidden rounded-full bg-stone-200/70 px-3 py-1.5 text-xs font-medium text-stone-500 sm:inline">
              Đang kiểm tra…
            </span>
          ) : user ? (
            <div className="hidden items-center gap-2 sm:flex">
              <span
                title={user.email ?? undefined}
                className="inline-flex max-w-[135px] items-center gap-1.5 rounded-full border border-stone-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 shadow-2xs xl:max-w-[175px]"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-[#0D6E5B]" aria-hidden="true" />
                <span className="truncate">{user.email}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-stone-700 transition-colors hover:border-stone-400 hover:bg-stone-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="hidden items-center gap-1.5 rounded-xl bg-[#0D6E5B] px-4 py-2 text-sm font-semibold whitespace-nowrap text-white shadow-xs transition-all hover:bg-[#095244] sm:inline-flex"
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
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-100 lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-stone-200/80 bg-white px-4 py-4 shadow-md lg:hidden">
          <nav aria-label="Điều hướng di động" className="space-y-1">
            {navLinks.map(({ href, label, icon: Icon }) => {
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
