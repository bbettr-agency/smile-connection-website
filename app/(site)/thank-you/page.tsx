import type { Metadata } from "next";
import { CheckIcon } from "@/components/ui/Icons";
import { ThankYouActions } from "./ThankYouActions";

/**
 * Post-submission bridge page for the GoHighLevel appointment form.
 * GHL redirects here after a successful submission with `?submitted=1`.
 *
 * PRIVACY: this page intentionally reads NO patient data from the URL. It does
 * not accept or resolve a per-patient `wa` payload any more — the "Continue to
 * WhatsApp" button uses the site's generic WhatsApp message (see
 * ThankYouActions) so that no personal/health information is ever placed in the
 * URL where Meta Pixel / GTM / GA4 / Vercel Analytics could capture it.
 *
 * Hidden from search: noindex/nofollow, excluded from sitemap (not in the route
 * registry), and not linked from navigation.
 */
export const metadata: Metadata = {
  title: "Thank You",
  description: "Thank you for your appointment request at Smile Connection Dental Studio.",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
};

export default function ThankYouPage() {
  return (
    <section className="relative overflow-hidden bg-soft-blue">
      <div className="absolute inset-0 bg-hero-glow" aria-hidden="true" />
      <div className="container-px relative flex min-h-[80vh] items-center justify-center pt-[68px]">
        <div className="w-full max-w-xl rounded-3xl border border-navy-50 bg-white p-8 text-center shadow-card sm:p-12">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-green-light text-brand-green-dark">
            <CheckIcon className="h-8 w-8" />
          </span>

          <h1 className="mt-6 text-3xl font-bold leading-tight text-navy-900 sm:text-4xl">
            Thank you — we&apos;ve received your appointment request.
          </h1>

          <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
            To help us assist you faster, please continue to WhatsApp with your
            appointment details already prepared.
          </p>

          <ThankYouActions />
        </div>
      </div>
    </section>
  );
}
