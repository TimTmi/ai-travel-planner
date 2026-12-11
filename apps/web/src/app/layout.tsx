import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AuthProvider } from '../components/auth-provider';
import { SiteFooter } from '../components/site-footer';
import { SiteHeader } from '../components/site-header';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Travel Planner — Lịch trình cuối tuần TP.HCM',
  description:
    'Lên lịch trình và kế hoạch chi tiêu cuối tuần tại TP.HCM từ dữ liệu địa điểm đã kiểm chứng.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body className="flex min-h-screen flex-col antialiased">
        <AuthProvider>
          <SiteHeader />
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">{children}</main>
          <SiteFooter />
        </AuthProvider>
      </body>
    </html>
  );
}
