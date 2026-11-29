'use client';

import React, { useEffect, useState } from 'react';
import Script from 'next/script';
import {
  getAnalyticsConsentStatus,
  setAnalyticsConsentStatus,
  setConsentRequirementFlag,
} from '@/lib/analytics';
import { scheduleIdleTask } from '@/lib/idle-task';

const GA4_ID = process.env.NEXT_PUBLIC_GA4_ID?.trim() || '';
const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || '';

export function AnalyticsTracker() {
  const [consentRequired, setConsentRequired] = useState(false);
  const [consentStatus, setConsentStatus] = useState<'granted' | 'denied' | null>(null);
  const [loadedSettings, setLoadedSettings] = useState(false);

  useEffect(() => {
    let active = true;
    setConsentStatus(getAnalyticsConsentStatus());

    const cancelIdle = scheduleIdleTask(() => {
      if (!active) return;
      fetch('/api/settings', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active) return;
          const required = Boolean(data?.settings?.analyticsConsentRequired);
          setConsentRequired(required);
          setConsentRequirementFlag(required);
        })
        .catch(() => {
          if (!active) return;
          setConsentRequired(false);
          setConsentRequirementFlag(false);
        })
        .finally(() => {
          if (active) setLoadedSettings(true);
        });
    }, 600);

    const handleConsentChange = (evt: Event) => {
      const status = (evt as CustomEvent<{ status?: 'granted' | 'denied' }>).detail?.status;
      if (status === 'granted' || status === 'denied') {
        setConsentStatus(status);
      }
    };
    window.addEventListener('nava:consent-updated', handleConsentChange);
    return () => {
      active = false;
      cancelIdle();
      window.removeEventListener('nava:consent-updated', handleConsentChange);
    };
  }, []);

  const canTrack =
    consentStatus === 'granted' || (!consentRequired && consentStatus !== 'denied');

  const showBanner = loadedSettings && consentRequired && consentStatus === null;

  const handleDecision = (decision: 'granted' | 'denied') => {
    setAnalyticsConsentStatus(decision);
    setConsentStatus(decision);
  };

  return (
    <>
      {canTrack && GA4_ID && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`}
            strategy="afterInteractive"
          />
          <Script id="nava-ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;
              gtag('js', new Date());
              gtag('config', ${JSON.stringify(GA4_ID)});
            `}
          </Script>
        </>
      )}

      {canTrack && META_PIXEL_ID && (
        <Script id="nava-meta-pixel-init" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', ${JSON.stringify(META_PIXEL_ID)});
            fbq('track', 'PageView');
          `}
        </Script>
      )}

      {showBanner && (
        <div
          role="dialog"
          aria-label="Analytics cookie preference"
          data-testid="analytics-consent-banner"
          className="fixed bottom-24 left-4 right-4 sm:bottom-4 sm:left-auto sm:right-6 sm:max-w-sm z-40 bg-stone-900 text-stone-100 rounded-2xl p-4 shadow-2xl border border-brand-gold/40 space-y-3 print:hidden"
        >
          <p className="text-xs leading-relaxed text-stone-200">
            We use essential session cookies for your bag &amp; checkout, and ask before enabling optional storefront analytics. You can manage preferences anytime in our{' '}
            <a href="/policies/privacy" className="underline text-brand-lightGold hover:text-white">
              Privacy Policy
            </a>.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="consent-decline-btn"
              onClick={() => handleDecision('denied')}
              className="px-3.5 py-2 rounded-lg border border-stone-600 text-stone-200 hover:bg-stone-800 text-xs font-medium min-h-[40px]"
            >
              Essential Only
            </button>
            <button
              type="button"
              data-testid="consent-accept-btn"
              onClick={() => handleDecision('granted')}
              className="px-4 py-2 rounded-lg bg-brand-gold hover:bg-brand-lightGold text-stone-950 text-xs font-bold min-h-[40px]"
            >
              Accept Analytics
            </button>
          </div>
        </div>
      )}
    </>
  );
}
