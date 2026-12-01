'use client';

import { useEffect } from 'react';
import { captureUtmFromSearch } from '@/lib/utm-attribution';

export function UtmCaptureTracker() {
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      captureUtmFromSearch(window.location.search);
    }
  }, []);

  return null;
}
