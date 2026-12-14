'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { AnnouncementBar, type AnnouncementBarProps } from './announcement-bar';
import { Header } from './header';
import { Footer, type StudioFooterContact } from './footer';
import { CartNotificationBar } from './cart-notification-bar';
import { AnalyticsTracker } from './analytics-tracker';
import { MobileBottomNav, shouldShowMobileBottomNav } from './mobile-bottom-nav';
import { WhatsAppIcon } from './icons';
import { buildWhatsAppLink } from '@/lib/config';

const CartDrawer = dynamic(
  () => import('./cart-drawer').then((mod) => mod.CartDrawer),
  { ssr: false }
);

export function StorefrontShell({
  children,
  announcement,
  storePaused,
  studioContact,
}: {
  children: React.ReactNode;
  announcement?: AnnouncementBarProps;
  storePaused?: { paused: boolean; message: string; resumeDate: string | null };
  studioContact?: StudioFooterContact;
}) {
  const pathname = usePathname() || '/';
  const isAdmin = pathname.startsWith('/admin');

  if (isAdmin) {
    return <>{children}</>;
  }

  const showMobileNav = shouldShowMobileBottomNav(pathname);

  return (
    <div className={`flex flex-col min-h-dvh ${showMobileNav ? 'pb-16 md:pb-0' : ''}`}>
      <AnalyticsTracker />
      {storePaused?.paused && (
        <div
          data-testid="store-paused-banner"
          role="status"
          className="bg-amber-950 text-amber-50 px-4 py-2.5 text-center text-xs sm:text-sm font-medium border-b border-amber-800"
        >
          <span>{storePaused.message}</span>
          {storePaused.resumeDate && (
            <span className="ml-2 font-semibold underline">Resuming: {storePaused.resumeDate}</span>
          )}
        </div>
      )}
      <AnnouncementBar {...announcement} />
      <Header />
      <CartDrawer />
      <CartNotificationBar />
      <main className="flex-1">{children}</main>
      <Footer studioContact={studioContact} />
      {showMobileNav && (
        <a
          href={buildWhatsAppLink(
            'Namaskara NAVA Atelier, I have a question about bangles or sizing.',
            studioContact?.whatsappDisplay
          )}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with NAVA Atelier on WhatsApp"
          data-testid="floating-whatsapp-btn"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-20 min-h-[44px] min-w-[44px] px-3.5 py-2.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white shadow-lg flex items-center gap-2 text-xs font-semibold transition-transform hover:scale-105"
        >
          <WhatsAppIcon className="w-5 h-5" />
          <span className="hidden sm:inline">Atelier WhatsApp</span>
        </a>
      )}
      <MobileBottomNav />
    </div>
  );
}
