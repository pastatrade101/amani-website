import { apiGet } from '$lib/server/api';
import { buildSitemap, readAllPages } from '$lib/sitemap';
import { sitePages, type SitePageLists } from '$lib/site-pages';
import type { Paginated } from '$lib/types/api';
import type { RequestHandler } from './$types';

const CACHE_MS = 10 * 60 * 1000;
let cached: { origin: string; xml: string; until: number } | null = null;

export const GET: RequestHandler = async ({ fetch, url }) => {
	if (!cached || cached.origin !== url.origin || cached.until < Date.now()) {
		const list = <T>(path: string) => readAllPages<T>((page) => apiGet<Paginated<T>>(`${path}&limit=100&page=${page}`, fetch));
		// A list that fails is left out rather than failing the whole sitemap.
		const safe = <T>(promise: Promise<T[]>) => promise.catch((): T[] => []);
		const [tours, destinations, stays, categories, posts] = await Promise.all([
			safe(list<SitePageLists['tours'][number]>('tours?status=published')),
			safe(list<SitePageLists['destinations'][number]>('destinations?status=published')),
			safe(list<SitePageLists['stays'][number]>('lodges?status=published')),
			safe(list<SitePageLists['categories'][number]>('blog-categories?status=published')),
			safe(list<SitePageLists['posts'][number]>('blog?status=published&view=card'))
		]);
		const pages = sitePages({ tours, destinations, stays, categories, posts });
		cached = { origin: url.origin, xml: buildSitemap(url.origin, pages), until: Date.now() + CACHE_MS };
	}
	return new Response(cached.xml, {
		headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' }
	});
};
