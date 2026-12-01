import { countryGroups } from './countries';
import { findLegacyRedirect, isSafeInternalPath } from './legacy-redirects';
import { allFacts, indexableLengths, isIndexable, lengthHref, lengthList, placeList, placeSafarisHref, styleHref, styleList } from './safari-collections';
import { newestDate } from './sitemap';
import type { TourFacts } from './tour-filter';
import type { Tour } from './types/api';

/**
 * Every public page and its name, built from the CMS lists. One list serves
 * the sitemap and the CMS link picker, so an editor can only pick an address
 * the website really answers.
 */
export type SitePageKind = 'Page' | 'Country' | 'Destination' | 'Safari' | 'Safari collection' | 'Stay' | 'Journal topic' | 'Article';
export type SitePage = { path: string; title: string; kind: SitePageKind; lastmod?: string | null; image?: string | null };

type Listed = {
	slug?: string | null;
	updated_at?: string | null;
	title?: string | null;
	name?: string | null;
	// The page's main photo, for the image sitemap (each list names it differently).
	main_image_url?: string | null;
	banner_image_url?: string | null;
	image_url?: string | null;
	hero_image_url?: string | null;
	cover_image_url?: string | null;
	featured_image_url?: string | null;
};

/** The first photo a record has, as an http(s) address, or null. */
const photoOf = (record: Listed) =>
	[record.main_image_url, record.banner_image_url, record.hero_image_url, record.cover_image_url, record.featured_image_url, record.image_url]
		.map((value) => value?.trim() ?? '')
		.find((value) => /^https?:\/\//i.test(value) || value.startsWith('/')) ?? null;
export type SitePageLists = {
	/** Published tours as the list sends them (whole records, so they can be counted into collections). */
	tours: Array<Listed & Omit<Partial<Tour>, keyof Listed>>;
	destinations: Array<Listed & { id?: string | null; country?: string | null }>;
	stays: Array<Listed & { indexable?: boolean | null }>;
	/** Journal topics. */
	categories: Listed[];
	posts: Array<Listed & { blog_categories?: { slug?: string | null } | null }>;
	/** Published safari styles (tour categories), for their collection pages. */
	styles?: Array<Listed & { id: string }>;
};

/** Fixed pages. /compare is left out: it is marked noindex. */
export const STATIC_PAGES: ReadonlyArray<{ path: string; title: string }> = [
	{ path: '/', title: 'Home' },
	{ path: '/tours', title: 'All safaris' },
	{ path: '/stays', title: 'All stays' },
	{ path: '/destinations', title: 'All destinations' },
	{ path: '/blog', title: 'Travel journal' },
	{ path: '/safari-guide', title: 'Safari guide' },
	{ path: '/plan-my-trip', title: 'Plan my trip' },
	{ path: '/about', title: 'About us' },
	{ path: '/contact', title: 'Contact' }
];

const under = (prefix: string, slug: string | null | undefined) => {
	const value = slug?.trim();
	return value ? `${prefix}/${encodeURIComponent(value)}` : null;
};

export function sitePages(lists: SitePageLists): SitePage[] {
	const pages: SitePage[] = STATIC_PAGES.map((page) => ({ ...page, kind: 'Page' }));
	const add = (kind: SitePageKind, path: string | null, record: Listed, name: string | null | undefined) => {
		if (path) pages.push({ path, title: (name || record.slug || path).trim(), kind, lastmod: record.updated_at ?? null, image: photoOf(record) });
	};
	for (const country of countryGroups(lists.destinations)) pages.push({ path: country.href, title: country.name, kind: 'Country' });
	for (const place of lists.destinations) add('Destination', under('/destinations', place.slug), place, place.name);
	for (const tour of lists.tours) add('Safari', under('/tours', tour.slug), tour, tour.title);
	pages.push(...collectionPages(lists));
	for (const stay of lists.stays) if (stay.indexable !== false) add('Stay', under('/stays', stay.slug), stay, stay.name);
	// A topic is a page only once it has an article.
	for (const topic of lists.categories) {
		if (lists.posts.some((post) => post.blog_categories?.slug === topic.slug)) add('Journal topic', under('/blog', topic.slug), topic, topic.name);
	}
	for (const post of lists.posts) {
		const topic = post.blog_categories?.slug?.trim();
		add('Article', under(topic ? `/blog/${encodeURIComponent(topic)}` : '/blog', post.slug), post, post.title);
	}
	// One entry per address, the first one listed.
	const seen = new Set<string>();
	return pages.filter((page) => {
		if (seen.has(page.path)) return false;
		seen.add(page.path);
		return true;
	});
}

/**
 * The safari collection pages worth indexing (safari-collections.ts): each
 * published style, length and published place with enough published safaris.
 * Each is dated by the newest of its safaris (and, for a style, the style
 * itself) and pictured by its first safari's photo.
 */
function collectionPages(lists: SitePageLists): SitePage[] {
	// Once each, as the tours list loads them; the records are whole tours.
	const seen = new Set<string>();
	const tours = lists.tours.filter((tour) => !tour.id || (!seen.has(tour.id) && Boolean(seen.add(tour.id))));
	const facts = allFacts(tours as Tour[]);
	const pages: SitePage[] = [];
	const add = (path: string, title: string, list: TourFacts[], own?: string | null) => {
		if (!isIndexable(list.length)) return;
		const records = list.map((item) => item.tour as Listed);
		pages.push({ path, title, kind: 'Safari collection', lastmod: newestDate([own, ...records.map((record) => record.updated_at)]), image: records.map(photoOf).find(Boolean) ?? null });
	};
	for (const style of lists.styles ?? []) {
		const slug = style.slug?.trim();
		if (slug && style.id) add(styleHref(slug), (style.name || slug).trim(), styleList(facts, style.id), style.updated_at);
	}
	for (const { days } of indexableLengths(facts)) add(lengthHref(days), `${days}-day safaris`, lengthList(facts, days));
	for (const place of lists.destinations) {
		const slug = place.slug?.trim();
		if (slug && place.id) add(placeSafarisHref(slug), `${(place.name || slug).trim()} safaris`, placeList(facts, place.id));
	}
	return pages;
}

/** Pages whose name or address matches every word typed, best matches first. */
export function searchSitePages(pages: SitePage[], query: string, limit = 40): SitePage[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return pages.slice(0, limit);
	const scored = pages
		.map((page) => {
			const title = page.title.toLowerCase();
			const haystack = `${title} ${page.path.toLowerCase()} ${page.kind.toLowerCase()}`;
			if (!words.every((word) => haystack.includes(word))) return null;
			const phrase = words.join(' ');
			const score = title === phrase ? 0 : title.startsWith(phrase) ? 1 : title.split(/\W+/).some((part) => part.startsWith(words[0])) ? 2 : 3;
			return { page, score };
		})
		.filter((entry): entry is { page: SitePage; score: number } => entry !== null);
	return scored.sort((a, b) => a.score - b.score || a.page.title.localeCompare(b.page.title)).slice(0, limit).map((entry) => entry.page);
}

const OWN_HOSTS = /^(?:www\.)?key2africasafaris\.com$/i;

export type LinkCheck = { href: string; page: SitePage | null; note: string };

/**
 * What a typed or pasted address should be stored as. A full address on this
 * website becomes a path; an old WordPress address becomes the page that
 * replaced it; other web, email and phone links are kept as typed.
 */
export function checkLink(input: string, pages: SitePage[], origin = ''): LinkCheck {
	const typed = input.trim();
	if (!typed) return { href: '', page: null, note: '' };
	if (/^(?:mailto|tel):/i.test(typed)) return { href: typed, page: null, note: '' };
	let path = typed;
	if (/^https?:\/\//i.test(typed) || /^www\./i.test(typed)) {
		let url: URL;
		try {
			url = new URL(/^www\./i.test(typed) ? `https://${typed}` : typed);
		} catch {
			return { href: typed, page: null, note: 'This does not look like a web address.' };
		}
		const own = OWN_HOSTS.test(url.hostname) || (origin !== '' && url.origin === origin);
		if (!own) return { href: url.href, page: null, note: '' };
		path = `${url.pathname}${url.search}${url.hash}`;
	} else if (!path.startsWith('/') && !path.startsWith('#')) {
		return { href: `https://${path}`, page: null, note: '' };
	}
	if (path.startsWith('#')) return { href: path, page: null, note: '' };

	const [, pathname = '/', rest = ''] = /^([^?#]*)(.*)$/.exec(path) ?? [];
	const exact = pages.find((page) => page.path === pathname || page.path === pathname.replace(/\/+$/, ''));
	if (exact) return { href: `${exact.path}${rest}`, page: exact, note: '' };
	const legacy = findLegacyRedirect(pathname);
	if (legacy?.kind === 'redirect') {
		const target = pages.find((page) => page.path === legacy.location.split(/[?#]/)[0]) ?? null;
		return { href: `${legacy.location}${rest && !legacy.location.includes('?') ? rest : ''}`, page: target, note: 'An address from the old website: it now links straight to the page that replaced it.' };
	}
	if (legacy?.kind === 'gone') return { href: pathname, page: null, note: 'That old page was retired and has no replacement. Pick another page.' };
	if (!isSafeInternalPath(pathname)) return { href: path, page: null, note: 'This does not look like a page address.' };
	return { href: path, page: null, note: 'No page on the website has this address. Check it, or pick a page from the list.' };
}
