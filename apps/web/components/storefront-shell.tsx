'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { AnnouncementBar } from './announcement-bar';
import { Header } from './header';
import { Footer } from './footer';
import { CartNotificationBar } from './cart-notification-bar';
import { AnalyticsTracker } from './analytics-tracker';

const CartDrawer = dynamic(
  () => import('./cart-drawer').then((mod) => mod.CartDrawer),
  { ssr: false }
);

export function StorefrontShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith('/admin');

  if (isAdmin) {
    return <>{children}</>;
  }

  return (
    <div className="flex flex-col min-h-screen">
      <AnalyticsTracker />
      <AnnouncementBar />
      <Header />
      <CartDrawer />
      <CartNotificationBar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
