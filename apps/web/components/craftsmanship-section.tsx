import React from 'react';
import { ShieldCheckIcon, SparklesIcon, RefreshCwIcon, TruckIcon } from './icons';

export function CraftsmanshipSection({ leadTimeDays = 4 }: { leadTimeDays?: number }) {
  return (
    <section className="bg-brand-cream py-16 sm:py-20 border-y border-brand-sand">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-2">
            Why Choose NAVA
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl font-medium text-stone-900">
            Devoted to Detail &amp; Custom Fit
          </h2>
        </div>

        {/* 4 Static, Non-Interactive Trust Pillars */}
        <div data-testid="home-trust-pillars" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
          <div className="bg-white p-8 rounded-2xl border border-stone-200/90 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-brand-ivory flex items-center justify-center text-brand-maroon mb-4 border border-brand-gold/30">
              <ShieldCheckIcon className="w-7 h-7" />
            </div>
            <h3 className="font-serif text-xl font-medium text-stone-900 mb-2">
              Handcrafted in Bengaluru
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Every bangle and Kundan kada is hand-finished by master karigars in our Bengaluru workshop using silk thread, velvet, and Jadau stonework.
            </p>
          </div>

          <div className="bg-white p-8 rounded-2xl border border-stone-200/90 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-brand-ivory flex items-center justify-center text-brand-maroon mb-4 border border-brand-gold/30">
              <RefreshCwIcon className="w-7 h-7" />
            </div>
            <h3 className="font-serif text-xl font-medium text-stone-900 mb-2">
              Free 7-Day Size Exchange
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Need a snugger or looser wrist fit across Indian sizes 2.2 to 2.10? Unworn pieces qualify for our complimentary 7-day size exchange.
            </p>
          </div>

          <div className="bg-white p-8 rounded-2xl border border-stone-200/90 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-brand-ivory flex items-center justify-center text-brand-maroon mb-4 border border-brand-gold/30">
              <SparklesIcon className="w-7 h-7" />
            </div>
            <h3 className="font-serif text-xl font-medium text-stone-900 mb-2">
              1-Micron 22K Gold Plating
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Traditional Jadau settings finished with 1-micron 22K gold plating and protective lacquer for lasting warm ceremonial lustre.
            </p>
          </div>

          <div data-testid="trust-box-timelines" className="bg-white p-8 rounded-2xl border border-stone-200/90 shadow-sm text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-brand-ivory flex items-center justify-center text-brand-maroon mb-4 border border-brand-gold/30">
              <TruckIcon className="w-7 h-7" />
            </div>
            <h3 className="font-serif text-xl font-medium text-stone-900 mb-2">
              Timelines
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Ready to dispatch in {leadTimeDays} business days from our Bengaluru atelier with insured delivery.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
