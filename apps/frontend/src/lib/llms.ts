/**
 * /llms.txt and /llms-full.txt: a Markdown map of the website for AI
 * assistants, built per request from the published CMS lists.
 *
 * It lists exactly the pages the sitemap lists (site-pages.ts, with the same
 * thresholds: a safari collection needs COLLECTION_MIN_TOURS safaris, a
 * journal topic an article, a stay must be indexable), so it never links to a
 * noindex page or a 404. Every name and description is the record's own;
 * nothing here is written about the company except the headings and the note
 * that safari prices are per-person "from" prices, not quotes.
 */
import { countryGroups } from './countries';
import { tourDuration } from './home-content';
import { allFacts, indexableLengths, lengthHref, lengthList, lengthName, placeList, placeSafarisHref, styleHref, styleList, summarize } from './safari-collections';
import { sitePages, STATIC_PAGES, type SitePageLists } from './site-pages';
import { siteInfo } from './site-info';
import { placeLabel, sortFacts, tourPriceValue, type TourFacts } from './tour-filter';
import { richTextWords } from './visible-text';
import type { Tour } from './types/api';

type Described = { description?: string | null };

/** The published lists, as the list endpoints send them (whole records). */
export type LlmsLists = {
	tours: SitePageLists['tours'];
	destinations: Array<SitePageLists['destinations'][number] & { short_description?: string | null; region?: string | null }>;
	stays: Array<SitePageLists['stays'][number] & { short_description?: string | null }>;
	categories: Array<SitePageLists['categories'][number] & Described>;
	posts: Array<SitePageLists['posts'][number] & { excerpt?: string | null }>;
	styles?: Array<NonNullable<SitePageLists['styles']>[number] & Described>;
};

export const LLMS_HEADERS = { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'public, max-age=3600' };

/** CMS text (plain or rich) as one line of plain text. */
export const plainText = (value?: string | null): string => richTextWords(value ?? '');

/** Plain text cut at a word boundary to about `max` characters. */
export function shortText(value: string | null | undefined, max = 220): string {
	const text = plainText(value);
	if (text.length <= max) return text;
	const cut = text.slice(0, max + 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut.slice(0, max)).replace(/[\s,;:.–—-]+$/, '')}…`;
}

/** Link text cannot hold an unescaped bracket. */
const linkText = (value: string) => value.replace(/\s+/g, ' ').trim().replace(/([[\]\\])/g, '\\$1');

const enc = encodeURIComponent;
const s = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "US$2,450"; only ever for an amount in US dollars. */
export const usd = (amount: number) => `US$${Math.round(amount).toLocaleString('en-US')}`;

/** A tour's per-person "from" price as the card has it: dollars only when it is in dollars. */
export function priceText(tour: Pick<Tour, 'pricing_summary' | 'price_from' | 'currency'>): string {
	const price = tourPriceValue(tour);
	if (!price) return 'Price on request';
	const currency = price.currency.toUpperCase();
	const amount = currency === 'USD' ? usd(price.amount) : `${currency} ${Math.round(price.amount).toLocaleString('en-US')}`;
	return `from ${amount} per person`;
}

/** Two notes as one: a full stop between them unless the first has its own. */
const joinNotes = (first: string, second: string) => (first && second ? `${first}${/[.!?…]$/.test(first) ? '' : '.'} ${second}` : first || second);

/** "4 safaris, from US$1,890 per person". */
const collectionLine = (list: TourFacts[]) => {
	const summary = summarize(list);
	return [s(summary.count, 'safari'), summary.fromUsd !== null ? `from ${usd(summary.fromUsd)} per person` : ''].filter(Boolean).join(', ');
};

/** The published tours once each, in the tours page's recommended order. */
function catalogue(lists: LlmsLists): TourFacts[] {
	const seen = new Set<string>();
	const tours = lists.tours.filter((tour) => !tour.id || (!seen.has(tour.id) && Boolean(seen.add(tour.id))));
	return sortFacts(allFacts(tours as Tour[]), 'recommended');
}

type Link = { title: string; path: string; note?: string };
type Section = { heading: string; links: Link[] };

/** The map's sections, each page only when the sitemap lists it. */
export function llmsSections(lists: LlmsLists): Section[] {
	const listed = new Set(sitePages(lists).map((page) => page.path));
	const staticTitle = (path: string) => STATIC_PAGES.find((page) => page.path === path)?.title ?? path;
	const hub = (path: string): Link[] => (listed.has(path) ? [{ title: staticTitle(path), path }] : []);
	const keep = (links: Link[]) => links.filter((link) => listed.has(link.path));
	const facts = catalogue(lists);

	const safaris = facts
		.filter((item) => item.tour.slug?.trim())
		.map((item) => ({ title: item.tour.title || item.tour.slug, path: `/tours/${enc(item.tour.slug.trim())}`, note: shortText(item.tour.short_description) }));

	const styles = (lists.styles ?? [])
		.filter((style) => style.slug?.trim() && style.id)
		.map((style) => {
			const list = styleList(facts, style.id);
			return { title: (style.name || style.slug || '').trim(), path: styleHref(style.slug!.trim()), note: joinNotes(shortText(style.description), collectionLine(list)) };
		});

	const lengths = indexableLengths(facts).map(({ days }) => ({ title: lengthName(days), path: lengthHref(days), note: collectionLine(lengthList(facts, days)) }));

	const places: Link[] = [];
	for (const place of lists.destinations) {
		const slug = place.slug?.trim();
		if (!slug) continue;
		const name = (place.name || slug).trim();
		places.push({ title: name, path: `/destinations/${enc(slug)}`, note: shortText(place.short_description) });
		if (place.id) places.push({ title: `${name} safaris`, path: placeSafarisHref(slug), note: collectionLine(placeList(facts, place.id)) });
	}

	const countries = countryGroups(lists.destinations).map((country) => ({ title: country.name, path: country.href, note: s(country.count, 'destination guide') }));

	const stays = lists.stays
		.filter((stay) => stay.slug?.trim())
		.map((stay) => ({ title: (stay.name || stay.slug || '').trim(), path: `/stays/${enc(stay.slug!.trim())}`, note: shortText(stay.short_description) }));

	const topics = lists.categories
		.filter((topic) => topic.slug?.trim())
		.map((topic) => ({ title: (topic.name || topic.slug || '').trim(), path: `/blog/${enc(topic.slug!.trim())}`, note: shortText(topic.description) }));
	const articles = lists.posts
		.filter((post) => post.slug?.trim())
		.map((post) => {
			const topic = post.blog_categories?.slug?.trim();
			return { title: (post.title || post.slug || '').trim(), path: `${topic ? `/blog/${enc(topic)}` : '/blog'}/${enc(post.slug!.trim())}`, note: shortText(post.excerpt) };
		});

	return [
		{ heading: 'Safaris', links: [...hub('/tours'), ...keep(safaris)] },
		{ heading: 'Safari styles', links: keep(styles) },
		{ heading: 'Safari lengths', links: keep(lengths) },
		{ heading: 'Places', links: [...hub('/destinations'), ...keep(places)] },
		{ heading: 'Countries', links: keep(countries) },
		{ heading: 'Stays', links: [...hub('/stays'), ...keep(stays)] },
		{ heading: 'Travel journal', links: [...hub('/blog'), ...keep(topics), ...keep(articles)] },
		{ heading: 'Planning', links: ['/safari-guide', '/plan-my-trip', '/about', '/contact'].flatMap(hub) }
	].filter((section) => section.links.length);
}

const absolute = (origin: string, path: string) => `${origin.replace(/\/+$/, '')}${path}`;

function header(origin: string, title: string): string[] {
	const url = (path: string) => absolute(origin, path);
	return [
		`# ${title}`,
		'',
		`> ${siteInfo.about}`,
		'',
		`Safari prices on this website are "from" prices per person, not quotes. For a quote, use the [contact page](${url('/contact')}) or [Plan my trip](${url('/plan-my-trip')}).`,
		''
	];
}

