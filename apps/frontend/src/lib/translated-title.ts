import { DEFAULT_LANGUAGE, languageOf } from './languages';

/** What keepTranslatedTitle needs from the page; the browser's by default. */
export type TitleHost = {
	path(): string;
	title(): string;
	setTitle(title: string): void;
	/** Calls back whenever the document head changes; returns a stop function. */
	watch(onChange: () => void): () => void;
};

const browserHost = (): TitleHost => ({
	path: () => window.location.pathname,
	title: () => document.title,
	setTitle: (title) => {
		document.title = title;
	},
	watch: (onChange) => {
		const observer = new MutationObserver(onChange);
		observer.observe(document.head, { subtree: true, childList: true, characterData: true });
		return () => observer.disconnect();
	}
});

/**
 * A translated page (/fr/tours) is the English page as GTranslate's servers
 * translated it, <title> included. While the page hydrates, each route's
 * <svelte:head> title writes the English one back, so the tab, bookmarks and
 * history read English on a French page. This keeps the title the page arrived
 * with while the visitor stays on that address. Call it before the routes
 * hydrate (the root layout's script), while the title is still the translated one.
 */
export function keepTranslatedTitle(host: TitleHost = browserHost()): () => void {
	const path = host.path();
	if (languageOf(path) === DEFAULT_LANGUAGE) return () => {};
	const title = host.title();
	if (!title) return () => {};
	const keep = () => {
		if (host.path() === path && host.title() !== title) host.setTitle(title);
	};
	const stop = host.watch(keep);
	keep();
	return stop;
}
