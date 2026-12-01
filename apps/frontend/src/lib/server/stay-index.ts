import { apiGet } from './api';
import { stayIndexEntries, type StayIndexEntry } from '$lib/stay-links';
import type { Paginated, Stay } from '$lib/types/api';

const CACHE_MS = 5 * 60 * 1000;
/** The API's page cap. */
const PAGE_SIZE = 100;
/** Far beyond any real collection; only stops a broken total from looping on. */
const MAX_PAGES = 50;

let cached: { value: StayIndexEntry[]; until: number } | null = null;
let pending: Promise<StayIndexEntry[] | null> | null = null;
// Bumped by every invalidateStayIndex(): a read that started before a CMS save
// must not keep the pre-save stays it is still holding.
let generation = 0;

const page = (n: number, fetch: typeof globalThis.fetch) => apiGet<Paginated<Stay>>(`lodges?status=published&limit=${PAGE_SIZE}&page=${n}`, fetch);

async function readAll(fetch: typeof globalThis.fetch): Promise<StayIndexEntry[]> {
	const first = await page(1, fetch);
	const pages = Math.min(MAX_PAGES, Math.max(1, first.pagination.totalPages || 1));
	// Any page that fails fails the whole read: a partial list would silently drop stays' links.
	const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2, fetch).then((result) => result.items)));
	return stayIndexEntries([...first.items, ...rest.flat()]);
}

/**
 * Every published stay's id, name, slug and destination, for the plain name
 * lists that link each stay from its place guide and from the other stays
 * there. Read once and kept for five minutes; requests arriving together share
 * one read. Null while the API is down, and a failed read is never kept.
 */
export async function loadStayIndex(fetch: typeof globalThis.fetch): Promise<StayIndexEntry[] | null> {
	if (cached && cached.until > Date.now()) return cached.value;
	if (pending) return pending;
	const startedAt = generation;
	const read: Promise<StayIndexEntry[] | null> = readAll(fetch)
		.then((value) => {
			if (generation === startedAt) cached = { value, until: Date.now() + CACHE_MS };
			return value;
		})
		.catch(() => null)
		.finally(() => {
			if (pending === read) pending = null;
		});
	pending = read;
	return read;
}

/** Forget the index after a CMS save that publishes, renames or moves a stay. */
export function invalidateStayIndex(): void {
	cached = null;
	pending = null;
	generation += 1;
}