/** /llms.txt: the site's pages as Markdown links, section by section. */
export function buildLlmsTxt(origin: string, lists: LlmsLists): string {
	const lines = header(origin, siteInfo.brand);
	lines.push(`Every safari and destination in plain text: [llms-full.txt](${absolute(origin, '/llms-full.txt')})`, '');
	for (const section of llmsSections(lists)) {
		lines.push(`## ${section.heading}`, '');
		for (const link of section.links) lines.push(`- [${linkText(link.title)}](${absolute(origin, link.path)})${link.note ? `: ${link.note}` : ''}`);
		lines.push('');
	}
	return `${lines.join('\n').trimEnd()}\n`;
}

/** /llms-full.txt: every published safari and destination, in plain text. */
export function buildLlmsFullTxt(origin: string, lists: LlmsLists): string {
	const listed = new Set(sitePages(lists).map((page) => page.path));
	const facts = catalogue(lists);
	const lines = header(origin, `${siteInfo.brand}: safaris and destinations`);

	const tours = facts.filter((item) => item.tour.slug?.trim() && listed.has(`/tours/${enc(item.tour.slug.trim())}`));
	if (tours.length) {
		lines.push('## Safaris', '');
		for (const item of tours) {
			const tour = item.tour;
			const start = placeLabel(tour.start_point?.name || tour.start_location);
			const end = placeLabel(tour.end_point?.name || tour.end_location);
			const length = tourDuration(tour.duration_days, tour.duration_nights).replace(' · ', ', ');
			lines.push(`### ${(tour.title || tour.slug).trim()}`, '');
			lines.push(`URL: ${absolute(origin, `/tours/${enc(tour.slug.trim())}`)}`);
			if (length) lines.push(`Length: ${length}`);
			if (item.places.length) lines.push(`Route: ${item.places.map((place) => place.name).join(' → ')}`);
			if (start) lines.push(`Starts: ${start}`);
			if (end) lines.push(`Ends: ${end}`);
			if (item.countries.length) lines.push(`${item.countries.length === 1 ? 'Country' : 'Countries'}: ${item.countries.map((country) => country.name).join(', ')}`);
			if (tour.tour_categories?.name?.trim()) lines.push(`Style: ${tour.tour_categories.name.trim()}`);
			lines.push(`Price: ${priceText(tour)}`);
			const text = plainText(tour.short_description);
			if (text) lines.push('', text);
			lines.push('');
		}
	}

	const places = lists.destinations.filter((place) => place.slug?.trim() && listed.has(`/destinations/${enc(place.slug.trim())}`));
	if (places.length) {
		lines.push('## Destinations', '');
		for (const place of places) {
			const slug = place.slug!.trim();
			const country = countryGroups([place])[0]?.name;
			const count = place.id ? placeList(facts, place.id).length : 0;
			const safarisPage = placeSafarisHref(slug);
			lines.push(`### ${(place.name || slug).trim()}`, '');
			lines.push(`URL: ${absolute(origin, `/destinations/${enc(slug)}`)}`);
			if (country) lines.push(`Country: ${country}`);
			if (place.region?.trim()) lines.push(`Region: ${place.region.trim()}`);
			if (count) lines.push(`Safaris: ${count}${listed.has(safarisPage) ? ` (${absolute(origin, safarisPage)})` : ''}`);
			const text = plainText(place.short_description);
			if (text) lines.push('', text);
			lines.push('');
		}
	}
	return `${lines.join('\n').trimEnd()}\n`;
}
