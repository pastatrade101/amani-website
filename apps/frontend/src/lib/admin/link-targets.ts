import { apiRequest } from '$lib/admin/api/client';
import { readAllPages } from '$lib/sitemap';
import { sitePages, type SitePage, type SitePageLists } from '$lib/site-pages';
import type { Paginated } from '$lib/types/api';

/**
 * The website's public pages for the editor's link picker: only what visitors
 * can open now (published), read fresh at most once a minute.
 */
const FRESH_MS = 60_000;
let cached: { at: number; pages: Promise<SitePage[]> } | null = null;

const list = <T>(path: string) =>
	readAllPages<T>(async (page) => (await apiRequest<Paginated<T>>(`/${path}&limit=100&page=${page}`)).data);

export function loadSitePages(): Promise<SitePage[]> {
	if (cached && Date.now() - cached.at < FRESH_MS) return cached.pages;
	const pages = Promise.all([
		list<SitePageLists['tours'][number]>('tours?status=published'),
		list<SitePageLists['destinations'][number]>('destinations?status=published'),
		list<SitePageLists['stays'][number]>('lodges?status=published'),
		list<SitePageLists['categories'][number]>('blog-categories?status=published'),
		list<SitePageLists['posts'][number]>('blog?status=published&view=card'),
		// Safari styles, for their collection pages; without them the rest still loads.
		list<NonNullable<SitePageLists['styles']>[number]>('categories?status=published').catch(() => [])
	]).then(([tours, destinations, stays, categories, posts, styles]) => sitePages({ tours, destinations, stays, categories, posts, styles }));
	cached = { at: Date.now(), pages };
	pages.catch(() => {
		cached = null;
	});
	return pages;
}
