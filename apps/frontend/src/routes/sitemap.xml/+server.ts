import { SITEMAP_HEADERS, sitemapPages } from '$lib/server/sitemap-data';
import { buildSitemapIndex, newestDate, SITEMAP_FILES, sitemapGroups, type SitemapName } from '$lib/sitemap';
import type { RequestHandler } from './$types';

/** The sitemap index: one child sitemap per kind of page, each dated by its newest entry. */
export const GET: RequestHandler = async ({ fetch, url }) => {
	const groups = sitemapGroups(await sitemapPages(fetch));
	const files = (Object.keys(SITEMAP_FILES) as SitemapName[])
		.filter((name) => groups[name].length)
		.map((name) => ({ path: `/sitemaps/${name}.xml`, lastmod: newestDate(groups[name].map((e) => e.lastmod)) }));
	return new Response(buildSitemapIndex(url.origin, files), { headers: SITEMAP_HEADERS });
};
