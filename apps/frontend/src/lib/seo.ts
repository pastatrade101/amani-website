import { textContent } from './home-content.js';
import { richTextWords } from './visible-text.js';
import { siteInfo } from './site-info.js';

/**
 * Search-result rules shared by every public page (components/seo.svelte):
 * titles that fit the ~60 characters search shows, descriptions clamped to 160
 * on a sentence or word boundary, and JSON-LD that can never close its
 * <script> tag. Social cards keep the full title and up to 200 characters of
 * description.
 */

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;
export const SHORT_BRAND = 'Key2africa';

// Brand endings already on a title, including the old site's spellings that
// some CMS meta titles still carry ("| Key 2 Africa Safaris").
const BRAND_ENDING = /\s*[|–—-]\s*Key\s?2\s?Africa(?:\s+(?:Tours\s+(?:and|&)\s+Safaris(?:\s+ltd)?|Safaris))?\.?\s*$/i;

/** A page name without any brand ending. */
export function withoutBrand(title: string): string {
	let name = title.replace(/\s+/g, ' ').trim();
	// A CMS title can already end in a brand that the page then added again.
	for (let previous = ''; previous !== name; ) {
		previous = name;
		name = name.replace(BRAND_ENDING, '').trim();
	}
	return name;
}

/**
 * The <title> for a page: "{name} | Key2africa Tours and Safaris ltd" when it
 * fits, else "{name} | Key2africa", else the name alone. A name that is longer
 * than the limit by itself is kept whole; search engines shorten it.
 */
export function fitTitle(title: string, max = TITLE_MAX): string {
	const name = withoutBrand(title);
	if (!name) return siteInfo.company;
	for (const brand of [siteInfo.company, SHORT_BRAND]) {
		const full = `${name} | ${brand}`;
		if (full.length <= max) return full;
	}
	return name;
}

/** The full title for social cards: the name with the company's name. */
export const shareTitle = (title: string) => {
	const name = withoutBrand(title);
	return name ? `${name} | ${siteInfo.company}` : siteInfo.company;
};

/** Social cards show about two lines; X cuts its description at 200 characters. */
export const CARD_DESCRIPTION_MAX = 200;

// A full stop after these words, or after a single letter (an initial), ends
// an abbreviation, not a sentence: "the summit of Mt. Kilimanjaro".
const ABBREVIATIONS = new Set(['mt', 'mts', 'st', 'dr', 'mr', 'mrs', 'ms', 'jr', 'sr', 'no', 'nos', 'vs', 'approx', 'est', 'ca', 'etc', 'e.g', 'i.e', 'incl', 'min', 'max', 'hrs', 'km']);

/** The index of the last sentence-ending mark before `end`, or -1. */
function lastSentenceEnd(text: string, end: number): number {
	let last = -1;
	for (const match of text.slice(0, end + 1).matchAll(/[.!?](?=\s)/g)) {
		const i = match.index;
		if (i >= end) break;
		if (text[i] === '.') {
			const word = (/(\S+)$/.exec(text.slice(0, i))?.[1] ?? '').replace(/^[("'“‘]+/, '').toLowerCase();
			if (ABBREVIATIONS.has(word) || /^[a-z]$/.test(word)) continue;
		}
		last = i;
	}
	return last;
}

/**
 * A meta description within `max` characters: whitespace collapsed, cut at the
 * last sentence end when that keeps most of the text, otherwise at the last
 * word, trailing punctuation removed and an ellipsis added. Never mid-word.
 */
export function clampDescription(text: string, max = DESCRIPTION_MAX): string {
	const clean = text.replace(/\s+/g, ' ').trim();
	if (clean.length <= max) return clean;
	const sentence = lastSentenceEnd(clean, max);
	if (sentence >= max * 0.6) return clean.slice(0, sentence + 1);
	const cut = clean.slice(0, max - 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-–—]+$/, '')}…`;
}

/** JSON for a <script type="application/ld+json">: no "<" survives, so text can't end the tag. */
export const jsonLdText = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * An absolute URL on the site from a path. A URL with its own scheme (https:,
 * data:) passes through, and a protocol-relative one (//host/…) gets https:.
 */
export function absoluteUrl(origin: string, path: string): string {
	if (/^[a-z][a-z\d+.-]*:/i.test(path)) return path;
	if (path.startsWith('//')) return `https:${path}`;
	return `${origin.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

/** A share image's absolute web address, or '' when it isn't a web image (data:, blob:). */
export function shareImageUrl(origin: string, image: string | null | undefined): string {
	const url = image ? absoluteUrl(origin, image.trim()) : '';
	return /^https?:\/\//i.test(url) ? url : '';
}

export type Crumb = { name: string; path: string };

/** BreadcrumbList JSON-LD: Home, then each step, every item an absolute URL. */
export function breadcrumbSchema(origin: string, crumbs: Crumb[]) {
	const trail = [{ name: 'Home', path: '/' }, ...crumbs.filter((c) => c.name && c.path)];
	return {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: absoluteUrl(origin, c.path) }))
	};
}

