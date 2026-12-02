import { error } from '@sveltejs/kit';
import { SITEMAP_HEADERS, sitemapPages } from '$lib/server/sitemap-data';
import { buildSitemap, isSitemapName, sitemapGroups } from '$lib/sitemap';
import type { RequestHandler } from './$types';
import { cdnText } from '$lib/admin/img';

/** One child sitemap (/sitemaps/tours.xml …); an unknown name is a 404. */
export const GET: RequestHandler = async ({ fetch, params, url }) => {
	if (!isSitemapName(params.name)) error(404, 'Not found');
	const groups = sitemapGroups(await sitemapPages(fetch));
	return new Response(cdnText(buildSitemap(url.origin, groups[params.name])), { headers: SITEMAP_HEADERS });
};
