/**
 * How long a page may be kept, and by whom.
 *
 * GTranslate keeps its own copy of any English page that allows caching and
 * serves it under /fr/, /de/ and the rest; after a deploy that copy still
 * loads the previous build's scripts, which no longer exist, so the
 * translated page runs with no JavaScript (no menu, no language picker, links
 * back to English). So nothing but a visitor's own browser may keep a page:
 *
 * - a browser opening a page (it says so in Sec-Fetch-Mode: navigate, which
 *   only browsers send) gets `private, no-cache`: no shared cache may store
 *   it, the browser asks again before every normal visit, and Back and
 *   Forward can restore the page whole from the back/forward cache, which
 *   `no-store` blocked;
 * - anything else, GTranslate's fetches above all (they carry X-GT-Lang, and
 *   lib/server/gtranslate never passes the visitor's Sec-Fetch headers on),
 *   gets `no-store`, as before.
 *
 * A route that sets its own cache-control keeps it.
 */
export function keepPageFresh(headers: Headers, request?: Request): void {
	if (headers.has('cache-control')) return;
	if (!(headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) return;
	headers.set('cache-control', request && isBrowserVisit(request) ? 'private, no-cache' : 'no-store');
	headers.append('vary', 'Sec-Fetch-Mode, X-GT-Lang');
}

/** A browser opening a page for a visitor, not a translation service fetching it. */
export function isBrowserVisit(request: Request): boolean {
	const asked = request.headers;
	return asked.get('sec-fetch-mode') === 'navigate' && !asked.has('x-gt-lang');
}
