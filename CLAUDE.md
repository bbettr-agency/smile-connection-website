# CLAUDE.md — Smile Connection Dental Studio website

Project memory for Claude Code. Keep this current as the site evolves.

## Project
- **Client:** Smile Connection Dental Studio — a premium dental practice in Newlands, Pretoria, South Africa (est. 2009).
- **Stack:** Next.js 14 (App Router) + TypeScript + Tailwind CSS. Static-generated (`next build` → 17 routes).
- **Single source of truth:** `lib/site.ts` (business details), `lib/services.ts` (service pages), `lib/gallery.ts` (gallery), `tailwind.config.ts` (theme).
- **Agency:** Bbettr Agency (https://bbettragency.com).

## Working conventions (agreed with client)
- **Push directly to `main`.** The client explicitly authorized this; Vercel auto-deploys `main`. Only branch off if there's a build error. (Default dev branch was `claude/wonderful-wright-mA5Q5`, now superseded by the push-to-main instruction.)
- **Always run before pushing:** `npm run lint` and `npm run build` — both must pass.
- **Deployment:** push to `main` → Vercel auto-deploy. Production domain (if connected): https://smileconnection.co.za. Exact Vercel preview/prod URL only visible in the client's Vercel dashboard (no API access here).
- **GitHub:** writes go through git push over the credential proxy AND the GitHub MCP. Repo scope: `bbettr-agency/smile-connection-website`. Do not create PRs unless asked.

## Brand / content rules
- **Positioning:** general + cosmetic dentistry. **Do NOT mention** child / children's / pediatric / family / kids dentistry anywhere (copy, metadata, schema, alt text). This was deliberately stripped out.
- **Logo:** official artwork at `public/logo.png` (trimmed lockup, 562×248). Brandmark also drives `favicon-32x32.png`, `apple-touch-icon.png`, `og-image.png`. No placeholder logos.
- **Footer:** "Designed by Bbettr Agency" → https://bbettragency.com (new tab, subtle styling).
- **No invented data:** don't fabricate names, credentials, awards, or services. Team support-role names/bios are still unconfirmed placeholders.

## Image system
- **Component:** `components/ui/AppImage.tsx` wraps `next/image` (fill + aspect-ratio box, responsive `srcset`, AVIF/WebP via `next.config.js`, lazy except `priority`). `fit="contain"` for before/after composites. `ImagePlaceholder` remains only as a fallback.
- **Folders:** `public/images/{hero,team,clinic,gallery,treatments}` (each has `.gitkeep`).
- **Optimization workflow:** `sharp` is installed `--no-save` (NOT a project dependency — it's only used at asset-prep time by Claude). Resize (hero ≤1600w, portraits ≤1000w, practice ≤1300–1400w, before/after ≤1200w), `jpeg({quality:80-86, progressive, mozjpeg})`, EXIF stripped. Commit the optimized JPGs; remove oversized originals. Originals were ~100 MB total; optimized set is a few MB.
- **SEO filenames:** descriptive + location, e.g. `dr-eugene-kleynhans-dentist-newlands-pretoria.jpg`. **Alt text:** descriptive + location on every image.
- **Hero (home):** `public/images/hero/smile-connection-dental-team-hands-logo-pretoria.jpg` — clinicians forming the logo with gloved hands over a light box (priority-loaded). Client prefers conversion/trust (people, real clinic) over empty rooms.

## Team roster (as wired in `lib/site.ts`)
- **Dr Eugene Kleynhans** — Dentist. BChD (Univ. Pretoria, 1995), HPCSA registered. Has a real bio. Photo: `team/dr-eugene-kleynhans-dentist-newlands-pretoria.jpg`.
- **Elmien** — role/title **Oral Hygienist** (client-confirmed: the blonde woman with the braid). Name is "Elmien" (NOT "Dr Elmien" — she is a hygienist, not a dentist). No credentials line, empty bio. Photo: `team/smile-connection-oral-hygienist-newlands-pretoria.jpg`.
- **C. De Jager** — role/title **Receptionist** (blonde, white top). Empty bio. Photo: `team/smile-connection-receptionist-newlands-pretoria.jpg`.
- **Violet** — role/title **Dental Assistant**. Empty bio. Photo: `team/smile-connection-dental-assistant-newlands-pretoria.jpg`.
- Bios for the three support members are intentionally **empty** (`bio: ""`); `TeamSection` only renders a bio when one exists, so empty bios show nothing. Old "Bio to be confirmed by client." placeholders and the "Note for the practice…" team note were removed.
- Note: `public/images/team/staff.jpg` (surgical-cap team member, ~2 MB, unoptimized) is committed but **unused** — awaiting a decision on where to place it (or remove).

## Analytics & tracking (installed directly in code — NOT in GTM)
- **Google Tag Manager** (`GTM-PPBC33D`): in `app/layout.tsx` via `next/script` (afterInteractive) in `<head>` + noscript after `<body>`. Managed separately by another agency (Google Ads) — keep Meta OUT of GTM.
- **Meta Pixel** (`1727615574819876`) — **restricted healthcare dataset** (Meta case 40612100318404733: Lead, Contact, SubmitApplication restricted; custom events blocked). Loaded by `<MetaPixel />` (`components/analytics/MetaPixel.tsx`, mounted in `app/layout.tsx`) **only on general pages: `/`, `/about-us`, `/services`, `/gallery`** (`META_ALLOWED_PATHS`). Never on treatment pages, `/contact-us`, `/thank-you`, recruitment, privacy, 404. No noscript fallback (can't be route-limited).
  - Events: `PageView` + parameterless `ViewContent` per allowed page view — nothing else. **No Lead/Contact/custom events, no ViewContent on enquiries/completions.** `autoConfig` off, `disablePushState` on.
  - Invariant: **the pixel never shares a document with an excluded page or a personal-info input** (Meta `pdl_auto_pii` / `signals/pdl/query` concern). Once loaded, links to excluded pages become full page loads (`target="_top"` trick), back/forward to them reloads, and a reload fallback covers anything else. The WhatsApp CTA on a pixel page reloads the same page with `?enquiry=whatsapp` (pixel skipped, flag stripped, scroll restored, form opens). A document opened from an excluded same-site page (e.g. "open in new tab" from a treatment page) never loads the pixel, so no excluded URL is sent as `document.referrer` (`hasExcludedReferrer`).
  - `/preventive-dentistry` is **NOT tracked** (Dec 2026 decision): eligibility couldn't be established against official Meta policy and isn't confirmed by Meta Support. Only add a page to `META_ALLOWED_PATHS` with that confirmation. Untracked pages keep UTM attribution via GHL (`sc_utms` sessionStorage → WhatsApp/appointment payloads).
  - Do not re-add a global pixel `<Script>` in the layout or any Meta event in form/thank-you/WhatsApp flows.
- **Conversion flow (GHL form → WhatsApp):** GHL form on `/contact-us` redirects on submit to **`/thank-you?wa=<encoded-whatsapp-url>`**.
  - `app/thank-you/page.tsx` (noindex, excluded from sitemap, not in nav) reads/validates the `wa` param (`resolveWhatsAppUrl`): WhatsApp hosts only, blocks open-redirect/XSS, falls back to `https://wa.me/27794716319`. **Gotcha:** Next decodes the query once, so do NOT decode again (would turn `%0A` into real newlines that the URL parser strips → message loses line breaks). Only decode if not already absolute; return the validated original string (not `url.toString()`).
  - (Historical) `/thank-you` previously fired `AppointmentRequest`/`Contact` — **removed**; it now fires no Meta events and the pixel does not load there.
  - The old GHL `postMessage` Lead listener in `ContactForm.tsx` was **removed** — tracking lives only on `/thank-you` (fires exactly once).
  - **GHL redirect to set:** `https://smileconnection.co.za/thank-you?wa={{whatsapp_merge_url}}` (URL-encode the merge value).
  - Appointment form (`AppointmentForm.tsx` → `/api/appointment` → GHL webhook `GHL_APPOINTMENT_WEBHOOK_URL`) fires **no** Meta event.
- **WhatsApp lead-capture modal (Meta Ads → WhatsApp) — LIVE.** All direct WhatsApp CTAs (Navbar, MobileCTABar, Footer, Hero, FinalCTA, ServicePageTemplate, contact-us) open a small **Name/Email/Phone** modal, then open WhatsApp with a pre-filled message. **WhatsApp must NEVER be blocked/delayed** by lead capture.
  - `components/whatsapp/WhatsAppLeadProvider.tsx` (`"use client"`, mounted once in `app/(site)/layout.tsx`) — the modal + context. On "Continue to WhatsApp": best-effort `navigator.sendBeacon('/api/whatsapp-lead', json)` (fallback `fetch` `keepalive`), then `window.location.href = buildWhatsAppUrl()` **same-tab** (most reliable in Meta/IG in-app browsers). Nothing awaited.
  - `components/whatsapp/WhatsAppLink.tsx` (`"use client"`) — CTA used everywhere; renders a real pre-filled `wa.me` anchor and intercepts click → opens modal. **Progressive enhancement:** if JS fails, the anchor still opens WhatsApp (no capture).
  - `lib/whatsapp.ts` — `WHATSAPP_MESSAGE` ("Hi Smile Connection, I'd like to enquire about booking a dental appointment."), `buildWhatsAppUrl()`, UTM capture→`sessionStorage`.
  - `components/ui/Button.tsx` exports `buttonClasses(variant,size,className)` so `WhatsAppLink` matches Button styling exactly.
  - **Server proxy:** `app/api/whatsapp-lead/route.ts` (nodejs, dynamic) forwards clean JSON to the GHL Inbound Webhook via **server-only env `GHL_WHATSAPP_WEBHOOK_URL`** (NEVER in client/source — set in Vercel). Same-origin guard, field whitelist + sanitise, 8KB cap, 5s timeout, **always returns 204** (best-effort; GHL downtime never affects the visitor).
  - Payload keys (GHL maps these): `first_name, last_name, name, email, phone, source` (`Meta Ads / Website`), `tag` (`Meta Ads - WhatsApp Lead`), `page`, `utm_source/medium/campaign/content`.
  - **GHL pipeline:** *Patient Enquiries* → stages: New Enquiry / In Conversation / Appointment Booked / Attended (use opportunity Won/Lost **status**, not extra stages). Webhook workflow: Create/Update Contact → Add Tag → Create Opportunity in **New Enquiry**.
  - Tracking: **no Meta event** in the WhatsApp flow (GHL capture only).
  - ⚠️ My sandbox's **egress proxy blocks `leadconnectorhq.com` and the live domain** (403) — I cannot POST to the GHL webhook or hit the live site from here. Webhook tests / live checks must be run client-side (reqbin.com, curl from your machine, or a live-site click).


## Workflow gotchas (important)
- **Uploaded chat images often do NOT reach the filesystem** — they're visual context only. Several "uploads" arrived as **2-byte empty placeholder files** when committed (e.g. `braces-model.jpg`, original `Full Team`/`Oral hygienis`). Always verify a committed image is a real JPEG (>100 KB / `file` says "JPEG") before using it.
- **Recovering originals:** earlier full-res originals can be recovered from git history, e.g. `git show <commit>^:public/images/gallery/DSC03695.jpg`.
- **Client sometimes commits images to the repo ROOT** instead of `public/images/...` — move + optimize + SEO-rename them, then `git rm` the root originals.
- Watch for **duplicate** images (e.g. DSC03340 == existing instruments shot) — skip dupes.

## GEO / SEO (Nov 2026 audit — see `GEO-AUDIT-REPORT.md`)
- **Canonical host is `https://www.smileconnection.co.za`** (`site.url` in `lib/site.ts`; apex 308s to www). Everything (canonical, og:url, schema, sitemap, robots) derives from it.
- `site.contentUpdated` (ISO date) drives the "Last updated" line + `MedicalWebPage.dateModified` on service pages and the privacy page date — bump it when copy changes.
- Schema: Dentist (+`employee` → Person), Person (Dr Kleynhans, verified creds only), WebSite (site layout); MedicalProcedure + MedicalWebPage + FAQPage + Breadcrumb on service pages. Never add AggregateRating/Review or a `reviewedBy` unless real/confirmed.
- `public/llms.txt` — keep in sync with services/NAP. `/privacy-policy` (POPIA) describes only real data flows; client should have it legally reviewed.
- Security headers in `next.config.js` `headers()` (no CSP yet — would need GTM/Meta/GHL/SociableKit allowances; start Report-Only).
- Meta Pixel has no noscript fallback (removed: it would have tracked excluded pages).
- Off-site (client action): WhatClinic/Cylex/SA Business Directory list an OLD address (342 Glenwood Rd, Lynnwood), phone 012 348 4182, "paediatric" care and a "Dr Vilje Truscott" — must be claimed/corrected.

## Outstanding TODO
1. **Home About section** — client wanted two specific images there: "image 2" (hands holding an orthodontic braces demo model) + "image 3" (dental light + polishing handpiece, recovered as `gallery/DSC03695.jpg`). **Still blocked:** image 2 keeps arriving as a 2-byte empty file. Need the real file (>100 KB) in `public/images/clinic/` or a direct download link, then pair with image 3. (Image 3 / DSC03538 etc. already used in the gallery.)
2. **`staff.jpg`** — decide placement or remove (still unused).
3. **Facial Aesthetics services** — the visible `[PLACEHOLDER]` text + note were **removed** (FAQ answer now general/honest; no service list). Still pending: the client's confirmed facial-aesthetic service list, to replace the general copy with specifics.

## Key components/files
- Layout: `components/layout/{Navbar,Footer,MobileCTABar}.tsx`
- Sections: `components/sections/{Hero,AboutSection,TeamSection,GalleryGrid,GalleryPreview,ServicePageTemplate,...}.tsx`
- SEO/schema: `lib/seo.ts`, `lib/schema.ts` (LocalBusiness/Dentist, FAQ, Breadcrumb, Service JSON-LD). `medicalSpecialty: "Dentistry"`.
- Service pages share `ServicePageTemplate`; each service in `lib/services.ts` has optional `heroImage` / `whoForImage` (before/after composites live in `public/images/treatments/`).
