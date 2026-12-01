/**
 * sitemap.xml is an index of one sitemap per kind of page (pages, tours with
 * the safari collections, destinations, stays, blog), so Search Console
 * reports each kind on its own.
 * Every entry carries the day its content last changed when the CMS has one,
 * and its main photo for image search. The pages come from site-pages.ts.
 */
import type { SitePage, SitePageKind } from './site-pages';

export type SitemapEntry = { path: string; lastmod?: string | null; image?: string | null };

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);

/** YYYY-MM-DD from a timestamp, or nothing when it doesn't parse. */
export function sitemapDate(value: string | null | undefined): string | null {
	if (!value) return null;
	const time = Date.parse(value);
	return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

/** The latest of several dates, as YYYY-MM-DD. */
export function newestDate(values: Array<string | null | undefined>): string | null {
	const days = values.map(sitemapDate).filter((d): d is string => Boolean(d));
	return days.length ? days.sort().at(-1)! : null;
}

const absolute = (base: string, value: string) => (/^https?:\/\//i.test(value) ? value : `${base}${value.startsWith('/') ? '' : '/'}${value}`);

export function buildSitemap(origin: string, entries: SitemapEntry[]): string {
	const base = origin.replace(/\/+$/, '');
	const seen = new Set<string>();
	const urls: string[] = [];
	let images = false;
	for (const entry of entries) {
		if (seen.has(entry.path)) continue;
		seen.add(entry.path);
		const lastmod = sitemapDate(entry.lastmod);
		const image = entry.image ? `<image:image><image:loc>${escapeXml(absolute(base, entry.image))}</image:loc></image:image>` : '';
		if (image) images = true;
		urls.push(`<url><loc>${escapeXml(base + entry.path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${image}</url>`);
	}
	const ns = `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${images ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}`;
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${ns}>\n${urls.join('\n')}\n</urlset>\n`;
}

export function buildSitemapIndex(origin: string, files: Array<{ path: string; lastmod?: string | null }>): string {
	const base = origin.replace(/\/+$/, '');
	const items = files.map((f) => {
		const lastmod = sitemapDate(f.lastmod);
		return `<sitemap><loc>${escapeXml(base + f.path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</sitemap>`;
	});
	return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join('\n')}\n</sitemapindex>\n`;
}

/** The child sitemaps, in index order, and the kinds of page each holds. */
export const SITEMAP_FILES = {
	pages: ['Page'],
	tours: ['Safari', 'Safari collection'],
	destinations: ['Country', 'Destination'],
	stays: ['Stay'],
	blog: ['Journal topic', 'Article']
} as const satisfies Record<string, readonly SitePageKind[]>;
export type SitemapName = keyof typeof SITEMAP_FILES;
export const isSitemapName = (name: string): name is SitemapName => Object.hasOwn(SITEMAP_FILES, name);

// A listing page changes when anything it lists changes. /tours lists the
// safaris themselves, not the collection pages built from them.
const HUB_OF: Partial<Record<string, SitePageKind[]>> = {
	'/tours': ['Safari'],
	'/stays': ['Stay'],
	'/destinations': ['Country', 'Destination'],
	'/blog': ['Journal topic', 'Article']
};

/**
 * Site pages grouped into the child sitemaps. Listing pages (/tours, /stays,
 * /destinations, /blog) take the newest date among what they list; the home
 * page takes the newest date on the site.
 */
export function sitemapGroups(pages: SitePage[]): Record<SitemapName, SitemapEntry[]> {
	const newestOf = (kinds: SitePageKind[]) => newestDate(pages.filter((p) => kinds.includes(p.kind)).map((p) => p.lastmod));
	const groups = Object.fromEntries(Object.keys(SITEMAP_FILES).map((k) => [k, [] as SitemapEntry[]])) as Record<SitemapName, SitemapEntry[]>;
	for (const page of pages) {
		const name = (Object.keys(SITEMAP_FILES) as SitemapName[]).find((k) => (SITEMAP_FILES[k] as readonly SitePageKind[]).includes(page.kind));
		if (!name) continue;
		let lastmod = page.lastmod ?? null;
		if (page.kind === 'Page') {
			const hub = HUB_OF[page.path];
			if (hub) lastmod = newestOf(hub);
			else if (page.path === '/') lastmod = newestDate(pages.map((p) => p.lastmod));
		}
		groups[name].push({ path: page.path, lastmod, image: page.image ?? null });
	}
	return groups;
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
