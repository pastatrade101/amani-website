import { error } from '@sveltejs/kit';
import { ApiError, apiGet } from '$lib/server/api';
import { readAllPages } from '$lib/sitemap';
import type { JournalCategory, JournalPost } from '$lib/journal';
import { journalCopy, type JournalCopy } from '$lib/journal-copy';
import type { Paginated } from '$lib/types/api';

/**
 * The journal's published topics and article cards (no article bodies). One
 * read serves the front page, a topic page and an article's onward reading.
 * Without them the page has nothing to show: answer 503 so search engines
 * come back later instead of dropping the pages.
 */
export async function loadJournalIndex(fetch: typeof globalThis.fetch): Promise<{ categories: JournalCategory[]; posts: JournalPost[] }> {
	try {
		const [categories, posts] = await Promise.all([
			apiGet<Paginated<JournalCategory>>('blog-categories?status=published&limit=100', fetch).then((r) => r.items),
			readAllPages<JournalPost>((page) => apiGet<Paginated<JournalPost>>(`blog?view=card&limit=100&page=${page}`, fetch))
		]);
		return { categories, posts };
	} catch {
		error(503, 'The travel journal is unavailable for a moment. Please try again shortly.');
	}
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
