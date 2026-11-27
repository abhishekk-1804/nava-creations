import React from 'react';
import Link from 'next/link';
import { buildWhatsAppLink } from '@/lib/config';
import { DEFAULT_STOREFRONT_CONTENT, isSafeRelativeContentPath } from '@/lib/content-defaults';

export interface AnnouncementBarProps {
  enabled?: boolean;
  text?: string;
  linkPath?: string;
  whatsappDisplay?: string;
}

export function AnnouncementBar({
  enabled = DEFAULT_STOREFRONT_CONTENT.announcementEnabled,
  text = DEFAULT_STOREFRONT_CONTENT.announcementText,
  linkPath = DEFAULT_STOREFRONT_CONTENT.announcementLinkPath,
  whatsappDisplay = '+91 72046 28513 | +91 63612 00493',
}: AnnouncementBarProps) {
  if (!enabled || !text || text.trim() === '') {
    return null;
  }

  const whatsappUrl = buildWhatsAppLink(
    'Hello NAVA Creations Bengaluru, I would like to consult with your Bridal Concierge regarding bespoke bangles.'
  );

  const cleanLink = (linkPath || '').trim();
  const isExternalHttps =
    cleanLink.startsWith('https://') && !/[\s<>\\]/.test(cleanLink);
  const isInternalRelative = isSafeRelativeContentPath(cleanLink);

  const renderMessage = (isDuplicate: boolean) => {
    if (isInternalRelative) {
      return (
        <Link
          href={cleanLink}
          tabIndex={isDuplicate ? -1 : undefined}
          data-testid={!isDuplicate ? 'announcement-bar-link' : undefined}
          className="text-stone-100 hover:text-brand-gold underline underline-offset-2 transition-colors"
        >
          {text}
        </Link>
      );
    }
    if (isExternalHttps) {
      return (
        <a
          href={cleanLink}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={isDuplicate ? -1 : undefined}
          data-testid={!isDuplicate ? 'announcement-bar-link' : undefined}
          className="text-stone-100 hover:text-brand-gold underline underline-offset-2 transition-colors"
        >
          {text}
        </a>
      );
    }
    return <span className="text-stone-100">{text}</span>;
  };

  const renderAnnouncementSegment = (keyPrefix: string, isDuplicate = false) => (
    <div
      key={keyPrefix}
      aria-hidden={isDuplicate ? 'true' : undefined}
      className={`flex items-center gap-4 sm:gap-8 px-4 flex-shrink-0 motion-reduce:flex-shrink motion-reduce:flex-wrap motion-reduce:justify-center motion-reduce:text-center ${
        isDuplicate ? 'motion-reduce:hidden' : ''
      }`}
    >
      <span className="flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-brand-gold animate-pulse motion-reduce:animate-none flex-shrink-0" />
        <span data-testid={!isDuplicate ? 'announcement-bar-text' : undefined}>
          {renderMessage(isDuplicate)}
        </span>
      </span>

      <span className="text-brand-gold/60 select-none">&bull;</span>

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={isDuplicate ? -1 : undefined}
        className="text-brand-gold hover:text-white transition-colors underline-offset-2 hover:underline inline-flex items-center gap-1 font-semibold whitespace-nowrap"
        title="Direct WhatsApp Concierge & Studio Support"
      >
        <span>Contact &amp; WhatsApp Studio: {whatsappDisplay}</span>
      </a>

      <span className="text-brand-gold/60 select-none motion-reduce:hidden">&bull;</span>
    </div>
  );

  return (
    <aside
      aria-label="Store Announcement"
      data-testid="store-announcement-bar"
      className="bg-brand-burgundy text-brand-cream text-[11px] sm:text-xs py-2 tracking-wider font-medium border-b border-brand-gold/30 print:hidden overflow-hidden"
    >
      <div className="relative w-full overflow-hidden group">
        <div className="flex animate-marquee hover:[animation-play-state:paused] cursor-default">
          {renderAnnouncementSegment('seg-1', false)}
          {renderAnnouncementSegment('seg-2', true)}
        </div>
      </div>
    </aside>
  );
}
