/**
 * The site-wide links to the safari collection pages: the footer, the header's
 * phone menu and the tours page's "Browse safaris" block. Each list is built
 * from the catalogue counts (safari-collections.ts), so a link only leads to a
 * page that exists and is worth indexing (COLLECTION_MIN_TOURS safaris or
 * more). Without counts (the API is down) those links are left out, and the
 * rest of the footer stays as it is.
 */
import { countryGroups, homeFirst } from './countries';
import { destinationHref } from './destination-content';
import { GUIDE_PAGE_KEYS, GUIDE_PATH } from './home-content';
import { isIndexable, lengthHref, lengthName, placeSafarisHref, styleHref, type CatalogueCounts, type CollectionLink } from './safari-collections';

type Style = { id: string; name: string; slug?: string | null };
type Place = { id: string; name: string; slug?: string | null; country?: string | null };

/** How many safari styles the footer and the phone menu name. */
export const MENU_STYLES = 8;

/**
 * Records (styles or places) with a page of their own: a slug and enough
 * safaris (`counted[id]`), the most safaris first, ties in the records' own
 * order. One link per address.
 */
function countedLinks<T extends { id: string; name: string; slug?: string | null }>(items: T[], counted: Record<string, number> | undefined, href: (slug: string) => string, max: number): CollectionLink[] {
	if (!counted) return [];
	const ranked = items
		.map((item, order) => ({ item, order, slug: item.slug?.trim() ?? '', count: counted[item.id] ?? 0 }))
		.filter(({ slug, count }) => slug && isIndexable(count))
		.sort((a, b) => b.count - a.count || a.order - b.order);
	const links = new Map<string, CollectionLink>();
	for (const { item, slug, count } of ranked) {
		const link = { href: href(slug), label: item.name, count };
		if (!links.has(link.href)) links.set(link.href, link);
	}
	return [...links.values()].slice(0, max);
}

/** Published styles whose page lists enough safaris, the most first. Pass only published categories. */
export const styleLinksByCount = (categories: Style[], counts: CatalogueCounts | null, max = Infinity): CollectionLink[] =>
	countedLinks(categories, counts?.styles, styleHref, max);

/** The lengths with a page of their own ("7-Day Safaris"), shortest first. */
export const lengthPageLinks = (counts: CatalogueCounts | null): CollectionLink[] =>
	(counts?.lengths ?? [])
		.filter((item) => item.days > 0 && isIndexable(item.count))
		.sort((a, b) => a.days - b.days)
		.map(({ days, count }) => ({ href: lengthHref(days), label: lengthName(days), count }));

/**
 * The places with the most safaris first (counts.places), ties in the order
 * given; all of them in the order given while the counts can't be read.
 */
export function bySafaris<T extends { id: string }>(places: T[], counts: CatalogueCounts | null): T[] {
	const counted = counts?.places;
	if (!counted) return places;
	return places
		.map((place, order) => ({ place, order, count: counted[place.id] ?? 0 }))
		.sort((a, b) => b.count - a.count || a.order - b.order)
		.map(({ place }) => place);
}

/** Published places whose own safaris page lists enough safaris, the most first. Pass only published destinations. */
export const placePageLinks = (destinations: Place[], counts: CatalogueCounts | null, max = Infinity): CollectionLink[] =>
	countedLinks(destinations, counts?.places, placeSafarisHref, max);

export type LinkGroup = { id: string; title: string; links: CollectionLink[] };

/**
 * The tours page's "Browse safaris" block: every style, length and place
 * page, each with its count. Groups without a page are left out.
 */
export function browseGroups(categories: Style[], destinations: Place[], counts: CatalogueCounts | null): LinkGroup[] {
	return [
		{ id: 'styles', title: 'By style', links: styleLinksByCount(categories, counts) },
		{ id: 'lengths', title: 'By length', links: lengthPageLinks(counts) },
		{ id: 'places', title: 'By place', links: placePageLinks(destinations, counts) }
	].filter((group) => group.links.length);
}

/** Counts in the catalogue's shape, not some other number a page calls `counts`. */
function isCatalogueCounts(value: unknown): value is CatalogueCounts {
	const counts = value as Partial<CatalogueCounts> | null | undefined;
	return typeof counts?.styles === 'object' && counts.styles !== null && Array.isArray(counts.lengths) && typeof counts.places === 'object' && counts.places !== null;
}

/**
 * What the header and footer read from any page's data: pages pass the site
 * chrome either under `chrome` or spread into their data (the home page builds
 * the same fields itself). A page that passes `chrome` is read from it alone:
 * its own top-level fields can mean something else (the about page's `counts`
 * are its tours, stays and places totals), and reading them while the
 * catalogue is down would pass those off as the catalogue's. `reference` marks
 * the built-in stand-in places shown while the API is down, which have no
 * pages to link.
 */
