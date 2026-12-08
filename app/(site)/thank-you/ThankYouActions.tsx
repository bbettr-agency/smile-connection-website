"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { WhatsAppIcon } from "@/components/ui/Icons";
import { routes } from "@/lib/routes";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

/**
 * Client-side actions for the /thank-you bridge page.
 *
 * PRIVACY: this page must never expose patient information to Meta Pixel, GTM,
 * GA4 or Vercel Analytics. We therefore:
 *   - Build the WhatsApp link from the site's GENERIC message (lib/whatsapp),
 *     never from a per-patient `wa` URL passed in the query string.
 *   - Immediately strip any legacy `?wa=` payload from the address bar (via
 *     history.replaceState) so it can't be read by later analytics events or
 *     copied/shared. (The GHL redirect is being moved to `?submitted=1`; until
 *     every cached form flips over, we still handle a legacy `?wa=` gracefully.)
 *
 * Behavioural event `AppointmentRequest` and the confirmation gated
 * `LeadSubmitted(method:"appointment")` are EXISTING events and are unchanged.
 * The previous standard `Contact` event has been removed (restricted).
 */
export function ThankYouActions() {
  const leadFired = useRef(false);
  // Generic, PII-free WhatsApp deep link (same as every other WhatsApp CTA).
  const waUrl = buildWhatsAppUrl();

  useEffect(() => {
    if (leadFired.current) return;

    // A genuine GHL submission redirect carries `?submitted=1` (new) or a legacy
    // `?wa=` (old, still in flight). A direct visit/reload/bookmark has neither.
    // A one-time session guard stops the same submission being counted twice.
    const params = new URLSearchParams(window.location.search);
    const genuineSubmission = params.get("submitted") === "1" || params.has("wa");

    // Scrub any legacy per-patient `wa` payload out of the visible URL so it is
    // not exposed to analytics/sharing. Keep a clean `?submitted=1` marker.
    if (params.has("wa")) {
      try {
        window.history.replaceState(null, "", `${window.location.pathname}?submitted=1`);
      } catch {
        /* history unavailable — ignore */
      }
    }

    const SESSION_KEY = "sc_lead_appt_fired";
    let alreadyCounted = false;
    try {
      alreadyCounted = window.sessionStorage.getItem(SESSION_KEY) === "1";
    } catch {
      /* storage unavailable */
    }
    const shouldFireLead = genuineSubmission && !alreadyCounted;

    const RETRY_MS = 250;
    const MAX_ATTEMPTS = 40; // ~10s ceiling, then give up
    let attempts = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const fire = () => {
      if (leadFired.current) {
        if (timer) clearInterval(timer);
        return;
      }
      if (typeof window.fbq === "function") {
        // Behavioural event (unchanged) — fires on every thank-you load.
        window.fbq("trackCustom", "AppointmentRequest");
        // Lead conversion (existing) — only a genuine, not-yet-counted submission.
        if (shouldFireLead) {
          window.fbq("trackCustom", "LeadSubmitted", { method: "appointment" });
          try {
            window.sessionStorage.setItem(SESSION_KEY, "1");
          } catch {
            /* ignore */
          }
        }
        leadFired.current = true; // only lock the guard AFTER it actually fires
        if (timer) clearInterval(timer);
        return;
      }
      attempts += 1;
      if (attempts >= MAX_ATTEMPTS && timer) clearInterval(timer);
    };

    fire(); // try immediately (fbq may already be ready)
    if (!leadFired.current) timer = setInterval(fire, RETRY_MS);

    return () => {
      if (timer) clearInterval(timer);
    };
  }, []);

  const handleContinue = () => {
    // No tracking event here (the restricted Contact event was removed). Just
    // open WhatsApp with the generic, PII-free message.
    window.location.href = waUrl;
  };

  return (
    <>
      <div className="mt-8">
        <button
          type="button"
          onClick={handleContinue}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-green px-7 py-3.5 text-base font-semibold text-white shadow-cta transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-green-dark focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/40 active:translate-y-0 sm:w-auto"
        >
          <WhatsAppIcon className="h-5 w-5" /> Continue to WhatsApp
        </button>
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
    </>
  );
}
