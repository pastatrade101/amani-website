import { DEFAULT_LANGUAGE, LANGUAGES, translatedHref } from './languages';

/**
 * Translated pages (/fr/…, /de/…) come from GTranslate's servers, which work in
 * language subdomains: they answer for fr.key2africasafaris.com and write that
 * host into the page (its canonical link, og:url, the page data). Those hosts
 * don't exist; the site uses sub-directories. The old WordPress plugin
 * (url_addon/gtranslate.php) fixed every page on the way through, and these are
 * its rules: the language host becomes www…/{code}, and links to the site's
 * pages stay in the language. lib/server/gtranslate.ts does the fetching.
 */

/** The domain the client's GTranslate plan is registered for. */
export const GT_DOMAIN = 'key2africasafaris.com';

const CODES = LANGUAGES.map((language) => language.code).filter((code) => code !== DEFAULT_LANGUAGE);
const CODE_BY_LOWER = new Map(CODES.map((code) => [code.toLowerCase(), code]));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CODE_GROUP = CODES.map(escape).join('|');
// fr.key2africasafaris.com, not part of a longer host (piano.key2…) or word.
const LANGUAGE_HOST = new RegExp(`(?<![\\w.-])(${CODE_GROUP})\\.${escape(GT_DOMAIN)}(?![\\w-])`, 'gi');
// Links and form targets (the plugin rewrote both): href="/…", action="/…".
const LINK = /(\s(?:href|action)=)(["'])(\/(?!\/)[^"']*)\2/gi;

export type TranslationRoute = { code: string; path: string } | { redirect: string };

/**
 * What to do with an address: /fr/tours → GTranslate's /tours in French; /fr →
 * /fr/ (the language's home); any other address is not a translation (null).
 * Codes match exactly, as the language list spells them (zh-CN). An address
 * with a second code (/fr/de/tours) goes to the inner one (/de/tours), as the
 * plugin's "double language code" rule did; passed on, each extra code would
 * cost one more round trip through GTranslate and back. Leading slashes
 * collapse, so the path can never name another host (/fr//evil.example).
 */
export function translationRoute(pathname: string): TranslationRoute | null {
	const match = /^\/([^/]+)(\/.*)?$/.exec(pathname);
	if (!match || !CODES.includes(match[1])) return null;
	if (match[2] === undefined) return { redirect: `/${match[1]}/` };
	let code = match[1];
	let path = match[2].replace(/^\/+/, '/');
	let nested = false;
	// Every extra code at once: /fr/fr/de/tours → /de/tours in one redirect.
	for (let inner = path.split('/')[1] ?? ''; CODES.includes(inner); inner = path.split('/')[1] ?? '') {
		nested = true;
		code = inner;
		path = path.slice(inner.length + 1).replace(/^\/+/, '/') || '/';
	}
	return nested ? { redirect: `/${code}${path}` } : { code, path };
}

/**
 * A translated page as visitors and search engines should get it: every
 * language host (fr.key2africasafaris.com) as the sub-directory on this site
 * (www.key2africasafaris.com/fr), and every link and form target on a page of
 * the site in the page's language (/tours → /fr/tours). Files, the CMS, the API, other sites
 * and addresses already in a language are left as they are.
 */
export function rewriteTranslatedHtml(html: string, code: string, siteHost: string): string {
	const page = `https://${GT_DOMAIN}/`;
	return html
		.replace(LANGUAGE_HOST, (_, host: string) => `${siteHost}/${CODE_BY_LOWER.get(host.toLowerCase()) ?? host}`)
		.replace(LINK, (whole, attribute: string, quote: string, href: string) => {
			const next = translatedHref(code, href, page);
			return next ? `${attribute}${quote}${next}${quote}` : whole;
		});
}

const LOCATION_HOST = new RegExp(`^https?://(?:${CODE_GROUP})\\.${escape(GT_DOMAIN)}(?::\\d+)?/?`, 'i');
const DOUBLE_CODE = new RegExp(`^/(${CODE_GROUP})/(?:${CODE_GROUP})/`);

/**
 * A redirect from GTranslate, kept under /{code}/: it names the language host
 * or a path of the English site (the English page moved), so /tours/new from
 * a French page leads to /fr/tours/new. Absolute addresses of other sites pass
 * through; a protocol-relative one (//host) is read as a path on this site.
 */
export function rewriteLocation(location: string, code: string): string {
	let next = location.replace(LOCATION_HOST, '/');
	// A path, or what is left of the language host: never protocol-relative (//other.host).
	if (next.startsWith('/')) next = `/${code}${next.replace(/^\/+/, '/')}`;
	return next.replace(DOUBLE_CODE, '/$1/');
}
