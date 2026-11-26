import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | NAVA CREATIONS Bengaluru',
  description:
    'DPDP Act 2023 data handling, cookie consent choices, retention schedule, WhatsApp opt-out, and customer data erasure rights at NAVA CREATIONS Bengaluru.',
  alternates: {
    canonical: '/policies/privacy',
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-800 py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto bg-white p-8 sm:p-12 rounded-xl shadow-sm border border-stone-200">
        <div className="border-b border-stone-200 pb-6 mb-8">
          <Link href="/" className="text-xs uppercase tracking-widest text-[#722F37] hover:text-[#996515] font-medium transition-colors">
            &larr; Return to Storefront
          </Link>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#722F37] mt-3 font-semibold">
            Privacy Policy &amp; Data Handling
          </h1>
          <p className="text-xs text-stone-500 mt-2">
            Last Updated: November 2026 &bull; NAVA CREATIONS Bengaluru &bull; Aligned with India DPDP Act 2023 Principles
          </p>
        </div>

        <div className="space-y-8 text-sm leading-relaxed text-stone-700">
          <section>
            <h2 className="font-serif text-lg text-stone-900 font-semibold mb-2">1. Data Minimization &amp; Information We Collect</h2>
            <p>
              <strong>NAVA CREATIONS</strong> collects only the details required to craft, customize, and deliver your bangle orders or corporate gifting enquiries:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>
                <strong>Customer Contact Identifiers:</strong> Name, 10-digit mobile number (delivery coordination &amp; optional WhatsApp order updates), and optional email address.
              </li>
              <li>
                <strong>Delivery Destination:</strong> Street address, city, state, and 6-digit Indian PIN code.
              </li>
              <li>
                <strong>Payment Identifiers:</strong> Customer-submitted 12-digit UPI UTR / bank transfer reference and matched verification status. We do <em>not</em> store card numbers, CVVs, net-banking passwords, or UPI PINs.
              </li>
              <li>
                <strong>Custom Saree Colour-Match Photographs:</strong> Private uploads on our Corporate &amp; Event Gifting page have camera EXIF/GPS metadata stripped on upload and are accessible only to authorized NAVA atelier designers.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-lg text-stone-900 font-semibold mb-2">2. Cookie Consent &amp; Communication Opt-Out</h2>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>
                <strong>Essential Session Cookies:</strong> Strictly necessary HttpOnly cookies (<code>nava_order_*</code>, <code>nava_customer_session</code>) protect order lookup, cart state, and account sign-in without exposing tokens in browser URLs.
              </li>
              <li>
                <strong>Optional Analytics:</strong> Storefront analytics respects your browser choice (<code>nava_analytics_consent</code>) and never records phone numbers, emails, street addresses, or UTR references.
              </li>
              <li>
                <strong>One-Click WhatsApp &amp; Message Opt-Out:</strong> Signed-in customers can pause automated WhatsApp updates anytime under{' '}
                <Link href="/account" className="text-[#722F37] font-semibold underline">
                  My Account &rarr; Profile Preferences
                </Link>
                , while keeping live tracking available on the order page.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-lg text-stone-900 font-semibold mb-2">3. Data Retention Schedule</h2>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>
                <strong>Orders &amp; Accounting Records:</strong> Retained for the studio&apos;s configured retention period (default 365 days, subject to statutory GST and accounting retention obligations).
              </li>
              <li>
                <strong>Private Saree Swatch Photographs:</strong> Automatically expired and deleted from server storage after 90 days (or the configured session/upload retention period).
              </li>
              <li>
                <strong>Temporary Login Sessions, OTPs &amp; Stock Holds:</strong> Expired sessions, verification OTPs, and uncompleted checkout reservations are swept automatically by our scheduled cleanup job.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-lg text-stone-900 font-semibold mb-2">4. Your Rights, Erasure &amp; Grievance Officer (DPDP Act 2023)</h2>
            <p>
              You may request correction or anonymization/erasure of your personal account profile and saved addresses at any time (subject to lawful tax/order ledger retention).
            </p>
            <div className="bg-stone-50 border border-stone-200 p-4 rounded-lg mt-3 text-xs space-y-1">
              <p><strong>Grievance Officer / Privacy Desk (Placeholder Pending Statutory Naming):</strong></p>
              <p>Designation: Studio Privacy &amp; Grievance Contact, NAVA CREATIONS Bengaluru</p>
              <p>Email: <span className="font-mono text-stone-900">support@navacreations.com</span></p>
              <p>Response Target: Within 7 business days of verifiable request receipt.</p>
            </div>
          </section>
        </div>

        <div className="border-t border-stone-200 pt-6 mt-10 flex flex-wrap justify-between items-center gap-4 text-xs text-stone-500">
          <Link href="/policies/terms" className="hover:text-[#722F37] transition-colors">&larr; Terms &amp; Conditions</Link>
          <Link href="/policies/shipping" className="hover:text-[#722F37] transition-colors">Shipping Policy &rarr;</Link>
        </div>
      </div>
    </div>
  );
}