export type OrganizationInput = {
	logo?: string | null;
	email?: string;
	phone?: string;
	/** The town of the published office address (Settings → Contact). */
	locality?: string;
	sameAs?: string[];
	description?: string;
	/** Countries the company has published destinations in (from the CMS). */
	areaServed?: string[];
};

/**
 * The company as one Organization node with a stable @id, printed once on every
 * public page; tours, articles and the website point to it. Only published
 * contact details and profiles; never a rating or review.
 */
export function organizationSchema(origin: string, input: OrganizationInput = {}) {
	const url = absoluteUrl(origin, '/');
	const sameAs = [...new Set((input.sameAs ?? []).filter((u) => /^https:\/\//.test(u)))];
	const countries = [...new Set((input.areaServed ?? []).map((c) => c.trim()).filter(Boolean))];
	return {
		'@context': 'https://schema.org',
		'@type': 'TravelAgency',
		'@id': `${url}#organization`,
		name: siteInfo.company,
		legalName: siteInfo.company,
		alternateName: siteInfo.brand,
		url,
		// Only text a page shows: the layout passes the footer's line.
		...(input.description ? { description: input.description } : {}),
		...(input.logo ? { logo: absoluteUrl(origin, input.logo), image: absoluteUrl(origin, input.logo) } : {}),
		...(input.email ? { email: input.email } : {}),
		...(input.phone ? { telephone: input.phone } : {}),
		...(input.locality ? { address: { '@type': 'PostalAddress', addressLocality: input.locality, addressCountry: 'TZ' } } : {}),
		...(countries.length ? { areaServed: countries.map((name) => ({ '@type': 'Country', name })) } : {}),
		...(sameAs.length ? { sameAs } : {})
	};
}

/** The id other nodes use to point to the company. */
export const organizationRef = (origin: string) => ({ '@id': `${absoluteUrl(origin, '/')}#organization` });

export type FaqEntry = { question?: string | null; answer?: string | null };

/**
 * FAQPage JSON-LD (`{pageUrl}#faq`) for the questions a page shows. Pass only
 * the questions that are visible on the page, in the page's order. Answers may
 * be CMS HTML; they are read as the page shows them (entities decoded). Questions without an answer are
 * left out, and with none left the result is null (print nothing).
 */
export function faqPageSchema(pageUrl: string, faqs: FaqEntry[]) {
	const mainEntity = faqs
		.map((faq) => ({ question: textContent(faq.question), answer: richTextWords(faq.answer) }))
		.filter((faq) => faq.question && faq.answer)
		.map((faq) => ({ '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: faq.answer } }));
	if (!mainEntity.length) return null;
	return { '@context': 'https://schema.org', '@type': 'FAQPage', '@id': `${pageUrl.replace(/#.*$/, '')}#faq`, url: pageUrl.replace(/#.*$/, ''), mainEntity };
}
