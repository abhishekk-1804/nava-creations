'use client';

import React from 'react';

export function PrintGuideButton() {
  return (
    <button
      type="button"
      onClick={() => {
        if (typeof window !== 'undefined') {
          window.print();
        }
      }}
      className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-stone-300 text-stone-800 hover:bg-stone-50 rounded-lg text-xs font-semibold transition-all min-h-[44px]"
      title="Print Guide"
    >
      <span>Print Guide</span>
    </button>
  );
}
