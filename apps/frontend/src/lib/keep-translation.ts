import { DEFAULT_LANGUAGE, languageOf } from './languages';

// Attributes GTranslate translates that pages fill from data.
const ATTRIBUTES = ['placeholder', 'title', 'alt', 'aria-label'];
// Never translated, so never put back: GTranslate skips notranslate parts
// (the language picker sets its own names on mount).
const LEFT_ALONE = '.notranslate, [translate="no"], script, style, noscript, template';

/**
 * On /fr/… and the other GTranslate addresses the page arrives translated, but
 * while Svelte hydrates it writes every value that comes from data (names,
 * headings, counts, labels) back in English: it compares with what is on the
 * page, and the page holds the translation. So the translated words are noted
 * before the routes hydrate and put back once they have; later changes (a
 * filter, a new count) are Svelte's as usual.
 *
 * Call from the root layout's script, before the routes hydrate; call what it
 * returns on mount.
 */
export function holdTranslation(pathname: string, root: HTMLElement = document.body): () => void {
	if (languageOf(pathname) === DEFAULT_LANGUAGE) return () => {};
	const texts: [Text, string][] = [];
	const attributes: [Element, string, string][] = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
		acceptNode(node) {
			if (node.nodeType === Node.TEXT_NODE) return /\S/.test(node.nodeValue ?? '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
			const element = node as Element;
			if (element.matches(LEFT_ALONE)) return NodeFilter.FILTER_REJECT;
			for (const name of ATTRIBUTES) {
				const value = element.getAttribute(name);
				if (value) attributes.push([element, name, value]);
			}
			return NodeFilter.FILTER_SKIP;
		}
	});
	for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push([node as Text, node.nodeValue ?? '']);
	return () => {
		for (const [node, value] of texts) if (node.isConnected && node.nodeValue !== value) node.nodeValue = value;
		for (const [element, name, value] of attributes) if (element.isConnected && element.getAttribute(name) !== value) element.setAttribute(name, value);
	};
}
