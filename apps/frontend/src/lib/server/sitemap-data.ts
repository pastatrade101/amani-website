import { apiGet } from '$lib/server/api';
import { readAllPages } from '$lib/sitemap';
import { sitePages, type SitePage, type SitePageLists } from '$lib/site-pages';
import type { Paginated } from '$lib/types/api';

const CACHE_MS = 10 * 60 * 1000;
let cached: { lists: SitePageLists; pages: SitePage[]; until: number } | null = null;

/**
 * The published CMS lists every public page is built from (the sitemaps and
 * /llms.txt), kept for ten minutes. A list that fails comes back empty with
 * `failed` set, and a failed read is not cached.
 */
export async function publishedLists(fetch: typeof globalThis.fetch): Promise<{ lists: SitePageLists; pages: SitePage[]; failed: boolean }> {
	if (cached && cached.until > Date.now()) return { lists: cached.lists, pages: cached.pages, failed: false };
	let failed = false;
	const list = <T>(path: string) =>
		readAllPages<T>((page) => apiGet<Paginated<T>>(`${path}&limit=100&page=${page}`, fetch)).catch((): T[] => {
			failed = true;
			return [];
		});
	const [tours, destinations, stays, categories, posts, styles] = await Promise.all([
		list<SitePageLists['tours'][number]>('tours?status=published'),
		list<SitePageLists['destinations'][number]>('destinations?status=published'),
		list<SitePageLists['stays'][number]>('lodges?status=published'),
		list<SitePageLists['categories'][number]>('blog-categories?status=published'),
		list<SitePageLists['posts'][number]>('blog?status=published&view=card'),
		// Safari styles, for their collection pages (/safaris/{slug}).
		list<NonNullable<SitePageLists['styles']>[number]>('categories?status=published')
	]);
	const lists: SitePageLists = { tours, destinations, stays, categories, posts, styles };
	const pages = sitePages(lists);
	if (!failed) cached = { lists, pages, until: Date.now() + CACHE_MS };
	return { lists, pages, failed };
}

/**
 * Every public page for the sitemaps. A list that fails is left out rather
 * than failing the sitemaps.
 */
export async function sitemapPages(fetch: typeof globalThis.fetch): Promise<SitePage[]> {
	return (await publishedLists(fetch)).pages;
}

export const SITEMAP_HEADERS = { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' };
