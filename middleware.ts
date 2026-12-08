import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Edge privacy guard for the appointment thank-you bridge.
 *
 * A legacy GHL redirect can land the browser on `/thank-you?wa=<WhatsApp URL>`,
 * whose pre-filled message may contain patient details. Meta Pixel, GTM, GA4 and
 * Vercel Analytics all capture the full page URL, so that payload must never
 * reach the browser at all.
 *
 * This middleware runs at the edge BEFORE any HTML or analytics script is
 * served. If a `wa` param is present on `/thank-you`, it issues a clean 307
 * redirect to `/thank-you?submitted=1` with an EMPTY body — so the `wa` payload
 * appears in no served response body and no analytics script ever loads on a URL
 * containing it. (The page also keeps a server-side redirect as defence in
 * depth, in case middleware is ever bypassed.)
 */
export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/thank-you" && searchParams.has("wa")) {
    const url = request.nextUrl.clone();
    url.search = "";
    url.searchParams.set("submitted", "1");
    return NextResponse.redirect(url, 307);
  }
  return NextResponse.next();
}

export const config = {
  // Only run on the thank-you bridge — nothing else is affected.
  matcher: "/thank-you",
};
