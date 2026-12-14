"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { WhatsAppIcon } from "@/components/ui/Icons";
import { buttonClasses } from "@/components/ui/Button";
import { buildWhatsAppUrl, captureUtms, getStoredUtms } from "@/lib/whatsapp";
import {
  WA_ENQUIRY_PARAM,
  WA_ENQUIRY_VALUE,
  isMetaPixelLoaded,
  setPiiFormOpen,
} from "@/components/analytics/MetaPixel";

const SCROLL_KEY = "sc_wa_scroll";

type Ctx = { open: () => void };
const WhatsAppLeadContext = createContext<Ctx | null>(null);

export function useWhatsAppLead(): Ctx {
  const ctx = useContext(WhatsAppLeadContext);
  // No-op fallback so a CTA never throws if used outside the provider.
  return ctx ?? { open: () => {} };
}

const inputCls =
  "w-full rounded-xl border border-navy-100 bg-white px-4 py-3 text-base text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-brand-green focus:ring-4 focus:ring-brand-green/20";

function buildLeadPayload(name: string, email: string, phone: string) {
  if (!name && !email && !phone) return null; // nothing worth sending
  const [first, ...rest] = name.trim().split(/\s+/).filter(Boolean);
  return {
    first_name: first ?? "",
    last_name: rest.join(" "),
    name: name.trim(),
    email: email.trim(),
    phone: phone.trim(),
    source: "Meta Ads / Website",
    tag: "Meta Ads - WhatsApp Lead",
    page: window.location.href,
    ...getStoredUtms(),
  };
}

/**
 * Best-effort first-party lead capture to our own endpoint (→ GHL webhook).
 * `keepalive` lets the request continue during navigation/unload so we can open
 * WhatsApp immediately without waiting. Never throws. No Meta Pixel event is
 * fired from this flow — Meta blocks custom events for this dataset, so the only
 * tracking here is the internal GHL capture.
 */
function postLead(payload: Record<string, string>): void {
  try {
    void fetch("/api/whatsapp-lead", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore — WhatsApp must never be blocked by capture */
  }
}

export function WhatsAppLeadProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => captureUtms(), []);
  useEffect(() => setPiiFormOpen(isOpen), [isOpen]);

  // Arrived via a pixel-free reload (see `open`): drop the flag from the URL,
  // restore the scroll position and show the form.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(WA_ENQUIRY_PARAM) !== WA_ENQUIRY_VALUE) return;
    setPiiFormOpen(true);
    url.searchParams.delete(WA_ENQUIRY_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    try {
      const y = Number(sessionStorage.getItem(SCROLL_KEY));
      sessionStorage.removeItem(SCROLL_KEY);
      if (y > 0) window.scrollTo(0, y);
    } catch {
      /* storage unavailable — stay at the top */
    }
    setIsOpen(true);
  }, []);

  // Personal details must never be typed into a page where the Meta Pixel has
  // loaded. If it has (general pages only), reload the same page without the
  // pixel and open the form there; otherwise open it in place.
  const open = useCallback(() => {
    if (!isMetaPixelLoaded()) {
      setPiiFormOpen(true);
      setIsOpen(true);
      return;
    }
    try {
      sessionStorage.setItem(SCROLL_KEY, String(Math.round(window.scrollY)));
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href);
    url.searchParams.set(WA_ENQUIRY_PARAM, WA_ENQUIRY_VALUE);
    window.location.assign(url.toString());
  }, []);
  const close = useCallback(() => setIsOpen(false), []);

  // Focus first field + lock scroll + Escape to close while open.
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => firstFieldRef.current?.focus(), 50);
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, close]);

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    const waUrl = buildWhatsAppUrl();

    // First-party lead capture to GHL only (best-effort, keepalive). No Meta
    // event: Lead/Contact are restricted for this healthcare dataset.
    const payload = buildLeadPayload(name, email, phone);
    if (payload) postLead(payload);

    // Open WhatsApp immediately (same tab — most reliable in Meta/IG in-app
    // browsers). Never blocked by capture.
    setIsOpen(false);
    window.location.href = waUrl;
  };

  return (
    <WhatsAppLeadContext.Provider value={{ open }}>
      {children}

      {isOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-navy-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-lead-title"
          onClick={close}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-soft sm:rounded-3xl sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-green-light text-brand-green-dark">
                  <WhatsAppIcon className="h-5 w-5" />
                </span>
                <h2 id="wa-lead-title" className="text-lg font-bold text-navy-900">
                  Chat on WhatsApp
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="-mr-1 -mt-1 flex h-9 w-9 items-center justify-center rounded-full text-navy-500 hover:bg-navy-50"
              >
                ✕
              </button>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Leave your details so our team can assist you faster, then continue to WhatsApp.
            </p>

            <form onSubmit={handleContinue} className="mt-5 flex flex-col gap-3">
              <div>
                <label htmlFor="wa-name" className="sr-only">
                  Name
                </label>
                <input
                  ref={firstFieldRef}
                  id="wa-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="wa-email" className="sr-only">
                  Email
                </label>
                <input
                  id="wa-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="wa-phone" className="sr-only">
                  Phone number
                </label>
                <input
                  id="wa-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="Phone number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputCls}
                />
              </div>

              <button type="submit" className={buttonClasses("primary", "lg", "mt-1 w-full")}>
                <WhatsAppIcon className="h-5 w-5" /> Continue to WhatsApp
              </button>
            </form>
          </div>
        </div>
      )}
    </WhatsAppLeadContext.Provider>
  );
}
