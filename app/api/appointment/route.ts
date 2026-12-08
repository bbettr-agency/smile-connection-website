import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { site } from "@/lib/site";
import { ATTR_KEYS } from "@/lib/ghl";

// Node runtime; always dynamic. Native appointment form → GHL INBOUND WEBHOOK.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Native appointment-form submission endpoint.
 *
 * Architecture: the website validates and then FORWARDS the complete submission
 * to a GHL inbound webhook. GHL workflows own all operational logic (contact
 * create/update, custom fields, first-touch attribution, tags, opportunity,
 * pipeline/stage, notifications). The website no longer creates contacts, tags
 * or opportunities itself.
 *
 * Security/privacy:
 *  - The webhook URL is server-only (GHL_APPOINTMENT_WEBHOOK_URL env) — never in
 *    frontend code, never committed.
 *  - Same-origin guard + honeypot + timing + size cap + light rate limit.
 *  - Patient data is NEVER logged.
 *  - Success is returned only when the webhook accepts the payload (2xx).
 *  - The response returns only minimal, non-sensitive data (first name, service,
 *    preferred visit time) for the in-memory personalized WhatsApp message.
 */

const json = (status: number, data: Record<string, unknown>) => NextResponse.json(data, { status });

function clean(v: unknown, max = 500): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
}

// Best-effort in-memory rate limit (per instance). Honeypot + timing are the
// primary spam defence (no extra infra).
const HITS = new Map<string, number[]>();
const RL_WINDOW_MS = 60_000;
const RL_MAX = 8;
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const arr = (HITS.get(ip) || []).filter((t) => now - t < RL_WINDOW_MS);
  arr.push(now);
  HITS.set(ip, arr);
  if (HITS.size > 5000) HITS.clear();
  return arr.length > RL_MAX;
}

export async function POST(request: Request) {
  // Same-origin guard.
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const o = new URL(origin).host;
      if (o !== new URL(site.url).host && o !== request.headers.get("host")) return json(403, { ok: false });
    } catch {
      return json(403, { ok: false });
    }
  }

  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (rateLimited(ip)) return json(429, { ok: false, error: "rate_limited" });

  let raw: Record<string, unknown>;
  try {
    const text = await request.text();
    if (!text || text.length > 16_000) return json(400, { ok: false });
    raw = JSON.parse(text);
  } catch {
    return json(400, { ok: false });
  }
  if (!raw || typeof raw !== "object") return json(400, { ok: false });

  // Spam: honeypot must be empty; a human takes more than ~2s over three steps.
  if (clean(raw.company)) return json(200, { ok: true }); // silently accept bots, forward nothing
  const elapsed = Number(raw.t);
  if (Number.isFinite(elapsed) && elapsed > 0 && elapsed < 2000) return json(200, { ok: true });

  // The live form collects a single "Full Name"; split for GHL first/last.
  const fullName = clean(raw.fullName, 120);
  const [firstName, ...rest] = fullName.split(/\s+/).filter(Boolean);
  const lastName = rest.join(" ");
  const email = clean(raw.email, 160).toLowerCase();
  const phone = clean(raw.phone, 40);
  const service = clean(raw.service, 120);
  const whenToVisit = clean(raw.whenToVisit, 80);
  const notes = clean(raw.notes, 1000);
  const whatsappConsent = clean(raw.whatsappConsent, 80);
  const bookingRequestAck = clean(raw.bookingRequestAck, 160);
  const consent = raw.consent === true || clean(raw.consent) === "true";

  // Server-side validation — matches the live form's required fields.
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const phoneOk = phone.replace(/[^\d]/g, "").length >= 7;
  if (!firstName || !emailOk || !phoneOk || !service || !whenToVisit || !notes) return json(422, { ok: false, error: "invalid" });
  if (!whatsappConsent || !bookingRequestAck || !consent) return json(422, { ok: false, error: "consent_required" });

  // Attribution (first-touch preservation is handled by the GHL workflow).
  const attribution: Record<string, string> = {};
  for (const k of ATTR_KEYS) {
    const v = clean((raw.attribution as Record<string, unknown> | undefined)?.[k], 200);
    if (v) attribution[k] = v;
  }

  // Build the exact payload the GHL workflow is mapped to (multi-select fields
  // as arrays). Patient data goes to GHL only — never to analytics or logs.
  const payload = {
    full_name: fullName,
    first_name: firstName,
    last_name: lastName,
    phone,
    email,
    service: [service],
    when_to_visit: [whenToVisit],
    whatsapp_consent: [whatsappConsent],
    notes,
    booking_request_ack: [bookingRequestAck],
    terms_accepted: consent,
    privacy_consent: consent,
    source: "Website Appointment Form",
    enquiry_type: "appointment",
    submission_id: randomUUID(),
    submitted_at: new Date().toISOString(),
    ...attribution,
  };

  const webhook = process.env.GHL_APPOINTMENT_WEBHOOK_URL;
  if (!webhook) return json(503, { ok: false, error: "not_configured" });

  // Forward to the GHL inbound webhook. Success = GHL accepted it (2xx).
  let ok = false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    ok = res.ok;
  } catch {
    ok = false;
  }

  if (!ok) return json(502, { ok: false, error: "crm_unavailable" });

  // Minimal, non-sensitive payload for the in-memory personalized WhatsApp step.
  return json(200, { ok: true, firstName, service, whenToVisit });
}

export async function GET() {
  return json(405, { ok: false });
}
