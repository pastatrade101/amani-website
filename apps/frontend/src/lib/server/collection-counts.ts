import { loadCatalogue } from './catalogue';

/**
 * How many published safaris visit each place (by destination id), the number
 * each place's safaris page lists, for links that should lead there only once
 * the page exists (placeSafarisLink). From the five-minute catalogue. Null
 * while the API is down, so links fall back to the filtered tours list.
 */
export async function loadPlaceSafariCounts(fetch: typeof globalThis.fetch): Promise<Record<string, number> | null> {
	return (await loadCatalogue(fetch))?.counts.places ?? null;
}
