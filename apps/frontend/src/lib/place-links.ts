/**
 * Onward links from the place pages (a destination's guide, its safaris page,
 * a country page and a stay): which pages to link and in what order. Every
 * list is built from published records and the catalogue's counts, and a
 * link only leads to a page that exists and is worth indexing (the rules in
 * safari-collections.ts).
 */
import { countryHref, DEFAULT_COUNTRY, isHomeCountry, toEastAfricaCountry } from './countries';
import { destinationHref } from './destination-content';
import { circuitFor, shortPlaceName } from './home-content';
import { isIndexable, lengthCounts, lengthHref, lengthName, placeSafarisLink, styleHref, styleLinks, type CollectionLink } from './safari-collections';
import { EMPTY_QUERY, tourQueryParams, type TourFacts } from './tour-filter';

type PlaceRecord = { id: string; name: string; slug: string; country?: string | null; region?: string | null };
type StyleRecord = { id: string; name: string; slug: string };

/** Suffixes a place is often written without ("Serengeti" for Serengeti National Park). */
const SUFFIX = /\s+(national park|conservation area|game reserve|marine park|marine reserve|nature reserve|forest reserve|crater)$/i;

/**
 * The ways an article might name a place: its full name, then its short form
 * when that is a different word of at least five letters ("Serengeti",
 * "Ngorongoro", "Kilimanjaro" for Mount Kilimanjaro). Town names have no
 * suffix, so they are never shortened; a short form under five letters
 * ("Meru") would match too much.
 */
export function placeNames(name: string): string[] {
	const full = String(name ?? '').replace(/\s+/g, ' ').trim();
	if (!full) return [];
	const short = full.replace(SUFFIX, '').replace(/^mount\s+/i, '').trim();
	return short.length >= 5 && short.toLowerCase() !== full.toLowerCase() ? [full, short] : [full];
}

/**
 * The country page a place's breadcrumb steps through (/destinations/kenya),
 * or null when its country has none. A blank country is Tanzania, as on the
 * country pages themselves; a country outside the East African list has no page.
 */
export function placeCountry(country: unknown): { name: string; href: string } | null {
	const name = isHomeCountry(country) ? DEFAULT_COUNTRY : toEastAfricaCountry(country);
	return name ? { name, href: countryHref(name) } : null;
}

/** Which part of the country a place is in: the site's circuit when it knows one, else the stored region. */
function regionKey(place: PlaceRecord): string {
	const circuit = circuitFor({ ...place, country: place.country ?? undefined });
	if (circuit !== 'other') return `circuit:${circuit}`;
	const region = place.region?.trim().toLowerCase();
	return region ? `region:${region}` : '';
}

const countryKey = (country: unknown) => (isHomeCountry(country) ? DEFAULT_COUNTRY : (toEastAfricaCountry(country) ?? String(country).trim().toLowerCase()));

/**
 * Up to `limit` other published places, each to its guide: those in the same
 * region first, then the same country, then the rest; within each, the places
 * most safaris visit first (`counts`, by destination id; null keeps the
 * published order) and ties in the published order. Places without a slug
 * have no guide and are left out.
 */
export function morePlaceLinks(place: PlaceRecord, destinations: PlaceRecord[], counts: Record<string, number> | null, limit = 8): CollectionLink[] {
	const region = regionKey(place);
	const country = countryKey(place.country);
	const nearness = (other: PlaceRecord) => (region && regionKey(other) === region ? 0 : countryKey(other.country) === country ? 1 : 2);
	return destinations
		.map((other, order) => ({ other, order }))
		.filter(({ other }) => other.id !== place.id && other.slug?.trim() && other.name?.trim() && other.slug !== place.slug)
		.map(({ other, order }) => ({ other, order, rank: nearness(other), count: counts?.[other.id] ?? 0 }))
		.sort((a, b) => a.rank - b.rank || b.count - a.count || a.order - b.order)
		.slice(0, Math.max(0, limit))
		.map(({ other }) => ({ href: destinationHref(other), label: other.name.trim() }));
}

/**
 * The link to every safari that visits a place, named for the place: its own
 * safaris page once it has enough, else the tours list filtered to it. Null
 * when no safari goes there, or the count can't be read.
 */
export function placeSafarisTile(place: { id: string; name: string; slug?: string | null }, count: number | null): CollectionLink | null {
	if (!count || count < 1) return null;
	return { href: placeSafarisLink(place, count), label: `All ${shortPlaceName(place.name)} safaris`, count };
}

/**
 * The published styles among a list's safaris (styleLinks: how many of the
 * list each has, the most first) that are worth an onward link: only those
 * with at least COLLECTION_MIN_TOURS published safaris in all (`styleTotals`,
 * by category id), so a thin, noindex style page is never linked from here.
 */
export function indexableStyleLinks(list: TourFacts[], styles: StyleRecord[], styleTotals: Record<string, number>): CollectionLink[] {
	return styleLinks(list, styles.filter((style) => isIndexable(styleTotals[style.id] ?? 0)));
}

/**
 * The lengths among a list's safaris that have a page of their own (enough
 * safaris of that length in `all`), shortest first, each with how many of the
 * list it covers.
 */
export function lengthLinksAmong(list: TourFacts[], all: TourFacts[]): CollectionLink[] {
	const totals = new Map(lengthCounts(all).map((item) => [item.days, item.count]));
	return lengthCounts(list)
		.filter((item) => isIndexable(totals.get(item.days) ?? 0))
		.map((item) => ({ href: lengthHref(item.days), label: lengthName(item.days), count: item.count }));
}

/** Every safari in a country: the tours list filtered by the country facet (/tours?country=kenya#tour-results). */
export function countrySafarisHref(countrySlug: string): string {
	const params = tourQueryParams({ ...EMPTY_QUERY, countries: countrySlug ? [countrySlug] : [] }).toString();
	return `/tours${params ? `?${params}` : ''}#tour-results`;
}

/**
 * Where a style named in an onward list leads: its own page when the style is
 * published (in `published`, with a slug) and has enough safaris to be worth
 * indexing (`styleTotals`; null while the catalogue can't be read). Otherwise
 * '' and the name stays plain text.
 */
export function onwardStyleHref(id: string, published: { id: string; slug?: string | null }[], styleTotals: Record<string, number> | null): string {
	const style = published.find((item) => item.id === id);
	const slug = style?.slug?.trim();
	if (!slug || !styleTotals || !isIndexable(styleTotals[id] ?? 0)) return '';
	return styleHref(slug);
}
