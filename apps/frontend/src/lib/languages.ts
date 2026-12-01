/**
 * The website's languages. The site is written in English; every other
 * language is the same page translated by GTranslate (the client's paid plan,
 * sub-directory addresses): www.key2africasafaris.com/fr/tours is /tours in
 * French. The server's Caddy passes /{code}/… to GTranslate's servers, so this
 * list must match the language list in the Caddyfile on the server. It is the
 * old WordPress site's list, so the translated addresses Google already knows
 * keep working.
 */
export type SiteLanguage = {
	code: string;
	name: string;
	english: string;
	/**
	 * The flag the old site's GTranslate menu showed for it: static/flags/{flag}.svg
	 * (flag-icons, MIT; tw, hr, cz, jp and lu drawn for this site at 4:3).
	 */
	flag: string;
};

export const DEFAULT_LANGUAGE = 'en';

export const LANGUAGES: readonly SiteLanguage[] = [
	{ code: 'en', name: 'English', english: 'English', flag: 'gb' },
	{ code: 'zh-CN', name: '简体中文', english: 'Chinese (Simplified)', flag: 'cn' },
	{ code: 'zh-TW', name: '繁體中文', english: 'Chinese (Traditional)', flag: 'tw' },
	{ code: 'hr', name: 'Hrvatski', english: 'Croatian', flag: 'hr' },
	{ code: 'cs', name: 'Čeština', english: 'Czech', flag: 'cz' },
	{ code: 'da', name: 'Dansk', english: 'Danish', flag: 'dk' },
	{ code: 'nl', name: 'Nederlands', english: 'Dutch', flag: 'nl' },
	{ code: 'fr', name: 'Français', english: 'French', flag: 'fr' },
	{ code: 'de', name: 'Deutsch', english: 'German', flag: 'de' },
	{ code: 'it', name: 'Italiano', english: 'Italian', flag: 'it' },
	{ code: 'ja', name: '日本語', english: 'Japanese', flag: 'jp' },
	{ code: 'lb', name: 'Lëtzebuergesch', english: 'Luxembourgish', flag: 'lu' },
	{ code: 'no', name: 'Norsk', english: 'Norwegian', flag: 'no' },
	{ code: 'pt', name: 'Português', english: 'Portuguese', flag: 'pt' },
	{ code: 'es', name: 'Español', english: 'Spanish', flag: 'es' },
	{ code: 'sv', name: 'Svenska', english: 'Swedish', flag: 'se' }
];

const TRANSLATED = new Set(LANGUAGES.map((language) => language.code).filter((code) => code !== DEFAULT_LANGUAGE));

/** The language an address is in: the code its first segment names, or English. */
export function languageOf(pathname: string): string {
	const first = pathname.split('/')[1] ?? '';
	return TRANSLATED.has(first) ? first : DEFAULT_LANGUAGE;
}

/** The English page an address shows: /fr/tours → /tours, /fr/ → /. */
export function stripLanguage(pathname: string): string {
	const code = languageOf(pathname);
	if (code === DEFAULT_LANGUAGE) return pathname || '/';
	return pathname.slice(code.length + 1) || '/';
}

/** The address of an English page in a language: /tours in fr → /fr/tours, / → /fr/. */
export function languagePath(code: string, englishPath: string): string {
	const path = englishPath.startsWith('/') ? englishPath : `/${englishPath}`;
	if (!TRANSLATED.has(code)) return path;
	return `/${code}${path}`;
}

/** The CMS, the API, the app's own files and anything with a file extension: not pages GTranslate translates. */
const NOT_A_PAGE = /^\/(admin|api|_app)(\/|$)|\.[a-z0-9]{2,5}$/i;

/**
 * Where a link on a page in `code` should lead: the same site page in that
 * language (/stays from a French page → /fr/stays), or null to leave it as it
 * is: another site, mail and phone links, an address already in a language,
 * the CMS, the API, files, or a page that is English itself. GTranslate only
 * translates the text of a page, so without this every link on /fr/… led back
 * to English.
 */
export function translatedHref(code: string, href: string, pageUrl: string): string | null {
	if (!TRANSLATED.has(code)) return null;
	let url: URL;
	try {
		url = new URL(href, pageUrl);
	} catch {
		return null;
	}
	if (url.origin !== new URL(pageUrl).origin) return null;
	if (languageOf(url.pathname) !== DEFAULT_LANGUAGE || NOT_A_PAGE.test(url.pathname)) return null;
	return `${languagePath(code, url.pathname)}${url.search}${url.hash}`;
}

/**
 * The address to send a visitor to when they open an English page but picked
 * another language earlier: that page in their language, or null to stay.
 */
export function preferredAddress(pathname: string, saved: string | null): string | null {
	if (!saved || !TRANSLATED.has(saved)) return null;
	if (languageOf(pathname) !== DEFAULT_LANGUAGE || NOT_A_PAGE.test(pathname)) return null;
	return languagePath(saved, pathname);
}

/**
 * The alternate-language links for an English page, for search engines: one
 * per language plus x-default (the English page). Each translated copy carries
 * the same set, so every version names all the others.
 */
export function languageAlternates(origin: string, pathname: string): Array<{ hreflang: string; href: string }> {
	const english = stripLanguage(pathname);
	const links = LANGUAGES.map((language) => ({ hreflang: language.code, href: `${origin}${languagePath(language.code, english)}` }));
	return [...links, { hreflang: 'x-default', href: `${origin}${english}` }];
}