export function chromeLinksData(data: Record<string, unknown> | null | undefined): { counts: CatalogueCounts | null; categories: Style[]; reference: boolean } {
	const chrome = data?.chrome;
	const source = (chrome && typeof chrome === 'object' ? chrome : (data ?? {})) as Record<string, unknown>;
	return {
		counts: isCatalogueCounts(source.counts) ? source.counts : null,
		categories: Array.isArray(source.categories) ? (source.categories as Style[]) : [],
		reference: Boolean(source.destinationsAreReference)
	};
}

/** `contact` links also clear the enquiry form's interest. */
export type FooterLink = { label: string; href: string; contact?: boolean };
export type FooterGroup = { id: string; title: string; links: FooterLink[] };

export type FooterInput = {
	/** The homepage sections switched on (and the journal once it has an article). */
	visible: string[];
	/** The sections on this page; left out on the home page, where every anchor is local. */
	onPage?: string[];
	destinations: Place[];
	reference?: boolean;
	categories: Style[];
	counts: CatalogueCounts | null;
};

/**
 * The footer's link columns. Pages are linked whatever the homepage toggles
 * say (a place's guide exists while the place is published); only anchors into
 * the home page (/#experiences) and the guide's sections follow them.
 */
export function footerGroups({ visible, onPage, destinations, reference = false, categories, counts }: FooterInput): FooterGroup[] {
	// Without onPage this is the home page; elsewhere a section missing from the page links home.
	const anchor = (id: string) => (!onPage || onPage.includes(id) ? `#${id}` : `/#${id}`);
	// The planning guides live on their own page.
	const guide = (id: string) => (onPage?.includes(id) ? `#${id}` : `${GUIDE_PATH}#${id}`);
	const plain = ({ href, label }: CollectionLink): FooterLink => ({ href, label });

	const safaris: FooterLink[] = [
		{ label: 'All safari tours', href: '/tours' },
		...styleLinksByCount(categories, counts, MENU_STYLES).map(plain),
		...(visible.includes('experiences') ? [{ label: 'Safari experiences', href: anchor('experiences') }] : []),
		{ label: 'Where to stay', href: '/stays' }
	];
	const lengths = lengthPageLinks(counts).map(plain);
	// With places in several countries, the countries lead. Then the place
	// guides, the most safaris first, so the few links name the places most
	// trips visit rather than whichever the API happens to list first (ties,
	// and every place while the counts can't be read, keep Tanzania's first).
	const published = reference ? [] : destinations.filter((place) => place.slug?.trim());
	const countries = countryGroups(published);
	const places: FooterLink[] = [
		...[
			...(countries.length > 1 ? countries.map((country) => ({ label: country.name, href: country.href })) : []),
			...bySafaris(homeFirst(published), counts).map((place) => ({ label: place.name, href: destinationHref({ slug: place.slug!.trim() }) }))
		].slice(0, 6),
		{ label: 'All destinations', href: '/destinations' }
	];
	const plan: FooterLink[] = [
		...(GUIDE_PAGE_KEYS.some((key) => visible.includes(key)) ? [{ label: 'Safari guide', href: GUIDE_PATH }] : []),
		...(visible.includes('journal') ? [{ label: 'Travel journal', href: '/blog' }] : []),
		...(visible.includes('cost_ranges') ? [{ label: 'Safari costs', href: guide('cost-ranges') }] : []),
		...(visible.includes('safari_duration') ? [{ label: 'How long to stay', href: guide('safari-duration') }] : []),
		...(visible.includes('safari_day') ? [{ label: 'A day on safari', href: guide('safari-day') }] : []),
		...(visible.includes('when_to_go') ? [{ label: 'Best time to visit', href: anchor('when-to-go') }] : []),
		...(visible.includes('faq') ? [{ label: 'Your questions answered', href: guide('safari-questions') }] : []),
		...(visible.includes('why_us') ? [{ label: 'Why Key2africa', href: guide('why-key2africa') }] : []),
		{ label: 'About us', href: '/about' },
		{ label: 'Contact us', href: '/contact', contact: true }
	];
	return [
		{ id: 'safaris', title: 'Safaris', links: safaris },
		{ id: 'lengths', title: 'Safaris by length', links: lengths },
		{ id: 'places', title: 'Destinations', links: places },
		{ id: 'plan', title: 'Plan your trip', links: plan }
	].filter((group) => group.links.length);
}
