import { apiGet } from '$lib/server/api';
import { readAllPages } from '$lib/sitemap';
import { sitePages, type SitePage, type SitePageLists } from '$lib/site-pages';
import type { Paginated } from '$lib/types/api';

const CACHE_MS = 10 * 60 * 1000;
let cached: { pages: SitePage[]; until: number } | null = null;

/**
 * Every public page for the sitemaps, read from the published CMS lists and
 * kept for ten minutes. A list that fails is left out rather than failing the
 * sitemaps, and a failed read is not cached.
 */
export async function sitemapPages(fetch: typeof globalThis.fetch): Promise<SitePage[]> {
	if (cached && cached.until > Date.now()) return cached.pages;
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
	const pages = sitePages({ tours, destinations, stays, categories, posts, styles });
	if (!failed) cached = { pages, until: Date.now() + CACHE_MS };
	return pages;
}

export const SITEMAP_HEADERS = { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' };
