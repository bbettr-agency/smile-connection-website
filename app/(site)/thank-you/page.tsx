import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { CheckIcon, WhatsAppIcon } from "@/components/ui/Icons";
import { routes } from "@/lib/routes";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

/**
 * Post-submission bridge page for the GoHighLevel appointment form.
 * GHL redirects here after a successful submission (target: ?submitted=1).
 *
 * PRIVACY (server-side, guaranteed): if a legacy `?wa=<WhatsApp URL>` payload is
 * present (which could contain patient details), we issue a SERVER redirect to
 * `/thank-you?submitted=1` BEFORE any HTML/JS is sent to the browser. This means
 * Meta Pixel, GTM, GA4 and Vercel Analytics never load on a URL containing the
 * `wa` payload — client-side stripping alone would be too late (the base-pixel
 * PageView fires on load). The "Continue to WhatsApp" button uses the site's
 * generic, PII-free WhatsApp message.
 *
 * No Meta Pixel conversion events are fired here. The page's standard PageView
 * (fired globally) still powers the existing URL-based "Website Lead" custom
 * conversion; the previously-fired AppointmentRequest / LeadSubmitted custom
 * events were removed because Meta blocks them for this dataset.
 *
 * Hidden from search: noindex/nofollow, excluded from sitemap, unlinked.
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

export default function ThankYouPage({
  searchParams,
}: {
  searchParams: { wa?: string | string[] };
}) {
  // Guaranteed, server-side PII strip: never let a `wa` payload reach the
  // browser (and therefore analytics). Redirect happens before render.
  if (searchParams?.wa !== undefined) {
    redirect("/thank-you?submitted=1");
  }

  const waUrl = buildWhatsAppUrl();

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

          <div className="mt-8">
            <a
              href={waUrl}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-green px-7 py-3.5 text-base font-semibold text-white shadow-cta transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-green-dark focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/40 active:translate-y-0 sm:w-auto"
            >
              <WhatsAppIcon className="h-5 w-5" /> Continue to WhatsApp
            </a>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Please press send once WhatsApp opens so our team can assist you quickly.
          </p>

          <div className="mt-8 border-t border-navy-50 pt-6">
            <Link
              href={routes.home.path}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-700 transition-colors hover:text-brand-green-dark"
            >
              <span aria-hidden="true">←</span> Back to Homepage
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
