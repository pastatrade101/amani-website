import { apiGet } from '$lib/server/api';
import { countryGroups, toEastAfricaCountry } from '$lib/countries';
import { readAllPages } from '$lib/sitemap';
import type { Paginated } from '$lib/types/api';

const CACHE_MS = 10 * 60 * 1000;
let cached: { countries: string[]; until: number } | null = null;

/**
 * The countries the company has published destinations in, Tanzania first:
 * the site-wide Organization's areaServed. Read at most once every ten
 * minutes; a failed read throws and is not cached.
 */
export async function servedCountries(fetch: typeof globalThis.fetch): Promise<string[]> {
	if (cached && cached.until > Date.now()) return cached.countries;
	const places = await readAllPages<{ country?: string | null }>((page) =>
		apiGet<Paginated<{ country?: string | null }>>(`destinations?status=published&limit=100&page=${page}`, fetch)
	);
	const countries = countryGroups(places)
		.map((group) => group.name)
		.filter((name) => toEastAfricaCountry(name) !== null);
	cached = { countries, until: Date.now() + CACHE_MS };
	return countries;
}
