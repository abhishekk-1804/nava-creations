import React from 'react';
import type { Metadata } from 'next';
import { CorporateGiftingClient } from '@/components/corporate-gifting-client';
import { CatalogService } from '@/lib/catalog-service';
import { SettingsService } from '@/lib/settings-service';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Corporate, Wedding & Event Gifting | NAVA Creations Bengaluru',
  description:
    'Order handcrafted return gift bangles, silk-thread sets, and custom saree-matched gifting boxes from 10+ sets. Bengaluru atelier dispatch across India.',
};

export default async function CorporateGiftingPage() {
  const [catalogResult, settings] = await Promise.all([
    CatalogService.getPublishedProducts({ limit: 4, page: 1 }),
    SettingsService.getSettings(),
  ]);

  return (
    <CorporateGiftingClient
      featuredProducts={catalogResult.items}
      bankTransferThresholdPaise={settings.bankTransferThresholdPaise}
    />
  );
}
