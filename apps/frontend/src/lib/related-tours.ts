/**
 * What a safari page (/tours/{slug}) links on to, worked out on the server
 * from the whole published catalogue: the safaris most like it, its own style
 * and length pages, and the "Keep exploring" groups. A collection page is only
 * linked once it exists (and, in the onward groups, once it is worth
 * indexing), by the same thresholds as safari-collections.ts. Nothing here is
 * written for the page: names, slugs and counts all come from the records.
 */
import { isIndexable, lengthHref, lengthName, placeSafarisLink, styleHref, type CatalogueCounts, type CollectionLink } from './safari-collections';
import { tourFacts, type TourFacts } from './tour-filter';
import type { Tour } from './types/api';

/** How far apart two lengths can count against a match; an unknown length counts as this far. */
const MAX_DAY_GAP = 6;

/**
 * The facts of the safari being shown, always built from its fresh record.
 * The catalogue is kept for five minutes, so its copy can still carry the
 * length, places or style from before an edit, while the hero already shows
 * the new ones. The catalogue only lends the safari its position (one
 * published since it was read goes last), so ties sort as on the lists.
 * relatedTours leaves the catalogue's own copy out by id.
 */
export function currentFacts(tour: Tour, catalogue: TourFacts[] | null | undefined): TourFacts {
	const listed = catalogue?.find((item) => item.tour.id === tour.id);
	return tourFacts(tour, listed ? listed.index : (catalogue?.length ?? 0));
}

/**
 * The safaris most like `current`, best first: each stop the two share scores
 * 3, the same style 2, and every day of difference (up to six) takes 0.25
 * off. A safari must share a stop or the style to count at all, the safari
 * itself never does, and equal scores keep the catalogue's order.
 */
export function relatedTours(current: TourFacts, all: TourFacts[], limit = 3): TourFacts[] {
	if (limit <= 0) return [];
	const scored: { item: TourFacts; score: number; order: number }[] = [];
	all.forEach((item, order) => {
		if (item.tour.id === current.tour.id) return;
		let shared = 0;
		for (const id of item.placeIds) if (current.placeIds.has(id)) shared += 1;
		const sameStyle = current.style !== null && item.style === current.style;
		if (!shared && !sameStyle) return;
		const gap = current.days > 0 && item.days > 0 ? Math.min(Math.abs(item.days - current.days), MAX_DAY_GAP) : MAX_DAY_GAP;
		scored.push({ item, score: shared * 3 + (sameStyle ? 2 : 0) - gap * 0.25, order });
	});
	return scored
		.sort((a, b) => b.score - a.score || a.order - b.order)
		.slice(0, limit)
		.map(({ item }) => item);
}

type StyleRecord = { id: string; name: string; slug?: string | null };
type PlaceRecord = { id: string; name: string; slug?: string | null };

/** A safari's own style: its page and how many published safaris it has (0 while the counts are unknown). */
export type TourStyle = { id: string; name: string; href: string; count: number };

/**
 * The safari's style when that style is published with a slug (its page
 * always exists, so the breadcrumb and the facts may link it whatever its
 * count). Matched by the tour's category id, else by the category's slug.
 */
export function tourStyle(
	tour: { category_id?: string | null; tour_categories?: { slug?: string | null } | null },
	categories: StyleRecord[],
	counts: CatalogueCounts | null
): TourStyle | null {
	const slug = tour.tour_categories?.slug?.trim();
	const match = (tour.category_id ? categories.find((item) => item.id === tour.category_id) : undefined) ?? (slug ? categories.find((item) => item.slug?.trim() === slug) : undefined);
	const own = match?.slug?.trim();
	if (!match || !own) return null;
	return { id: match.id, name: match.name, href: styleHref(own), count: counts?.styles[match.id] ?? 0 };
}

