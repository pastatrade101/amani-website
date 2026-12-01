import { error } from '@sveltejs/kit';
import { ApiError, apiGet } from '$lib/server/api';
import { readAllPages } from '$lib/sitemap';
import type { JournalCategory, JournalPost } from '$lib/journal';
import { journalCopy, type JournalCopy } from '$lib/journal-copy';
import type { Paginated } from '$lib/types/api';

export type JournalIndex = { categories: JournalCategory[]; posts: JournalPost[] };

/** The published topics and every published article's card; throws when the API can't be read. */
async function readJournalIndex(fetch: typeof globalThis.fetch): Promise<JournalIndex> {
	const [categories, posts] = await Promise.all([
		apiGet<Paginated<JournalCategory>>('blog-categories?status=published&limit=100', fetch).then((r) => r.items),
		readAllPages<JournalPost>((page) => apiGet<Paginated<JournalPost>>(`blog?view=card&limit=100&page=${page}`, fetch))
	]);
	return { categories, posts };
}

/**
 * The journal's published topics and article cards (no article bodies). One
 * read serves the front page, a topic page and an article's onward reading.
 * Without them the page has nothing to show: answer 503 so search engines
 * come back later instead of dropping the pages.
 */
export async function loadJournalIndex(fetch: typeof globalThis.fetch): Promise<JournalIndex> {
	try {
		return await readJournalIndex(fetch);
	} catch {
		error(503, 'The travel journal is unavailable for a moment. Please try again shortly.');
	}
}

const CARDS_CACHE_MS = 5 * 60 * 1000;
let cachedCards: { value: JournalIndex; until: number } | null = null;
let pendingCards: Promise<JournalIndex | null> | null = null;
// Bumped by every invalidateJournalCards(). A read that started before a CMS
// save must not keep the pre-save cards it is still holding.
let cardsGeneration = 0;

/**
 * The same topics and cards for other pages' "from the journal" reading
 * (articlesMentioning in lib/journal), kept for five minutes so a busy page
 * reads them once, or until a CMS save empties them (invalidateJournalCards). Those pages stand without the journal: null when it can't
 * be read, never an error, and a failed read is never kept.
 */
export async function loadJournalCards(fetch: typeof globalThis.fetch): Promise<JournalIndex | null> {
	if (cachedCards && cachedCards.until > Date.now()) return cachedCards.value;
	// Requests arriving together share one read.
	if (pendingCards) return pendingCards;
	const startedAt = cardsGeneration;
	const read: Promise<JournalIndex | null> = readJournalIndex(fetch)
		.then((value) => {
			if (cardsGeneration === startedAt) cachedCards = { value, until: Date.now() + CARDS_CACHE_MS };
			return value;
		})
		.catch(() => null)
		.finally(() => {
			// A read started after a CMS save may already have taken this one's place.
			if (pendingCards === read) pendingCards = null;
		});
	pendingCards = read;
	return read;
}

/**
 * Forget the cards after a CMS save that changes the journal or what it links
 * to (lib/cms-writes), so the next page reads them fresh. Pages already
 * waiting on a read keep its answer; nothing read before the save is kept.
 */
export function invalidateJournalCards(): void {
	cachedCards = null;
	pendingCards = null;
	cardsGeneration += 1;
}

/** One published article with its text, or null when there is no such article. */
export async function loadJournalPost(slug: string, fetch: typeof globalThis.fetch): Promise<JournalPost | null> {
	try {
		return await apiGet<JournalPost>(`blog/${encodeURIComponent(slug)}`, fetch);
	} catch (cause) {
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 400)) return null;
		error(503, 'The travel journal is unavailable for a moment. Please try again shortly.');
	}
}

/** The journal's wording from Settings → Travel journal; the built-in wording when the settings can't be read. */
export async function loadJournalCopy(fetch: typeof globalThis.fetch): Promise<JournalCopy> {
	const settings = await apiGet<Record<string, unknown>>('public/settings', fetch).catch(() => null);
	return journalCopy(settings);
}
