/**
 * Pages are never stored. GTranslate keeps its own copy of any page whose
 * English version allows caching and serves it under /fr/, /de/ and the rest;
 * after a deploy that copy still loads the previous build's scripts, which no
 * longer exist, so the translated page runs with no JavaScript (no menu, no
 * language picker, links back to English). Pages that already say no-store
 * were always fetched fresh. A route that sets its own cache-control keeps it.
 */
export function keepPageFresh(headers: Headers): void {
	if (headers.has('cache-control')) return;
	if (!(headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) return;
	headers.set('cache-control', 'no-store');
}
