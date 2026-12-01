import type { Stay } from './types/api.js';

/** What the plain stay-name lists need of each published stay. */
export type StayIndexEntry = { id: string; name: string; slug: string; destination_id: string | null };

/** One linked stay name. */
export type StayNameLink = { id: string; name: string; href: string };

/**
 * The published stays the API listed, cut down to what a name list needs:
 * only stays with a real name and a slug (no public page otherwise, so nothing
 * to link), once each, and never a stay the payload marks as anything but
 * published.
 */
export function stayIndexEntries(stays: readonly (Stay & { status?: string | null })[]): StayIndexEntry[] {
	const seen = new Set<string>();
	const entries: StayIndexEntry[] = [];
	for (const stay of stays) {
		const name = stay.name?.trim() ?? '';
		const slug = stay.slug?.trim() ?? '';
		if (!stay.id || !name || !slug || seen.has(stay.id)) continue;
		if (stay.status && stay.status !== 'published') continue;
		seen.add(stay.id);
		entries.push({ id: stay.id, name, slug, destination_id: stay.destination_id ?? null });
	}
	return entries;
}

/** A stay's public page. */
export const stayHref = (slug: string) => `/stays/${encodeURIComponent(slug)}`;

/** The nearby stays a stay page shows as cards: up to three others. */
export function shownNearbyStays<T extends { id: string }>(stay: { id: string; nearby_stays?: T[] | null }): T[] {
	return (stay.nearby_stays ?? []).filter((other) => other.id !== stay.id).slice(0, 3);
}

/**
 * Every published stay at a place (by its destination id), A to Z, as name
 * links, leaving out the ones the page already shows (`exclude`: the stay
 * itself, its cards). Empty without a place or while the index can't be read.
 */
export function staysAtPlace(index: readonly StayIndexEntry[] | null, destinationId: string | null | undefined, exclude: Iterable<string> = []): StayNameLink[] {
	if (!index || !destinationId) return [];
	const skip = new Set(exclude);
	const slugs = new Set<string>();
	return index
		.filter((entry) => entry.destination_id === destinationId && !skip.has(entry.id) && !slugs.has(entry.slug) && Boolean(slugs.add(entry.slug)))
		.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }) || a.slug.localeCompare(b.slug))
		.map((entry) => ({ id: entry.id, name: entry.name, href: stayHref(entry.slug) }));
}
