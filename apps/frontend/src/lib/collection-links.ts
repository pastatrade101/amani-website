/**
 * How the rest of the site reaches the safari collection pages, and which of
 * them a filtered tours list names as its canonical address. Which pages exist,
 * and from how many safaris, is decided in safari-collections.ts.
 */
import { isIndexable, lengthHref, lengthList, placeList, placeSafarisHref, styleHref, styleList } from './safari-collections';
import { isFiltered, type TourFacts, type TourQuery } from './tour-filter';

type Named = { id: string; slug?: string | null };

/**
 * A published safari style's own page, whatever its count (the page carries
 * the style's guide). A style without a slug keeps the filtered tours list.
 * Pass only published categories: an unpublished one has no page.
 */
export function styleLink(category: Named, hash = ''): string {
	const slug = category.slug?.trim();
	return slug ? styleHref(slug) : `/tours?category_id=${encodeURIComponent(category.id)}${hash}`;
}

/**
 * How many published safaris visit each place, by destination id: the number
 * that place's safaris page lists (placeList's matching, every place on the
 * route), so a link can lead there only once the page exists.
 */
export function countSafarisByPlace(facts: TourFacts[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const item of facts) for (const id of item.placeIds) counts[id] = (counts[id] ?? 0) + 1;
	return counts;
}

/**
 * The canonical address of a tours list. A list filtered to exactly one style,
 * one place or one length (the sort order aside) is that collection's page,
 * once the page is indexable; every other list is /tours.
 */
export function toursCanonical(query: TourQuery, facts: TourFacts[], lists: { categories: Named[]; destinations: Named[] }): string {
	const { styles, places, daysMin, daysMax } = query;
	if (isFiltered({ ...query, styles: [], places: [], daysMin: null, daysMax: null })) return '/tours';
	const slugOf = (items: Named[], id: string) => items.find((item) => item.id === id)?.slug?.trim() || '';
	const noDays = daysMin === null && daysMax === null;
	if (styles.length === 1 && !places.length && noDays) {
		const slug = slugOf(lists.categories, styles[0]);
		return slug && isIndexable(styleList(facts, styles[0]).length) ? styleHref(slug) : '/tours';
	}
	if (places.length === 1 && !styles.length && noDays) {
		const slug = slugOf(lists.destinations, places[0]);
		return slug && isIndexable(placeList(facts, places[0]).length) ? placeSafarisHref(slug) : '/tours';
	}
	if (!styles.length && !places.length && daysMin !== null && daysMin === daysMax) {
		return isIndexable(lengthList(facts, daysMin).length) ? lengthHref(daysMin) : '/tours';
	}
	return '/tours';
}
