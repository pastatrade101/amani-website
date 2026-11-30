import { LEGACY_REDIRECTS } from './legacy-redirect-map';

/**
 * Addresses from the previous WordPress site. Each one answers with a single
 * 301 to the page that covers the same topic now, so search engines carry its
 * ranking over; a retired page with no counterpart answers 410 Gone.
 */
export type LegacyMatch = { kind: 'redirect'; location: string } | { kind: 'gone' };

/** Lowercase, decoded, single slashes, and a trailing slash unless the last segment is a file. */
export function normaliseLegacyPath(pathname: string): string {
	let path = pathname;
	try {
		path = decodeURIComponent(path);
	} catch {
		// A malformed escape stays as typed; it simply won't match.
	}
	path = `/${path.toLowerCase()}`.replace(/\/{2,}/g, '/');
	if (!/\.[a-z0-9]+$/.test(path) && !path.endsWith('/')) path += '/';
	return path;
}

// WordPress also served each page under these endings (AMP copy, feed, paged comments).
const WORDPRESS_ENDINGS = /(?:amp|feed|embed|comment-page-\d+|page\/\d+)\/$/;

/** Only same-site paths: one leading slash, no scheme, no backslashes or spaces. */
export const isSafeInternalPath = (value: string) => /^\/(?!\/)[^\s\\]*$/.test(value);

function withQuery(target: string, search: string) {
	if (!search || search === '?') return target;
	return target.includes('?') ? `${target}&${search.slice(1)}` : `${target}${search}`;
}

export function findLegacyRedirect(
	pathname: string,
	search = '',
	map: Readonly<Record<string, string | null>> = LEGACY_REDIRECTS
): LegacyMatch | null {
	const key = normaliseLegacyPath(pathname);
	const stripped = key.replace(WORDPRESS_ENDINGS, '');
	for (const candidate of stripped !== key && stripped.length > 1 ? [key, stripped] : [key]) {
		if (!Object.hasOwn(map, candidate)) continue;
		const target = map[candidate];
		if (target === null) return { kind: 'gone' };
		return isSafeInternalPath(target) ? { kind: 'redirect', location: withQuery(target, search) } : null;
	}
	return null;
}

/** The body of a 410: a retired page still helps the visitor onwards. */
export const GONE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>This page has been retired</title>
<style>
body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2420;background:#faf8f4;display:grid;min-height:100vh;place-items:center}
main{max-width:34rem;padding:2rem 1.25rem}
h1{font-size:1.6rem;line-height:1.2;margin:0 0 .75rem}
p{margin:0 0 1.25rem;color:#4b524c}
a{display:inline-block;margin:0 .5rem .5rem 0;padding:.7rem 1rem;border-radius:8px;background:#1f2420;color:#fff;text-decoration:none}
a+a{background:transparent;color:#1f2420;box-shadow:inset 0 0 0 1px #c9c4b8}
</style>
</head>
<body>
<main>
<h1>This page has been retired</h1>
<p>It belonged to our previous website. Our safaris, places and travel advice are all on the new site.</p>
<a href="/tours">See our safaris</a><a href="/">Go to the homepage</a>
</main>
</body>
</html>`;
