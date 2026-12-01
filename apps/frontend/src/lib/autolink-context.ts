import { getContext, onMount, setContext } from 'svelte';
import { createPageLinker, type AutolinkSource, type PageLinker } from './autolink';

export type { AutolinkSource } from './autolink';

const KEY = Symbol('autolinks');

/**
 * What a page puts in its context: the getter and the page's own linker (the
 * addresses linked so far and each block's result). It lives here, not in a
 * module, so two requests rendered at once on the server never share it.
 */
type Autolinks = { source: () => AutolinkSource; linker: PageLinker };

/**
 * Called once in a page's script. Every RichText (and journal body) rendered
 * inside the page then links the first mention, on the whole page, of each
 * published place and style. The getter is re-read when the page's data
 * changes (client navigation to another safari).
 */
export function provideAutolinks(source: () => AutolinkSource): void {
	setContext<Autolinks>(KEY, { source, linker: createPageLinker() });
}

/**
 * For RichText and the journal body: html → the same html with first mentions
 * linked. Without provideAutolinks above it, html comes back unchanged. Call
 * it once while the component starts (it reads the context and makes the
 * component's own slot) and use the returned function inside $derived, so
 * reading the page's data there re-links the text when the page changes.
 *
 * The slot is what tells two components with the same words apart: each
 * re-render of this component gets its own earlier answer back, while another
 * component showing identical text does not link the same place again. A
 * component that shows several texts passes `part` to tell them apart.
 */
export function useAutolinks(): (html: string, part?: string | number) => string {
	const autolinks = getContext<Autolinks | undefined>(KEY);
	if (!autolinks) return (html) => html;
	const slot = {};
	// Only in the browser: on the server every component of the page stays
	// rendered, and releasing there would hand a link to a later block the
	// browser's render would leave plain.
	onMount(() => () => autolinks.linker.release(slot));
	return (html, part) => autolinks.linker.link(html, autolinks.source(), slot, part);
}
