/**
 * What a safari collection page (a style, a length or a place's safaris; see
 * lib/safari-collections) says about itself: its title, the hero's line, the
 * search description, the facts row and the structured data. Every sentence is
 * made of counts and facts the listed safaris give, never a claim of our own.
 */
import { safeUrl, shortPlaceName, textContent, tourPhotos } from './home-content';
import { countryWords, daySpan, isIndexable, lengthName, type CollectionSummary } from './safari-collections';
import { absoluteUrl, organizationRef } from './seo';
import { itemListNode } from './site-pages-seo';
import { usd } from './tour-filter';
import type { StyleGuide } from './safari-style';
import type { Tour } from './types/api';

/** One line of a page's facts row. */
export type Fact = { label: string; value: string };

/** Formats a US dollar amount; pages pass formatPrice so the visitor's currency shows. */
export type PriceText = (amountUsd: number) => string;

const NUMBER_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** A count opening a sentence: "Six", "One", "14". */
export const countWord = (count: number) => NUMBER_WORDS[count] ?? String(count);
const safaris = (count: number) => (count === 1 ? 'safari' : 'safaris');

/** "A, B and C" */
function listWords(names: string[]): string {
	return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

const fromPrice = (summary: CollectionSummary, price: PriceText) => (summary.fromUsd !== null ? `from ${price(summary.fromUsd)} per person` : '');

/** The sentence parts that have something to say, joined with commas, ended with a full stop. */
const sentence = (parts: string[]) => `${parts.filter(Boolean).join(', ')}.`;

export const noindexCollection = (count: number) => !isIndexable(count);

/** "a" or "an" before a number of days said aloud: an 8-day, an 11-day, an 18-day, a 7-day. */
export const lengthArticle = (days: number) => (String(days).startsWith('8') || days === 11 || days === 18 ? 'an' : 'a');

export const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The hero photo: the first safari's own full-size photo, else its card photo, else the page's fallback. */
export function collectionHero(tours: Tour[], fallback: { src: string; alt: string }): { src: string; alt: string } {
	const first = tours[0];
	if (!first) return fallback;
	const src = safeUrl(first.banner_image_url || first.main_image_url, '') || tourPhotos(tours)[0] || fallback.src;
	return { src, alt: first.title || fallback.alt };
}

// ---------------------------------------------------------------------------
// A length page (/safaris/7-days).

/** "7-Day Safaris in Tanzania and Kenya". */
export function lengthTitle(days: number, summary: Pick<CollectionSummary, 'countries'>): string {
	const countries = countryWords(summary.countries);
	return countries ? `${lengthName(days)} in ${countries}` : lengthName(days);
}

/** The places a length page names: the three most visited, short names. */
const topPlaces = (summary: CollectionSummary) => listWords(summary.places.slice(0, 3).map((place) => shortPlaceName(place.name)));

/** "Six 3-day safaris through Ngorongoro Crater, Arusha and Serengeti, from $1,620 per person." */
export function lengthIntro(days: number, summary: CollectionSummary, price: PriceText = usd): string {
	const places = topPlaces(summary);
	return sentence([`${countWord(summary.count)} ${days}-day ${safaris(summary.count)}${places ? ` through ${places}` : ''}`, fromPrice(summary, price)]);
}

/** The search description: the intro with the countries, in US dollars. */
export function lengthDescription(days: number, summary: CollectionSummary): string {
	const places = topPlaces(summary);
	const countries = countryWords(summary.countries);
	const opening = `${countWord(summary.count)} ${days}-day ${safaris(summary.count)}${countries ? ` in ${countries}` : ''}${places ? `, through ${places}` : ''}`;
	return `${sentence([opening, fromPrice(summary, usd)])}${compareLine(summary)}`;
}

/**
 * " Compare their routes, lengths and prices.", naming only what differs to
 * compare: nothing for a single safari, no prices when none is priced.
 */
export function compareLine(summary: CollectionSummary, lengths = false): string {
	if (summary.count < 2) return '';
	const items = ['routes', ...(lengths ? ['lengths'] : []), ...(summary.fromUsd !== null ? ['prices'] : [])];
	const words = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
	return ` Compare their ${words}.`;
}

// ---------------------------------------------------------------------------
// A place's safaris page (/destinations/serengeti-national-park/safaris).

/** The page's heading: "Serengeti safaris". */
export const placeHeading = (name: string) => `${shortPlaceName(name)} safaris`;

/** The search title: "Serengeti Safaris & Tours" (lib/seo fitTitle adds the brand when it fits). */
export const placeTitle = (name: string) => `${shortPlaceName(name)} Safaris & Tours`;

/** "Six safaris visit Serengeti National Park, lasting 3–10 days, from $1,750 per person." */
export function placeIntro(name: string, summary: CollectionSummary, price: PriceText = usd): string {
	const span = daySpan(summary.days);
	return sentence([`${countWord(summary.count)} ${safaris(summary.count)} ${summary.count === 1 ? 'visits' : 'visit'} ${name}`, span ? `lasting ${span}` : '', fromPrice(summary, price)]);
}

/** The search description: the intro, in US dollars, and what the list lets a visitor compare. */
export function placeDescription(name: string, summary: CollectionSummary): string {
	const lengths = Boolean(summary.days && summary.days.min !== summary.days.max);
	return `${placeIntro(name, summary)}${compareLine(summary, lengths)}`;
}

// ---------------------------------------------------------------------------
// A style page (/safaris/great-migration-safaris): the editor's own words.

export const styleTitle = (guide: Pick<StyleGuide, 'metaTitle' | 'name'>) => guide.metaTitle || guide.name;

export const styleDescription = (guide: Pick<StyleGuide, 'metaDescription' | 'shortDescription' | 'description'>) =>
	guide.metaDescription || guide.shortDescription || textContent(guide.description);

// ---------------------------------------------------------------------------
// Facts rows for the length and place pages (a style's is lib/safari-style styleFacts).

const countFact = (summary: CollectionSummary): Fact => ({ label: 'Safaris', value: summary.count ? String(summary.count) : '' });
const priceFact = (summary: CollectionSummary, price: PriceText): Fact => ({ label: 'From', value: summary.fromUsd !== null ? `${price(summary.fromUsd)} per person` : '' });
const present = (facts: Fact[]) => facts.filter((fact) => fact.value);

/** Count, how many places the routes take in, lowest price. */
export const lengthFacts = (summary: CollectionSummary, price: PriceText = usd): Fact[] =>
	present([countFact(summary), { label: 'Places visited', value: summary.places.length ? String(summary.places.length) : '' }, priceFact(summary, price)]);

/** Count, the span of lengths, lowest price. */
export const placeFacts = (summary: CollectionSummary, price: PriceText = usd): Fact[] =>
	present([countFact(summary), { label: 'Length', value: daySpan(summary.days) }, priceFact(summary, price)]);

// ---------------------------------------------------------------------------
// Structured data.

/** The listed safaris as ItemList entries, in the page's order. */
export const safariEntries = (tours: Pick<Tour, 'title' | 'slug'>[]) => tours.map((tour) => ({ name: tour.title, path: `/tours/${encodeURIComponent(tour.slug)}` }));

export type CollectionPageInput = {
	origin: string;
	/** The page's own address, e.g. /safaris/7-days. */
	path: string;
	/** The page's heading. */
	name: string;
	/** Words the page shows under its heading; left out when empty. */
	description?: string;
	/** Every safari the page lists, in its order. */
	tours: Pick<Tour, 'title' | 'slug'>[];
};

/**
 * The page as a CollectionPage (`{url}#page`) of the site's WebSite node
 * (lib/site-info, `/#website`), published by the company, whose main entity
 * is the list of its safaris. Nothing is said that the page does not show.
 */
export function collectionPageSchema(input: CollectionPageInput) {
	const url = absoluteUrl(input.origin, input.path);
	const list = itemListNode(input.origin, safariEntries(input.tours), { numberOfItems: input.tours.length });
	const description = input.description?.replace(/\s+/g, ' ').trim() ?? '';
	return {
		'@context': 'https://schema.org',
		'@type': 'CollectionPage',
		'@id': `${url}#page`,
		url,
		name: input.name,
		...(description ? { description } : {}),
		isPartOf: { '@id': `${absoluteUrl(input.origin, '/')}#website` },
		publisher: organizationRef(input.origin),
		...(list ? { mainEntity: list } : {})
	};
}
