import { NextResponse } from "next/server";
import { site } from "@/lib/site";
import { submitLead, ATTR_KEYS } from "@/lib/ghl";

// Node runtime; always dynamic. WhatsApp mini-form → GHL (server-side, same
// authoritative path as the appointment form: upsert + attribution + opp).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reply the browser can act on: { ok } reflects whether GHL accepted the lead.
 * Capture is best-effort — the client never blocks WhatsApp on the result and
 * fires no Meta Pixel event. No patient information is logged.
 *
 * Uses the shared lib/ghl submitLead so WhatsApp leads reliably get: contact
 * upsert (dedupe), all 8 attribution fields (first-touch preserved), the lead
 * tag and a deduped opportunity — without depending on a GHL UI workflow to map
 * fields.
 */
const reply = (ok: boolean, status = 200) => NextResponse.json({ ok }, { status });

function clean(value: unknown, max = 200): string {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const o = new URL(origin).host;
      if (o !== new URL(site.url).host && o !== request.headers.get("host")) return reply(false, 403);
    } catch {
      return reply(false, 403);
    }
  }

  let raw: Record<string, unknown>;
  try {
    const text = await request.text();
    if (!text || text.length > 8000) return reply(false);
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return reply(false);
  }
  if (!raw || typeof raw !== "object") return reply(false);

  const email = clean(raw.email, 160).toLowerCase();
  const phone = clean(raw.phone, 40);
  const name = clean(raw.name, 160);
  const first = clean(raw.first_name, 80) || name.split(/\s+/)[0] || "";
  const last = clean(raw.last_name, 80) || name.split(/\s+/).slice(1).join(" ");
  if (!email && !phone) return reply(false);

  const attribution: Record<string, string> = {};
  for (const k of ATTR_KEYS) {
    const v = clean(raw[k], 200);
    if (v) attribution[k] = v;
  }

  try {
    const result = await submitLead({
      firstName: first || "WhatsApp Enquiry",
      lastName: last,
      email: email || undefined,
      phone: phone || undefined,
      attribution,
      source: clean(raw.source, 80) || "Meta Ads / Website",
      opportunityName: name || first || "WhatsApp Enquiry",
    });
    return reply(result.ok);
  } catch {
    return reply(false);
  }
}

export async function GET() {
  return reply(false, 405);
}
