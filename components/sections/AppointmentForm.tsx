"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, WhatsAppIcon, ArrowRightIcon } from "@/components/ui/Icons";
import { routes } from "@/lib/routes";
import { buildWhatsAppUrl, getStoredUtms } from "@/lib/whatsapp";

/**
 * Native, premium three-step Dental Consultation Request form.
 *
 * Replaces the old cross-origin GHL iframe embed. Submits once, server-side, to
 * /api/appointment → GHL (contact upsert + attribution + opportunity). On
 * success it transitions IN PLACE to the thank-you confirmation using only
 * in-memory state (first name + preferred time) to build the personalized
 * WhatsApp link — no URL params, no browser storage, nothing to analytics.
 */

// Option sets — must match the live GHL custom-field options exactly.
const SERVICES = ["Checkups", "Cleanings", "Fillings", "Teeth Whitening", "Other"];
const WHEN = ["As soon as possible", "Within the next 7 days", "Within the next 2 weeks", "Just enquiring for now"];
const TIMES = ["Morning", "Afternoon", "Evening", "Weekends"];
const READINESS = ["Yes", "Not Yet", "Just exploring"];
const PRICE_ACK = ["Yes, I understand", "I’d like to know more"];
const WA_CONSENT = ["Yes, I can respond on WhatsApp", "No, I prefer a phone call"];
const BOOKING_ACK_VALUE = "I understand this is a booking request, not a general enquiry";

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  serviceInterest: string;
  whenToVisit: string;
  preferredTime: string;
  bookingReadiness: string;
  priceAck: string;
  whatsappConsent: string;
  bookingRequestAck: boolean;
  privacyConsent: boolean;
  notes: string;
};

const EMPTY: FormState = {
  firstName: "", lastName: "", email: "", phone: "", serviceInterest: "", whenToVisit: "",
  preferredTime: "", bookingReadiness: "", priceAck: "", whatsappConsent: "",
  bookingRequestAck: false, privacyConsent: false, notes: "",
};

const STEPS = [
  { n: 1, label: "Your details" },
  { n: 2, label: "Your appointment" },
  { n: 3, label: "Confirmation" },
];

const inputCls =
  "w-full rounded-xl border border-navy-100 bg-white px-4 py-3 text-base text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-brand-green focus:ring-4 focus:ring-brand-green/20 aria-[invalid=true]:border-red-400 aria-[invalid=true]:focus:ring-red-200";

function emailValid(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}
function phoneValid(v: string) {
  return v.replace(/[^\d]/g, "").length >= 7;
}

