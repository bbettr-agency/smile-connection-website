import { site } from "@/lib/site";

/**
 * "Add to favorites on Google" link (Google Search "Favorites", formerly
 * Preferred Sources). Uses Google's official deeplink rather than the JS
 * button: a plain link loads no third-party script, sets no cookies and has no
 * performance cost until the visitor chooses to click it.
 *
 * Docs: https://developers.google.com/search/docs/appearance/preferred-sources
 */
const FAVORITES_URL = `https://www.google.com/preferences/favorites?q=${encodeURIComponent(site.favoritesDomain)}`;

function StarIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8L12 2.5z" />
    </svg>
  );
}

export function GoogleFavoritesLink() {
  return (
    <div className="mt-6 max-w-xs rounded-2xl border border-white/10 bg-white/5 p-4">
      <p className="text-sm leading-relaxed text-navy-100/90">
        Find us more easily on Google. Add Smile Connection to your favorites so we&apos;re easier to find
        when you search for dental care.
      </p>
      <a
        href={FAVORITES_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-white transition-colors hover:border-brand-green hover:bg-white/10"
      >
        <StarIcon className="h-4 w-4 text-brand-green" />
        Add to favorites on Google
      </a>
    </div>
  );
}
