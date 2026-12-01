import { explore, type ExplorerQuery, type Place, type Region } from './destination-explorer';
import { textContent } from './home-content';
import { absoluteUrl, clampDescription, organizationRef, shareImageUrl } from './seo';
import { filterStays, toStayItem, type StayItem, type StayPlace, type StayQuery } from './stay-explorer';
import type { Stay } from './types/api';

/**
 * Structured data for the site's own pages: the index pages (tours, stays,
 * destinations, the journal) and journal articles. Each builder takes exactly
 * what the page draws, in the page's order, so the JSON-LD never says more
 * than a visitor can read there.
 */

export type ListEntry = { name?: string | null; path?: string | null };

/**
 * An ItemList node (no @context, for nesting) of the cards a page shows, in
 * their order: position, name and absolute address. Entries without a name or
 * address are left out; with none left the result is null. `numberOfItems` is
 * for a list the page counts but draws in parts ("40 safaris", 12 at a time).
 */
export function itemListNode(origin: string, entries: ListEntry[], options: { numberOfItems?: number } = {}) {
	const items = entries
		.map((entry) => ({ name: entry.name?.replace(/\s+/g, ' ').trim() ?? '', path: entry.path?.trim() ?? '' }))
		.filter((entry) => entry.name && entry.path);
	if (!items.length) return null;
	const total = options.numberOfItems;
	return {
		'@type': 'ItemList',
		...(total && Number.isInteger(total) && total >= items.length ? { numberOfItems: total } : {}),
		itemListElement: items.map((entry, i) => ({ '@type': 'ListItem', position: i + 1, name: entry.name, url: absoluteUrl(origin, entry.path) }))
	};
}

/** The same list as its own JSON-LD block, or null when there is nothing to list. */
export function itemListSchema(origin: string, entries: ListEntry[], options: { numberOfItems?: number } = {}) {
	const node = itemListNode(origin, entries, options);
	return node ? { '@context': 'https://schema.org', ...node } : null;
}

/**
 * The stays in the order the stays explorer draws them for a query: place by
 * place (the places' own order) with no place or search chosen, else one list.
 * Mirrors components/stays/stay-explorer.svelte, where a stay without a listed
 * place is not drawn in the grouped list, so it is left out here too.
 */
export function stayListOrder(stays: Stay[], places: Pick<StayPlace, 'id'>[], query: StayQuery): StayItem[] {
	const shown = filterStays(stays.map(toStayItem), query);
	if (query.place || query.search) return shown;
	return places.flatMap((place) => shown.filter((item) => item.placeId === place.id));
}

/**
 * The places in the order the destination explorer draws them: region by
 * region with nothing chosen (and more than one region), else one ranked list.
 * Mirrors components/destinations/destination-explorer.svelte.
 */
export function destinationListOrder(places: Place[], regions: Pick<Region, 'key'>[], query: ExplorerQuery): Place[] {
	const shown = explore(places, query);
	const filtered = Boolean(query.search || query.region || query.country);
	if (filtered || query.sort !== 'recommended' || regions.length < 2) return shown;
	return regions.flatMap((region) => shown.filter((place) => place.region === region.key));
}

/** Google shows at most 110 characters of an article's headline. */
export const HEADLINE_MAX = 110;
/** An article's description: the summary under its title, or its opening words. */
export const ARTICLE_DESCRIPTION_MAX = 300;

export type ArticleInput = {
	origin: string;
	/** The article's canonical address. */
	url: string;
	/** The title the page shows as its heading. */
	title: string;
	/** Words the page shows: the summary under the title, or the article's opening. */
	description?: string | null;
	/** The photo shown at the top of the article. */
	image?: string | null;
	publishedAt?: string | null;
	/** The CMS's last-saved time (metadata, not shown). */
	modifiedAt?: string | null;
	/** The topic the page names ("In Safari planning"). */
	section?: string | null;
	/** The "N min read" the page shows. */
	minutes?: number | null;
	/** A byline the page shows. Without one the company is the author. */
	byline?: string | null;
	blog: { name: string; url: string };
};

const validDate = (value: string | null | undefined) => {
	const text = value?.trim() ?? '';
	return text && !Number.isNaN(Date.parse(text)) ? text : '';
};

/**
 * BlogPosting JSON-LD (a node for an @graph) from what the article page shows.
 * Empty fields are left out, never filled in; the company is the author unless
 * the page prints a byline, and always the publisher.
 */
export function blogPostingSchema(input: ArticleInput) {
	const headline = clampDescription(input.title, HEADLINE_MAX);
	const description = clampDescription(textContent(input.description), ARTICLE_DESCRIPTION_MAX);
	const image = shareImageUrl(input.origin, input.image);
	const published = validDate(input.publishedAt);
	const modified = validDate(input.modifiedAt);
	const section = input.section?.trim() ?? '';
	const byline = input.byline?.trim() ?? '';
	const minutes = Math.round(Number(input.minutes) || 0);
	return {
		'@type': 'BlogPosting',
		'@id': `${input.url}#article`,
		headline,
		...(description ? { description } : {}),
		url: input.url,
		mainEntityOfPage: input.url,
		...(image ? { image } : {}),
		...(published ? { datePublished: published } : {}),
		...(modified ? { dateModified: modified } : {}),
		...(section ? { articleSection: section } : {}),
		...(minutes > 0 ? { timeRequired: `PT${minutes}M` } : {}),
		inLanguage: 'en',
		author: byline ? { '@type': 'Person', name: byline } : organizationRef(input.origin),
		publisher: organizationRef(input.origin),
		isPartOf: { '@type': 'Blog', name: input.blog.name, url: input.blog.url }
	};
}