/** Selectable option cards (radio semantics). */
function OptionGroup({
  legend, name, options, value, onChange, error, columns = 2,
}: {
  legend: string; name: string; options: string[]; value: string;
  onChange: (v: string) => void; error?: string; columns?: 1 | 2;
}) {
  return (
    <fieldset>
      <legend className="mb-2.5 block text-sm font-semibold text-navy-800">{legend}</legend>
      <div
        role="radiogroup"
        aria-label={legend}
        aria-invalid={Boolean(error)}
        className={`grid gap-2.5 ${columns === 2 ? "sm:grid-cols-2" : "grid-cols-1"}`}
      >
        {options.map((opt) => {
          const selected = value === opt;
          return (
            <button
              type="button"
              key={opt}
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(opt)}
              className={`group flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition
                ${selected
                  ? "border-brand-green bg-brand-green-light text-navy-900 shadow-[0_0_0_1px_rgba(55,202,55,0.6)]"
                  : "border-navy-100 bg-white text-navy-700 hover:border-brand-green/50 hover:bg-soft-blue"}`}
            >
              <span>{opt}</span>
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition
                  ${selected ? "border-brand-green bg-brand-green text-white" : "border-navy-200 text-transparent"}`}
                aria-hidden="true"
              >
                <CheckIcon className="h-3 w-3" />
              </span>
            </button>
          );
        })}
      </div>
      {error && <p className="mt-1.5 text-xs font-medium text-red-500" role="alert">{error}</p>}
    </fieldset>
  );
}

function Field({
  label, htmlFor, error, children, optional,
}: { label: string; htmlFor: string; error?: string; children: React.ReactNode; optional?: boolean }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-navy-800">
        {label} {optional && <span className="font-normal text-slate-400">(optional)</span>}
      </label>
      {children}
      {error && <p className="mt-1.5 text-xs font-medium text-red-500" role="alert">{htmlFor === "wa-ack" ? error : error}</p>}
    </div>
  );
}

export function AppointmentForm() {
  const [data, setData] = useState<FormState>(EMPTY);
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [done, setDone] = useState<null | { firstName: string; preferredTime: string; waConsented: boolean }>(null);
  const loadedAt = useRef(Date.now());
  const headingRef = useRef<HTMLHeadingElement>(null);

  const set = (patch: Partial<FormState>) => setData((d) => ({ ...d, ...patch }));

  // Move focus to the step heading on step change (a11y) — but not the first render.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
  }, [step, done]);

  function validateStep(s: number): boolean {
    const e: Record<string, string> = {};
    if (s === 1) {
      if (!data.firstName.trim()) e.firstName = "Please enter your first name.";
      if (!emailValid(data.email)) e.email = "Please enter a valid email address.";
      if (!phoneValid(data.phone)) e.phone = "Please enter a valid phone number.";
    }
    if (s === 2) {
      if (!data.serviceInterest) e.serviceInterest = "Please choose a service.";
      if (!data.whenToVisit) e.whenToVisit = "Please choose a timeframe.";
      if (!data.preferredTime) e.preferredTime = "Please choose a preferred time.";
      if (!data.bookingReadiness) e.bookingReadiness = "Please let us know.";
    }
    if (s === 3) {
      if (!data.priceAck) e.priceAck = "Please confirm.";
      if (!data.whatsappConsent) e.whatsappConsent = "Please choose a contact preference.";
      if (!data.bookingRequestAck) e.bookingRequestAck = "Please acknowledge this to continue.";
      if (!data.privacyConsent) e.privacyConsent = "Please accept to continue.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function next() {
    if (validateStep(step)) setStep((s) => Math.min(3, s + 1));
  }
  function back() {
    setSubmitError("");
    setStep((s) => Math.max(1, s - 1));
  }

  async function submit() {
    if (submitting) return; // prevent double submit
    if (!validateStep(3)) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await fetch("/api/appointment", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          firstName: data.firstName, lastName: data.lastName, email: data.email, phone: data.phone,
          serviceInterest: data.serviceInterest, whenToVisit: data.whenToVisit, preferredTime: data.preferredTime,
          bookingReadiness: data.bookingReadiness, priceAck: data.priceAck, whatsappConsent: data.whatsappConsent,
          bookingRequestAck: data.bookingRequestAck ? BOOKING_ACK_VALUE : "", privacyConsent: data.privacyConsent,
          notes: data.notes,
          attribution: getStoredUtms(),
          company: "", // honeypot (must stay empty)
          t: Date.now() - loadedAt.current,
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; firstName?: string; preferredTime?: string } | null;
      if (res.ok && json?.ok) {
        // In-memory only — never persisted, never in the URL, never to analytics.
        setDone({
          firstName: (json.firstName || data.firstName).trim(),
          preferredTime: json.preferredTime || data.preferredTime,
          waConsented: data.whatsappConsent === WA_CONSENT[0],
        });
      } else {
        setSubmitError("We couldn't submit your request just now. Please try again — your details are safe.");
      }
    } catch {
      setSubmitError("A network error occurred. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  // Personalized (consented) or generic WhatsApp link — built from in-memory state.
  const waUrl = useMemo(() => {
    if (!done) return buildWhatsAppUrl();
    if (!done.waConsented) return buildWhatsAppUrl();
    const bits = [`Hi Smile Connection, I'm ${done.firstName || "a new patient"}.`, "I've just requested a dental appointment via your website."];
    if (done.preferredTime) bits.push(`Preferred time: ${done.preferredTime}.`);
    bits.push("Please help me confirm. Thank you!");
    return buildWhatsAppUrl(bits.join(" "));
  }, [done]);

  // ---- Success / thank-you (in-flow, in-memory) ----
  if (done) {
    return (
      <div className="rounded-3xl border border-navy-50 bg-white p-8 text-center shadow-card sm:p-12 motion-safe:animate-fade-up">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-green-light text-brand-green-dark">
          <CheckIcon className="h-8 w-8" />
        </span>
        <h2 ref={headingRef} tabIndex={-1} className="mt-6 text-3xl font-bold leading-tight text-navy-900 outline-none sm:text-4xl">
          Thank you — we&apos;ve received your appointment request.
        </h2>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-slate-600 sm:text-lg">
          Please continue to WhatsApp so our team can assist you with confirming your appointment.
        </p>
        <div className="mt-8">
          {/* The DOM href carries ONLY the generic message (no patient info) so
              outbound-link / GTM / Pixel scanners can never read personalized
              data. The personalized message is built in-memory and used only on
              click. No-JS fallback opens the generic chat. */}
          <a
            href={buildWhatsAppUrl()}
            onClick={(e) => { e.preventDefault(); window.location.href = waUrl; }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-green px-7 py-3.5 text-base font-semibold text-white shadow-cta transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-green-dark focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/40 sm:w-auto"
          >
            <WhatsAppIcon className="h-5 w-5" /> Continue to WhatsApp
          </a>
        </div>
        <p className="mt-4 text-xs leading-relaxed text-slate-500">
          Please press send once WhatsApp opens so our team can assist you quickly.
        </p>
        <div className="mt-8 border-t border-navy-50 pt-6">
          <Link href={routes.home.path} className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-700 transition-colors hover:text-brand-green-dark">
            <span aria-hidden="true">←</span> Back to Homepage
          </Link>
        </div>
      </div>
    );
  }

  // ---- Form ----
  return (
    <div className="rounded-3xl border border-navy-50 bg-white p-6 shadow-card sm:p-8">
      {/* Progress */}
      <ol className="mb-8 flex items-center">
        {STEPS.map((st, i) => {
          const active = step === st.n;
          const complete = step > st.n;
          return (
            <li key={st.n} className="flex flex-1 items-center last:flex-none">
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-bold transition
                    ${complete ? "border-brand-green bg-brand-green text-white"
                      : active ? "border-navy-800 bg-navy-800 text-white"
                      : "border-navy-100 bg-white text-navy-400"}`}
                >
                  {complete ? <CheckIcon className="h-4 w-4" /> : st.n}
                </span>
                <span className={`hidden text-sm font-semibold sm:block ${active || complete ? "text-navy-800" : "text-slate-400"}`}>
                  {st.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <span className={`mx-3 h-px flex-1 ${complete ? "bg-brand-green" : "bg-navy-100"}`} aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>

      <form
        onSubmit={(e) => { e.preventDefault(); step < 3 ? next() : submit(); }}
        noValidate
        className="motion-safe:animate-fade-in"
        key={step} /* re-trigger subtle fade between steps */
      >
        {step === 1 && (
          <div className="flex flex-col gap-5">
            <div>
              <h3 ref={headingRef} tabIndex={-1} className="text-xl font-bold text-navy-900 outline-none sm:text-2xl">Let&apos;s get to know you.</h3>
              <p className="mt-1 text-sm text-slate-500">A few quick details so our team can reach you.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" htmlFor="firstName" error={errors.firstName}>
                <input id="firstName" autoComplete="given-name" className={inputCls} aria-invalid={Boolean(errors.firstName)}
                  value={data.firstName} onChange={(e) => set({ firstName: e.target.value })} />
              </Field>
              <Field label="Last name" htmlFor="lastName" optional>
                <input id="lastName" autoComplete="family-name" className={inputCls}
                  value={data.lastName} onChange={(e) => set({ lastName: e.target.value })} />
              </Field>
            </div>
            <Field label="Email" htmlFor="email" error={errors.email}>
              <input id="email" type="email" inputMode="email" autoComplete="email" className={inputCls} aria-invalid={Boolean(errors.email)}
                value={data.email} onChange={(e) => set({ email: e.target.value })} />
            </Field>
            <Field label="Phone number" htmlFor="phone" error={errors.phone}>
              <input id="phone" type="tel" inputMode="tel" autoComplete="tel" className={inputCls} aria-invalid={Boolean(errors.phone)}
                value={data.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-6">
            <div>
              <h3 ref={headingRef} tabIndex={-1} className="text-xl font-bold text-navy-900 outline-none sm:text-2xl">How can we help you?</h3>
              <p className="mt-1 text-sm text-slate-500">Tell us what you&apos;re looking for and when suits you.</p>
            </div>
            <OptionGroup legend="What would you like help with?" name="service" options={SERVICES} value={data.serviceInterest} onChange={(v) => set({ serviceInterest: v })} error={errors.serviceInterest} />
            <OptionGroup legend="When would you like to visit?" name="when" options={WHEN} value={data.whenToVisit} onChange={(v) => set({ whenToVisit: v })} error={errors.whenToVisit} />
            <OptionGroup legend="Preferred time of day" name="time" options={TIMES} value={data.preferredTime} onChange={(v) => set({ preferredTime: v })} error={errors.preferredTime} />
            <OptionGroup legend="Are you ready to book an appointment?" name="readiness" options={READINESS} value={data.bookingReadiness} onChange={(v) => set({ bookingReadiness: v })} error={errors.bookingReadiness} />
            <Field label="Anything you'd like us to know before your visit?" htmlFor="notes" optional>
              <textarea id="notes" rows={3} className={`${inputCls} resize-none`} maxLength={1000}
                value={data.notes} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-6">
            <div>
              <h3 ref={headingRef} tabIndex={-1} className="text-xl font-bold text-navy-900 outline-none sm:text-2xl">You&apos;re almost there.</h3>
              <p className="mt-1 text-sm text-slate-500">A couple of last things so we can look after you properly.</p>
            </div>
            <OptionGroup legend="Our consultation is a private, paid appointment. Are you happy to proceed?" name="price" options={PRICE_ACK} value={data.priceAck} onChange={(v) => set({ priceAck: v })} error={errors.priceAck} columns={1} />
            <OptionGroup legend="How would you like us to confirm your booking?" name="wa" options={WA_CONSENT} value={data.whatsappConsent} onChange={(v) => set({ whatsappConsent: v })} error={errors.whatsappConsent} columns={1} />

            <div className="flex flex-col gap-3 rounded-2xl border border-navy-50 bg-soft-blue p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm text-navy-800">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded border-navy-200 text-brand-green focus:ring-brand-green/30"
                  checked={data.bookingRequestAck} onChange={(e) => set({ bookingRequestAck: e.target.checked })} />
                <span>I understand this is a booking request, not a general enquiry.</span>
              </label>
              {errors.bookingRequestAck && <p className="text-xs font-medium text-red-500" role="alert">{errors.bookingRequestAck}</p>}
              <label className="flex cursor-pointer items-start gap-3 text-sm text-navy-800">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 rounded border-navy-200 text-brand-green focus:ring-brand-green/30"
                  checked={data.privacyConsent} onChange={(e) => set({ privacyConsent: e.target.checked })} />
                <span>I agree to the <Link href="/privacy-policy" className="font-semibold text-brand-green-dark underline">Privacy Policy</Link> and consent to Smile Connection contacting me about my request.</span>
              </label>
              {errors.privacyConsent && <p className="text-xs font-medium text-red-500" role="alert">{errors.privacyConsent}</p>}
            </div>

            <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500">
              <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-green" />
              Your information is kept strictly confidential and used only to arrange your appointment.
            </p>

            {submitError && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600" role="alert">{submitError}</p>
            )}
          </div>
        )}

        {/* Honeypot (hidden from humans) */}
        <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true"
          className="absolute left-[-9999px] h-0 w-0 opacity-0" value="" onChange={() => {}} />

        {/* Nav */}
        <div className="mt-8 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button type="button" onClick={back} disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-full px-5 py-3 text-sm font-semibold text-navy-700 transition hover:bg-navy-50 disabled:opacity-50">
              <span aria-hidden="true">←</span> Back
            </button>
          ) : <span />}

          {step < 3 ? (
            <button type="submit"
              className="inline-flex items-center gap-2 rounded-full bg-navy-800 px-7 py-3.5 text-base font-semibold text-white shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:bg-navy-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-navy-800/30">
              Continue <ArrowRightIcon className="h-4 w-4" />
            </button>
          ) : (
            <button type="submit" disabled={submitting}
              className="inline-flex items-center gap-2 rounded-full bg-brand-green px-8 py-3.5 text-base font-bold text-white shadow-cta transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-green-dark focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/40 disabled:cursor-not-allowed disabled:opacity-70">
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Submitting…
                </>
              ) : (
                <>Request appointment <ArrowRightIcon className="h-4 w-4" /></>
              )}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