/** The page for safaris of `days` days, only while it is worth indexing; null otherwise (and while counts are unknown). */
export function tourLength(days: number, counts: CatalogueCounts | null): { days: number; href: string; count: number } | null {
	if (!(days > 0) || !counts) return null;
	const count = counts.lengths.find((item) => item.days === days)?.count ?? 0;
	return isIndexable(count) ? { days, href: lengthHref(days), count } : null;
}

/** How many "Places to add" the explore section offers. */
export const EXPLORE_PLACES = 7;

export type ExploreGroups = { length: CollectionLink[]; styles: CollectionLink[]; places: CollectionLink[] };

/**
 * "Keep exploring" under a safari, each group from the catalogue's counts:
 * - length: the page of safaris as long as this one, once it is worth indexing;
 * - styles: the other published styles with enough safaris to be worth
 *   indexing, in the styles' own order;
 * - places: up to seven published places the route leaves out that have at
 *   least one safari, the most safaris first (ties in the places' own order),
 *   each to its safaris page or, below the threshold, the filtered tours list.
 * Every group is empty while the counts are unknown.
 */
export function exploreGroups(input: {
	days: number;
	styleId: string | null;
	routeIds: Iterable<string>;
	counts: CatalogueCounts | null;
	categories: StyleRecord[];
	destinations: PlaceRecord[];
}): ExploreGroups {
	const { counts } = input;
	if (!counts) return { length: [], styles: [], places: [] };
	const length = tourLength(input.days, counts);
	const route = new Set(input.routeIds);
	const styles = input.categories
		.map((style) => ({ style, slug: style.slug?.trim() ?? '', count: counts.styles[style.id] ?? 0 }))
		.filter((item) => item.slug && item.style.id !== input.styleId && isIndexable(item.count))
		.map(({ style, slug, count }) => ({ href: styleHref(slug), label: style.name, count }));
	const places = input.destinations
		.map((place, order) => ({ place, order, slug: place.slug?.trim() ?? '', count: counts.places[place.id] ?? 0 }))
		.filter((item) => item.slug && item.count > 0 && !route.has(item.place.id))
		.sort((a, b) => b.count - a.count || a.order - b.order)
		.slice(0, EXPLORE_PLACES)
		.map(({ place, slug, count }) => ({ href: placeSafarisLink({ id: place.id, slug }, count), label: place.name, count }));
	return { length: length ? [{ href: length.href, label: lengthName(length.days), count: length.count }] : [], styles, places };
}

/** What the safari page shows of its onward links. */
export type TourLinks = {
	/** The breadcrumb's middle step and the hero's "Safari style" fact. */
	style: { name: string; href: string } | null;
	/** The hero's duration, linked while its length page is worth indexing. */
	length: { days: number; href: string } | null;
	/** Under the similar safaris: the style's page once it has enough safaris, else every tour. */
	more: { href: string; label: string };
	explore: ExploreGroups;
};

/**
 * Everything the safari page links to beyond its own records. `days` is the
 * length the catalogue files the safari under (TourFacts.days); `routeIds`
 * are the places it visits, so "Places to add" leaves them out.
 */
export function tourLinks(input: {
	tour: { category_id?: string | null; tour_categories?: { slug?: string | null } | null };
	days: number;
	routeIds: Iterable<string>;
	counts: CatalogueCounts | null;
	categories: StyleRecord[];
	destinations: PlaceRecord[];
}): TourLinks {
	const style = tourStyle(input.tour, input.categories, input.counts);
	const length = tourLength(input.days, input.counts);
	return {
		style: style && { name: style.name, href: style.href },
		length: length && { days: length.days, href: length.href },
		more: style && isIndexable(style.count) ? { href: style.href, label: `More ${style.name}` } : { href: '/tours', label: 'View more tours' },
		explore: exploreGroups({ days: input.days, styleId: style?.id ?? input.tour.category_id ?? null, routeIds: input.routeIds, counts: input.counts, categories: input.categories, destinations: input.destinations })
	};
}
