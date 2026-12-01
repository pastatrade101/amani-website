/**
 * Safari collection pages: one page per safari style (/safaris/great-migration-safaris),
 * per length (/safaris/3-days) and per place (/destinations/serengeti/safaris).
 * They replace the old /tours?category_id=… and ?destination_id=… links, which
 * search engines read as one page with a UUID on the end.
 *
 * Every list here is the /tours filter's own answer (lib/tour-filter), so a
 * collection page shows exactly the safaris the filter would. A page with
 * fewer than COLLECTION_MIN_TOURS safaris is too thin to index: it is kept for
 * visitors but marked noindex, left out of the sitemap, and links to that
 * place or length go to the filtered tours list instead (placeSafarisLink). A
 * length or place with no safari at all has no page (404); a style always
 * has one, since it carries the style's own written guide.
 */
import { EAST_AFRICA_COUNTRIES } from './countries';
import { EMPTY_QUERY, routePlaces, sortFacts, tourFacts, tourQueryParams, type TourFacts, type TourQuery } from './tour-filter';
import type { Tour } from './types/api';

export const COLLECTION_MIN_TOURS = 3;

export const isIndexable = (count: number) => count >= COLLECTION_MIN_TOURS;

// ---------------------------------------------------------------------------
// Addresses.

export const styleHref = (slug: string) => `/safaris/${encodeURIComponent(slug)}`;

/** 1 → "1-day", 7 → "7-days". */
export const lengthSlug = (days: number) => (days === 1 ? '1-day' : `${days}-days`);
export const lengthHref = (days: number) => `/safaris/${lengthSlug(days)}`;

/** "7-days" → 7; anything else (07-days, 1-days, 7-day, 0-days) → null. */
export function lengthFromSlug(slug: string): number | null {
	const match = /^([1-9]\d{0,2})-days?$/.exec(slug);
	if (!match) return null;
	const days = Number(match[1]);
	return lengthSlug(days) === slug ? days : null;
}

export const placeSafarisHref = (slug: string) => `/destinations/${encodeURIComponent(slug)}/safaris`;

/**
 * Where "N safaris" for a place should lead: its own safaris page once it has
 * enough to be one, else the tours list filtered to it.
 */
export const placeSafarisLink = (place: { id: string; slug?: string | null }, count: number) =>
	place.slug && isIndexable(count) ? placeSafarisHref(place.slug) : `/tours?destination_id=${encodeURIComponent(place.id)}#tour-results`;

// ---------------------------------------------------------------------------
// The lists, in the tours page's "recommended" order.

export const allFacts = (tours: Tour[]) => tours.map(tourFacts);

export const styleList = (facts: TourFacts[], categoryId: string) => sortFacts(facts.filter((item) => item.style === categoryId), 'recommended');
export const lengthList = (facts: TourFacts[], days: number) => sortFacts(facts.filter((item) => item.days === days), 'recommended');
export const placeList = (facts: TourFacts[], placeId: string) => sortFacts(facts.filter((item) => item.placeIds.has(placeId)), 'recommended');

/** How many safaris each length has, shortest first; tours without a length are left out. */
export function lengthCounts(facts: TourFacts[]): { days: number; count: number }[] {
	const counts = new Map<number, number>();
	for (const item of facts) if (item.days > 0) counts.set(item.days, (counts.get(item.days) ?? 0) + 1);
	return [...counts].map(([days, count]) => ({ days, count })).sort((a, b) => a.days - b.days);
}

/** How many safaris each style (category id) has. */
export function styleCounts(facts: TourFacts[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const item of facts) if (item.style) counts.set(item.style, (counts.get(item.style) ?? 0) + 1);
	return counts;
}

/**
 * The catalogue's counts every page needs to link only to collection pages
 * that exist (and are worth indexing): safaris per style (category id), per
 * length (shortest first) and per place (destination id, every place on the
 * route, as placeList matches).
 */
export type CatalogueCounts = {
	styles: Record<string, number>;
	lengths: { days: number; count: number }[];
	places: Record<string, number>;
};

export function catalogueCounts(facts: TourFacts[]): CatalogueCounts {
	const places: Record<string, number> = {};
	for (const item of facts) for (const id of item.placeIds) places[id] = (places[id] ?? 0) + 1;
	return { styles: Object.fromEntries(styleCounts(facts)), lengths: lengthCounts(facts), places };
}

/** The lengths with a page of their own. */
export const indexableLengths = (facts: TourFacts[]) => lengthCounts(facts).filter((item) => isIndexable(item.count));

// ---------------------------------------------------------------------------
// What a collection page says about its list: counts and the safaris' own
// facts only, nothing written for the page.

