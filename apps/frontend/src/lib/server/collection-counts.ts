import { countSafarisByPlace } from '$lib/collection-links';
import { allFacts } from '$lib/safari-collections';
import { allPublishedTours } from './tours';

const CACHE_MS = 5 * 60 * 1000;
let cached: { counts: Record<string, number>; until: number } | null = null;

/**
 * How many published safaris visit each place (by destination id), the number
 * each place's safaris page lists, for links that should lead there only once
 * the page exists (placeSafarisLink). Kept for five minutes. Null while the API
 * is down, so links fall back to the filtered tours list; a failed read is
 * never kept.
 */
export async function loadPlaceSafariCounts(fetch: typeof globalThis.fetch): Promise<Record<string, number> | null> {
	if (cached && cached.until > Date.now()) return cached.counts;
	const tours = await allPublishedTours(fetch).catch(() => null);
	if (!tours) return null;
	const counts = countSafarisByPlace(allFacts(tours));
	cached = { counts, until: Date.now() + CACHE_MS };
	return counts;
}
