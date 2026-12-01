import { DEFAULT_LANGUAGE, LANGUAGES, languageOf, translatedHref } from './languages';

/** The language a visitor picked in the language menu, like the currency's k2a.currency. */
const CHOICE_KEY = 'k2a.language';

const storage = () => {
	try {
		return typeof window === 'undefined' ? null : window.localStorage;
	} catch {
		return null;
	}
};

/** Remember the visitor's pick; English too, so picking English stops the redirect. */
export function saveLanguage(code: string): void {
	if (!LANGUAGES.some((language) => language.code === code)) return;
	try {
		storage()?.setItem(CHOICE_KEY, code);
	} catch {
		/* storage full or blocked: the pick still applies to this page */
	}
}

export function savedLanguage(): string | null {
	try {
		return storage()?.getItem(CHOICE_KEY) ?? null;
	} catch {
		return null;
	}
}

/**
 * On a translated page (/fr/…), point every link to a site page at the same
 * page in that language, including links rendered later (menus, cards,
 * results), and have the router load those links in full, so the next page
 * comes through GTranslate translated. (The built app's base is relative, so
 * on /fr/… the router would otherwise treat /fr/stays as its own /stays route
 * and render it from untranslated data.)
 */
export function keepLinksInLanguage(root: HTMLElement = document.body): () => void {
	const code = languageOf(window.location.pathname);
	if (code === DEFAULT_LANGUAGE) return () => {};
	root.setAttribute('data-sveltekit-reload', '');
	const fix = (link: Element) => {
		const href = link.getAttribute('href');
		const next = href ? translatedHref(code, href, window.location.href) : null;
		if (next) link.setAttribute('href', next);
	};
	const scan = (node: Node) => {
		if (!(node instanceof Element)) return;
		if (node.matches('a[href]')) fix(node);
		node.querySelectorAll('a[href]').forEach(fix);
	};
	scan(root);
	const observer = new MutationObserver((records) => {
		for (const record of records) {
			if (record.type === 'attributes') fix(record.target as Element);
			else record.addedNodes.forEach(scan);
		}
	});
	observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
	return () => observer.disconnect();
}
