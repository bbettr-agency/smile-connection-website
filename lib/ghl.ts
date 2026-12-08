/**
 * GoHighLevel server-side client — SERVER ONLY.
 *
 * Never import this into a client component: it reads GHL_API_TOKEN and talks to
 * the GHL REST API directly. It is the single source of truth for turning a
 * website enquiry (appointment form OR WhatsApp mini-form) into GHL records:
 *   1. upsert the contact (dedupe by email/phone — never creates duplicates),
 *   2. map appointment custom fields,
 *   3. write the 8 attribution fields ONLY on first touch (never overwrite an
 *      existing contact's original acquisition attribution, never with blanks),
 *   4. apply the lead tag,
 *   5. create ONE open opportunity in the live pipeline (dedupe — skips if the
 *      contact already has an open opp there, so retries never duplicate).
 *
 * All IDs below were verified against the live Smile Connection sub-account.
 * No patient information is ever logged.
 */

const GHL_API = "https://services.leadconnectorhq.com";
const GHL_VERSION = "2021-07-28";

// Non-secret identifiers (safe as server constants). The TOKEN is the only
// secret and comes from the environment — never hard-coded, never sent to the client.
export const GHL_LOCATION_ID = "BdHEowVWeCDTFW7JzkmN";
const PIPELINE_ID = "yFWnruoe4zgJD4SdiVJX"; // "Meta Ads 21|08|2026"
const STAGE_NEW_META_LEAD = "11c0ac7c-a8e1-4aba-add3-cc2b069d5656";
const LEAD_TAG = "meta ads / website";

/** 8 attribution custom-field IDs (verified live). */
const ATTR_FIELD_IDS: Record<string, string> = {
  utm_source: "6JCb8ua236ZGhPI3SDok",
  utm_medium: "suapoOb7YJIknRiMgUQc",
  utm_campaign: "gYU7jlGr7XZq6tZxUUtd",
  utm_content: "r02etHfUr3vTGeQdSDsg",
  utm_term: "MCUF3F7fm0sIvAWaTrk3",
  campaign_id: "QSdldJ81m8LxE0girw33",
  adset_id: "ovmyjeLrIKoGxCDm07Fv",
  ad_id: "Xp1BStIUpBGFlqqY5Ata",
};

/** Appointment custom-field IDs — verified against the live GHL form
 *  "Dental Consultation Request" (P2Y5WxKuwfIy22vRECc1). */
const APPT_FIELD_IDS = {
  // "What would you like to visit us for?" (the form's service field)
  service: "cKOAJfOxFm4hxlObInYb",
  when_to_visit: "2zxPfN9huv8Ne87GC24L",
  whatsapp_consent: "8pBpKaWMq3q8KPxLVw1Z",
  booking_request_ack: "KOumWFNlLkyNPpGnVTF7",
  notes: "h9DJXuEBrX53zXb01EYj",
} as const;

export const ATTR_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "campaign_id",
  "adset_id",
  "ad_id",
] as const;

type CustomField = { id: string; value: string | string[] };