export type CollectionSummary = {
	count: number;
	/** The shortest and longest safari, or null when none has a length. */
	days: { min: number; max: number } | null;
	/** The lowest card price in US dollars (the one the price filter reads), or null. */
	fromUsd: number | null;
	/** The places the safaris visit, the most visited first. */
	places: { id: string; name: string; count: number }[];
	/** Every country on the routes, in the East African list's order. */
	countries: { slug: string; name: string }[];
};

export function summarize(list: TourFacts[]): CollectionSummary {
	const lengths = list.map((item) => item.days).filter((days) => days > 0);
	const prices = list.map((item) => item.usdPrice).filter((price): price is number => price !== null);
	const countries = new Map<string, { slug: string; name: string }>();
	for (const item of list) for (const country of item.countries) if (!countries.has(country.slug)) countries.set(country.slug, country);
	const rank = (name: string) => {
		const i = (EAST_AFRICA_COUNTRIES as readonly string[]).indexOf(name);
		return i === -1 ? EAST_AFRICA_COUNTRIES.length : i;
	};
	return {
		count: list.length,
		days: lengths.length ? { min: Math.min(...lengths), max: Math.max(...lengths) } : null,
		fromUsd: prices.length ? Math.min(...prices) : null,
		places: routePlaces(list),
		countries: [...countries.values()].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
	};
}

/** "Tanzania", "Tanzania and Kenya", "Tanzania, Kenya and Uganda". */
export function countryWords(countries: { name: string }[]): string {
	const names = countries.map((country) => country.name);
	return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** "3 days", "1–4 days", "" when unknown. */
export function daySpan(days: CollectionSummary['days']): string {
	if (!days) return '';
	return days.min === days.max ? `${days.min} ${days.min === 1 ? 'day' : 'days'}` : `${days.min}–${days.max} days`;
}

/** "1-Day Safaris", "7-Day Safaris": the length page's name. */
export const lengthName = (days: number) => `${days}-Day Safaris`;

// ---------------------------------------------------------------------------
// Links from one collection to the others, worked out on the server from the
// whole catalogue so a link only leads to a page that exists.

/** A link to another list of safaris; `count` is how many of this page's safaris it covers. */
export type CollectionLink = { href: string; label: string; count?: number };

type StyleRecord = { id: string; name: string; slug: string };

/**
 * The places on a list's routes (summarize(list).places) as links, the most
 * visited first. A place leads to its own safaris page once the whole
 * catalogue (`all`) has enough safaris there, else to the tours list filtered
 * to it. Places without a published destination, and `exceptId`, are left out.
 */
export function placeLinks(places: CollectionSummary['places'], destinations: { id: string; slug: string }[], all: TourFacts[], exceptId = ''): CollectionLink[] {
	const slugs = new Map(destinations.filter((place) => place.slug).map((place) => [place.id, place.slug]));
	const totals = new Map(routePlaces(all).map((place) => [place.id, place.count]));
	return places
		.filter((place) => place.id !== exceptId && slugs.has(place.id))
		.map((place) => ({ href: placeSafarisLink({ id: place.id, slug: slugs.get(place.id) }, totals.get(place.id) ?? place.count), label: place.name, count: place.count }));
}

/**
 * The published styles among a list's safaris, with how many of them each
 * has, the most first (ties in the styles' own order). A safari whose style
 * is not published (a draft category) adds nothing.
 */
export function styleLinks(list: TourFacts[], styles: StyleRecord[]): CollectionLink[] {
	const counts = styleCounts(list);
	return styles
		.map((style, order) => ({ style, order, count: counts.get(style.id) ?? 0 }))
		.filter((item) => item.count > 0 && item.style.slug)
		.sort((a, b) => b.count - a.count || a.order - b.order)
		.map(({ style, count }) => ({ href: styleHref(style.slug), label: style.name, count }));
}

/** Every published style but `exceptSlug`, in the styles' own order: each has a page, with or without safaris. */
export const otherStyleLinks = (styles: StyleRecord[], exceptSlug = ''): CollectionLink[] =>
	styles.filter((style) => style.slug && style.slug !== exceptSlug).map((style) => ({ href: styleHref(style.slug), label: style.name }));

/** The lengths with a page of their own, shortest first, but `exceptDays`. */
export const lengthLinks = (all: TourFacts[], exceptDays = 0): CollectionLink[] =>
	indexableLengths(all)
		.filter((item) => item.days !== exceptDays)
		.map((item) => ({ href: lengthHref(item.days), label: lengthName(item.days), count: item.count }));

/**
 * The same safaris in the tours list's filter, to narrow or compare them:
 * /tours?category_id=…#tour-results, written by the filter's own query builder.
 */
export function toursFilterHref(query: Partial<Pick<TourQuery, 'styles' | 'places' | 'daysMin' | 'daysMax'>>): string {
	const params = tourQueryParams({ ...EMPTY_QUERY, ...query }).toString();
	return `/tours${params ? `?${params}` : ''}#tour-results`;
}
