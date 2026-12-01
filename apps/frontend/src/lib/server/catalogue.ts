import { allFacts, catalogueCounts, type CatalogueCounts } from '$lib/safari-collections';
import type { TourFacts } from '$lib/tour-filter';
import type { Tour } from '$lib/types/api';
import { allPublishedTours } from './tours';

const CACHE_MS = 5 * 60 * 1000;

export type Catalogue = { tours: Tour[]; facts: TourFacts[]; counts: CatalogueCounts };

let cached: { value: Catalogue; until: number } | null = null;
let pending: Promise<Catalogue | null> | null = null;
// Bumped by every invalidateCatalogue(). A read that started before a CMS save
// must not keep the pre-save safaris it is still holding.
let generation = 0;

/**
 * Every published safari with its filter facts and the counts the site's
 * links follow (which style, length and place pages exist), read once and kept
 * for five minutes or until a CMS save empties it (invalidateCatalogue): the
 * header, footer and onward links of every page use it, so one read serves
 * them all. Null while the API is down (links then fall back to the filtered
 * tours list); a failed read is never kept. Pages whose list must be current
 * to the second (/tours, the collection pages) still read the tours themselves.
 */
export async function loadCatalogue(fetch: typeof globalThis.fetch): Promise<Catalogue | null> {
	if (cached && cached.until > Date.now()) return cached.value;
	// Requests arriving together share one read.
	if (pending) return pending;
	const startedAt = generation;
	const read: Promise<Catalogue | null> = allPublishedTours(fetch)
		.catch(() => null)
		.then((tours) => {
			if (!tours) return null;
			const facts = allFacts(tours);
			const value = { tours, facts, counts: catalogueCounts(facts) };
			if (generation === startedAt) cached = { value, until: Date.now() + CACHE_MS };
			return value;
		})
		.finally(() => {
			// A read started after a CMS save may already have taken this one's place.
			if (pending === read) pending = null;
		});
	pending = read;
	return read;
}

/**
 * Forget the catalogue after a CMS save that changes safaris, their places or
 * styles (lib/cms-writes), so the next page reads it fresh and stops linking
 * to a safari that was just unpublished or renamed. Pages already waiting on a
 * read keep its answer; nothing read before the save is kept.
 */
export function invalidateCatalogue(): void {
	cached = null;
	pending = null;
	generation += 1;
}
