"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { routes } from "@/lib/routes";

/** Meta Pixel ID — single source of truth for the whole site. */
export const META_PIXEL_ID = "1727615574819876";

declare global {
  interface Window {
    // Defined by the Meta Pixel base code (injected by <MetaPixel />).
    fbq?: ((...args: unknown[]) => void) & { disablePushState?: boolean };
    _fbq?: unknown;
  }
}

/**
 * The ONLY pages Meta may see: general, non-sensitive information about the
 * practice. Everything else — treatment-specific pages, the booking page
 * (/contact-us), the post-enquiry /thank-you state, recruitment pages, the
 * privacy policy and 404s — is excluded from Meta tracking entirely: the pixel
 * script is never present in a document that renders one of them.
 */
const META_ALLOWED_PATHS = new Set<string>([
  routes.home.path,
  routes.about.path,
  routes.services.path,
  routes.gallery.path,
]);

/** URL flag for a pixel-free reload that opens the WhatsApp details form. */
export const WA_ENQUIRY_PARAM = "enquiry";
export const WA_ENQUIRY_VALUE = "whatsapp";

export function isMetaAllowedPath(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return META_ALLOWED_PATHS.has(p);
}

/** True once the pixel is in this document (it cannot be unloaded again). */
export function isMetaPixelLoaded(): boolean {
  return typeof window !== "undefined" && typeof window.fbq === "function";
}

// While a personal-information form is on screen, the pixel must not load.
let piiFormOpen = false;
export function setPiiFormOpen(open: boolean): void {
  piiFormOpen = open;
}

/**
 * The pixel reports `document.referrer`, which never changes for a document. If
 * this document was opened from an excluded page on this site (e.g. "open in
 * new tab" from a treatment page), loading the pixel would send that page's URL
 * to Meta — so such a document never loads it.
 */
function hasExcludedReferrer(): boolean {
  if (!document.referrer) return false;
  try {
    const ref = new URL(document.referrer);
    return ref.origin === window.location.origin && !isMetaAllowedPath(ref.pathname);
  } catch {
    return true; // unparseable: be conservative
  }
}

function loadMetaPixel(): void {
  if (isMetaPixelLoaded()) return;
  // Standard Meta base code, plus two privacy settings:
  //  - disablePushState: no automatic PageViews on history changes; PageViews
  //    are sent only by <MetaPixel /> and only for allowed pages.
  //  - autoConfig false: no automatic button-click / page-metadata collection.
  /* eslint-disable */
  (function (f: any, b: Document, e: string, v: string) {
    if (f.fbq) return;
    const n: any = (f.fbq = function () {
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
    });
    if (!f._fbq) f._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    n.disablePushState = true;
    const t = b.createElement(e) as HTMLScriptElement;
    t.async = true;
    t.src = v;
    const s = b.getElementsByTagName(e)[0];
    s.parentNode!.insertBefore(t, s);
  })(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
  /* eslint-enable */
  window.fbq!("set", "autoConfig", false, META_PIXEL_ID);
  window.fbq!("init", META_PIXEL_ID);
}

/**
 * Meta Pixel, restricted to general informational pages.
 *
 *  - Loads only when the current page is allowed, no personal-information form
 *    is open, the page wasn't opened for a WhatsApp enquiry, and the document
 *    wasn't opened from an excluded page (its URL would be sent as referrer).
 *  - Sends `PageView` + `ViewContent` (no parameters) once per allowed page
 *    view. Nothing is sent for enquiries or form completions.
 *  - Once the pixel is in a document, moving to an excluded page is a full page
 *    load (links, back/forward, plus a reload fallback), so the pixel is never
 *    present on excluded pages.
 */
export function MetaPixel() {
  const pathname = usePathname();
  const lastTracked = useRef<string | null>(null);

  useEffect(() => {
    const allowed = isMetaAllowedPath(pathname);

    if (!isMetaPixelLoaded()) {
      if (!allowed || piiFormOpen || hasExcludedReferrer()) return;
      const params = new URLSearchParams(window.location.search);
      if (params.get(WA_ENQUIRY_PARAM) === WA_ENQUIRY_VALUE) return;
      loadMetaPixel();
    } else if (!allowed) {
      // Fallback for any in-app navigation not caught below: serve the excluded
      // page in a fresh document, without the pixel.
      window.location.reload();
      return;
    }

    if (lastTracked.current === pathname) return;
    lastTracked.current = pathname;
    window.fbq?.("track", "PageView");
    window.fbq?.("track", "ViewContent");
  }, [pathname]);

  useEffect(() => {
    // Links to excluded pages: let the browser do a normal full navigation.
    // target="_top" makes next/link skip its client-side transition (same tab
    // for a top-level page). Propagation is untouched, so GTM still sees clicks.
    const onClick = (e: MouseEvent) => {
      if (!isMetaPixelLoaded() || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download")) return;
      const target = a.getAttribute("target");
      if (target && target !== "_self") return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin || isMetaAllowedPath(url.pathname)) return;
      a.setAttribute("target", "_top");
    };
    // Back/forward to an excluded page: reload before the router renders it.
    // (Capture listeners at the target run before the router's own listener.)
    const onPopState = (e: PopStateEvent) => {
      if (!isMetaPixelLoaded() || isMetaAllowedPath(window.location.pathname)) return;
      e.stopImmediatePropagation();
      window.location.reload();
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState, true);
    };
  }, []);

  return null;
}
