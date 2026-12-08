import { NextResponse } from "next/server";
import { site } from "@/lib/site";
import { submitLead, ATTR_KEYS } from "@/lib/ghl";

// Node runtime; always dynamic. Native appointment form → GHL (server-side).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Native appointment-form submission endpoint.
 *
 * Security/privacy:
 *  - GHL credentials are server-only (env) — never exposed to the client.
 *  - Same-origin guard + honeypot + timing + size cap + light rate limit.
 *  - Patient data is NEVER logged.
 *  - Returns success ONLY when GHL genuinely accepted the contact (no false
 *    success). Contact upsert + opportunity dedupe make retries idempotent.
 *  - Response returns only minimal, non-sensitive data (first name, preferred
 *    time) for the in-memory personalized WhatsApp message.
 */

const json = (status: number, data: Record<string, unknown>) => NextResponse.json(data, { status });

function clean(v: unknown, max = 500): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
}

// Best-effort in-memory rate limit (per instance). Not a distributed limiter —
// the honeypot + timing checks are the primary spam defence (no extra infra).
const HITS = new Map<string, number[]>();
const RL_WINDOW_MS = 60_000;
const RL_MAX = 8;
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const arr = (HITS.get(ip) || []).filter((t) => now - t < RL_WINDOW_MS);
  arr.push(now);
  HITS.set(ip, arr);
  if (HITS.size > 5000) HITS.clear(); // crude memory cap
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

  // Spam: honeypot must be empty; a human takes more than ~2s to complete 3 steps.
  if (clean(raw.company)) return json(200, { ok: true }); // silently accept bots, do nothing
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
  // Consent is mandatory for a healthcare enquiry.
  if (!whatsappConsent || !bookingRequestAck || !consent) return json(422, { ok: false, error: "consent_required" });

  // Attribution (first-touch handled server-side in submitLead).
  const attrRaw = (raw.attribution && typeof raw.attribution === "object" ? raw.attribution : {}) as Record<string, unknown>;
  const attribution: Record<string, string> = {};
  for (const k of ATTR_KEYS) {
    const v = clean(attrRaw[k], 200);
    if (v) attribution[k] = v;
  }

  let result;
  try {
    result = await submitLead({
      firstName,
      lastName,
      email,
      phone,
      service,
      whenToVisit,
      whatsappConsent,
      bookingRequestAck,
      notes,
      attribution,
      source: "Website Appointment Form",
      opportunityName: fullName,
    });
  } catch {
    return json(502, { ok: false, error: "crm_unavailable" });
  }

  if (!result.ok) return json(502, { ok: false, error: "crm_failed" });

  // Minimal, non-sensitive payload for the in-memory personalized WhatsApp step.
  return json(200, { ok: true, firstName: result.firstName || firstName, service: result.service || service, whenToVisit: result.whenToVisit || whenToVisit });
}

export async function GET() {
  return json(405, { ok: false });
}
