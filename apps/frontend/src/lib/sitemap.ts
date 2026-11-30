/**
 * sitemap.xml: every public page a search engine should know about, with the
 * date it last changed when the CMS has one. The pages themselves come from
 * site-pages.ts.
 */
export type SitemapEntry = { path: string; lastmod?: string | null };

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);

/** YYYY-MM-DD from a timestamp, or nothing when it doesn't parse. */
export function sitemapDate(value: string | null | undefined): string | null {
	if (!value) return null;
	const time = Date.parse(value);
	return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

export function buildSitemap(origin: string, entries: SitemapEntry[]): string {
	const base = origin.replace(/\/+$/, '');
	const seen = new Set<string>();
	const urls: string[] = [];
	for (const entry of entries) {
		if (seen.has(entry.path)) continue;
		seen.add(entry.path);
		const lastmod = sitemapDate(entry.lastmod);
		urls.push(`<url><loc>${escapeXml(base + entry.path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`);
	}
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

type Page<T> = { items: T[]; pagination?: { totalPages?: number } };

/** Reads every page of a paginated list (limit 100), stopping at the API's page count. */
export async function readAllPages<T>(load: (page: number) => Promise<Page<T>>, maxPages = 20): Promise<T[]> {
	const items: T[] = [];
	for (let page = 1; page <= maxPages; page += 1) {
		const result = await load(page);
		items.push(...result.items);
		const total = result.pagination?.totalPages ?? 1;
		if (page >= total || result.items.length === 0) break;
	}
	return items;
}