function authHeaders(): HeadersInit {
  // In production the token comes from the Vercel env var. In the sandbox the
  // egress proxy injects the real token regardless of this value, so a
  // placeholder is fine for local testing.
  const token = process.env.GHL_API_TOKEN || "proxy-injected";
  return {
    Authorization: `Bearer ${token}`,
    Version: GHL_VERSION,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

async function ghl(path: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), init.timeoutMs ?? 8000);
  try {
    const res = await fetch(`${GHL_API}${path}`, {
      ...init,
      headers: { ...authHeaders(), ...(init.headers || {}) },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON */
    }
    return { ok: res.ok, status: res.status, json } as const;
  } finally {
    clearTimeout(t);
  }
}

export type LeadInput = {
  firstName: string;
  lastName?: string;
  email?: string;
  phone?: string;
  /** Appointment fields (all optional — WhatsApp mini-form sends none). */
  service?: string;
  whenToVisit?: string;
  whatsappConsent?: string;
  bookingRequestAck?: string;
  notes?: string;
  /** Attribution (first-touch only). */
  attribution?: Partial<Record<(typeof ATTR_KEYS)[number], string>>;
  /** Source + tag metadata. */
  source?: string;
  /** Human-readable opportunity name (defaults to the contact's name). */
  opportunityName?: string;
};

export type LeadResult = {
  ok: boolean;
  contactId?: string;
  created?: boolean;
  opportunityCreated?: boolean;
  /** Minimal, non-sensitive data for the in-memory personalized WhatsApp message. */
  firstName?: string;
  service?: string;
  whenToVisit?: string;
  error?: string;
};

/** Find an existing contact by email or phone (for first-touch + opp dedupe).
 *  GHL's duplicate search AND-matches when given multiple keys, so we query by
 *  ONE key at a time (email first — the stable key — then phone). */
async function findContact(email?: string, phone?: string): Promise<{ id: string; hasAttribution: boolean } | null> {
  const lookup = async (key: "email" | "phone", val: string): Promise<string | null> => {
    const params = new URLSearchParams({ locationId: GHL_LOCATION_ID, [key]: val });
    const dup = await ghl(`/contacts/search/duplicate?${params.toString()}`, { method: "GET" });
    return (dup.json as { contact?: { id?: string } } | null)?.contact?.id || null;
  };

  let id: string | null = null;
  if (email) id = await lookup("email", email);
  if (!id && phone) id = await lookup("phone", phone);
  if (!id) return null;

  // Read the contact to check whether first-touch attribution is already set.
  const full = await ghl(`/contacts/${id}`, { method: "GET" });
  const cfs = ((full.json as { contact?: { customFields?: Array<{ id: string; value?: string }> } } | null)?.contact?.customFields) || [];
  const hasAttribution = cfs.some((c) => c.id === ATTR_FIELD_IDS.utm_source && !!c.value);
  return { id, hasAttribution };
}

function pushField(arr: CustomField[], id: string, value?: string) {
  const v = (value ?? "").toString().trim();
  if (v) arr.push({ id, value: v });
}

/** Multi-option / checkbox fields: send as an ARRAY so GHL stores the exact
 *  single option even when it contains a comma (a plain string would be split). */
function pushOption(arr: CustomField[], id: string, value?: string) {
  const v = (value ?? "").toString().trim();
  if (v) arr.push({ id, value: [v] });
}

/**
 * Submit a website enquiry to GHL: upsert contact + fields + first-touch
 * attribution + tag + (deduped) opportunity. Idempotent on retry.
 */
export async function submitLead(input: LeadInput): Promise<LeadResult> {
  const email = input.email?.trim() || undefined;
  const phone = input.phone?.trim() || undefined;
  if (!email && !phone) return { ok: false, error: "missing_identifier" };

  // 1. Existing contact? (decides first-touch attribution + opportunity dedupe)
  let existing: { id: string; hasAttribution: boolean } | null = null;
  try {
    existing = await findContact(email, phone);
  } catch {
    existing = null; // non-fatal; upsert still dedupes
  }

  // 2. Build custom fields.
  const customFields: CustomField[] = [];
  // Multi-option / checkbox fields → arrays (preserve exact option incl. commas).
  pushOption(customFields, APPT_FIELD_IDS.service, input.service);
  pushOption(customFields, APPT_FIELD_IDS.when_to_visit, input.whenToVisit);
  pushOption(customFields, APPT_FIELD_IDS.whatsapp_consent, input.whatsappConsent);
  pushOption(customFields, APPT_FIELD_IDS.booking_request_ack, input.bookingRequestAck);
  // Free-text field → string.
  pushField(customFields, APPT_FIELD_IDS.notes, input.notes);

  // Attribution: only on FIRST touch — never overwrite an existing contact's
  // original acquisition attribution, and never write blanks.
  if (!existing?.hasAttribution && input.attribution) {
    for (const k of ATTR_KEYS) pushField(customFields, ATTR_FIELD_IDS[k], input.attribution[k]);
  }

  // 3. Upsert the contact (dedupe by email/phone).
  const body: Record<string, unknown> = {
    locationId: GHL_LOCATION_ID,
    firstName: input.firstName?.trim() || undefined,
    lastName: input.lastName?.trim() || undefined,
    email,
    phone,
    source: input.source || "Website",
    tags: [LEAD_TAG],
    customFields,
  };
  const up = await ghl(`/contacts/upsert`, { method: "POST", body: JSON.stringify(body) });
  const contact = (up.json as { contact?: { id?: string }; new?: boolean } | null) || null;
  const contactId = contact?.contact?.id || existing?.id;
  if (!up.ok || !contactId) return { ok: false, error: `upsert_failed_${up.status}` };

  // 4. Opportunity (dedupe: only if no open opp already exists in this pipeline).
  let opportunityCreated = false;
  try {
    const q = new URLSearchParams({ location_id: GHL_LOCATION_ID, contact_id: contactId, pipeline_id: PIPELINE_ID, status: "open", limit: "1" });
    const existingOpp = await ghl(`/opportunities/search?${q.toString()}`, { method: "GET" });
    const opps = (existingOpp.json as { opportunities?: unknown[] } | null)?.opportunities || [];
    if (opps.length === 0) {
      const oppRes = await ghl(`/opportunities/`, {
        method: "POST",
        body: JSON.stringify({
          pipelineId: PIPELINE_ID,
          locationId: GHL_LOCATION_ID,
          pipelineStageId: STAGE_NEW_META_LEAD,
          name: input.opportunityName || `${input.firstName} ${input.lastName || ""}`.trim(),
          status: "open",
          contactId,
        }),
      });
      opportunityCreated = oppRes.ok;
    }
  } catch {
    // Opportunity creation is best-effort; the contact (source of truth) exists.
  }

  return {
    ok: true,
    contactId,
    created: Boolean(contact?.new),
    opportunityCreated,
    firstName: input.firstName?.trim() || undefined,
    service: input.service?.trim() || undefined,
    whenToVisit: input.whenToVisit?.trim() || undefined,
  };
}
