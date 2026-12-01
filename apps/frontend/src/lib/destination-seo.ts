import { absoluteUrl, clampDescription, shareImageUrl, type FaqEntry } from './seo.js';
import { countryHref, toEastAfricaCountry } from './countries.js';
import { destinationHref, destinationImage, type DestinationDetail, type GuideBlock } from './destination-content.js';
import { richTextWords } from './visible-text.js';

/**
 * JSON-LD for the place pages (/destinations/{slug}) and the country pages
 * (/destinations/kenya). Every value comes from the same record the page
 * renders and is visible there; an empty field leaves its property out. No
 * ratings: the pages' 1–10 scores are the company's own opinion.
 */

/** CMS rich text as the page shows it (sanitised first), as plain text with punctuation back on its word. */
const plain = richTextWords;

/** A place page's TouristDestination @id: `{origin}/destinations/{slug}#place`. */
export const destinationPlaceId = (origin: string, place: { slug: string }) => `${absoluteUrl(origin, destinationHref(place))}#place`;

/** A country page's Country @id (`{origin}/destinations/kenya#place`), or '' for a country without a page. */
export function countryPlaceId(origin: string, name: unknown): string {
	const country = toEastAfricaCountry(name);
	return country ? `${absoluteUrl(origin, countryHref(country))}#place` : '';
}

/**
 * The record's own coordinates: both real numbers in range, as the page's map
 * link requires. 0,0 is how a blank pair gets saved, never an East African place.
 */
export function destinationCoordinates(d: Pick<DestinationDetail, 'latitude' | 'longitude'>): { latitude: number; longitude: number } | null {
	const { latitude, longitude } = d;
	if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
	if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) return null;
	return { latitude, longitude };
}

/** The guide's "facts" lists (Size, Established, Best time to visit…), label and value as the page lists them. */
export function guideFacts(blocks: GuideBlock[]) {
	return blocks
		.filter((block) => block.type === 'facts')
		.flatMap((block) => block.items)
		.map((item) => ({ name: item.title.trim(), value: plain(item.body) }))
		.filter((fact) => fact.name && fact.value)
		.map((fact) => ({ '@type': 'PropertyValue', name: fact.name, value: fact.value }));
}

/** The FAQ library's questions the page lists under the guide: those a guide FAQ block doesn't already answer. */
export function libraryFaqs<T extends { question: string }>(blocks: GuideBlock[], faqs: T[]): T[] {
	const embedded = new Set(blocks.filter((block) => block.type === 'faq').flatMap((block) => block.items.map((item) => item.title.trim().toLowerCase())));
	return faqs.filter((faq) => !embedded.has(String(faq.question ?? '').trim().toLowerCase()));
}

/**
 * Every question the page shows, in its order: the guide's FAQ blocks where
 * they sit in the guide, then the library list (pass the list the page renders).
 */
export function destinationFaqEntries(blocks: GuideBlock[], shownLibrary: { question?: string | null; answer?: string | null }[]): FaqEntry[] {
	return [
		...blocks.filter((block) => block.type === 'faq').flatMap((block) => block.items.map((item) => ({ question: item.title, answer: plain(item.body) }))),
		// The library list skips a question or answer that is only whitespace, as the page does.
		...shownLibrary.filter((faq) => faq.question?.trim() && faq.answer?.trim()).map((faq) => ({ question: faq.question!.trim(), answer: plain(faq.answer) }))
	];
}

/**
 * The place as a TouristDestination: its name, the hero's intro (or the start of
 * the "About" copy), its hero photo, its CMS coordinates, the country page it
 * belongs to and the guide's quick facts. Scores and budgets stay out.
 */
export function destinationSchema(d: DestinationDetail, origin: string, blocks: GuideBlock[]) {
	const url = absoluteUrl(origin, destinationHref(d));
	const description = plain(d.short_description) || clampDescription(plain(d.description));
	const image = shareImageUrl(origin, destinationImage(d, true));
	const geo = destinationCoordinates(d);
	const country = toEastAfricaCountry(d.country);
	const facts = guideFacts(blocks);
	return {
		'@context': 'https://schema.org',
		'@type': 'TouristDestination',
		'@id': destinationPlaceId(origin, d),
		name: d.name,
		...(description ? { description } : {}),
		url,
		...(image ? { image } : {}),
		...(geo ? { geo: { '@type': 'GeoCoordinates', ...geo } } : {}),
		...(country ? { containedInPlace: { '@type': 'Country', '@id': countryPlaceId(origin, country), name: country, url: absoluteUrl(origin, countryHref(country)) } } : {}),
		...(facts.length ? { additionalProperty: facts } : {})
	};
}

/** What a country page shows about the country itself (its page data's `country`). */
export type CountryPageFacts = { name: string; intro?: string; hero?: string; heroAlt?: string; capital?: string; currency?: string };

/**
 * The Country node a country page is about: its name, the country record's own
 * hero photo (not a place's photo standing in for it) and the "Before you go"
 * capital and currency.
 */
export function countrySchema(origin: string, country: CountryPageFacts) {
	const url = absoluteUrl(origin, countryHref(country.name));
	// The page's alt text is the country's name only when the photo is the country record's own.
	const image = country.heroAlt === country.name ? shareImageUrl(origin, country.hero) : '';
	const facts = [
		{ name: 'Capital', value: country.capital?.trim() ?? '' },
		{ name: 'Currency', value: country.currency?.trim() ?? '' }
	].filter((fact) => fact.value);
	return {
		'@context': 'https://schema.org',
		'@type': 'Country',
		'@id': `${url}#place`,
		name: country.name,
		url,
		...(image ? { image } : {}),
		...(facts.length ? { additionalProperty: facts.map((fact) => ({ '@type': 'PropertyValue', ...fact })) } : {})
	};
}

/** The country page as a CollectionPage about the Country, listing its places in the page's order. */
export function countryPageSchema(origin: string, canonical: string, country: CountryPageFacts, listed: { name: string; slug: string }[]) {
	const intro = country.intro?.trim() ?? '';
	const about = countryPlaceId(origin, country.name);
	return {
		'@context': 'https://schema.org',
		'@type': 'CollectionPage',
		name: country.name,
		url: canonical,
		...(intro ? { description: intro } : {}),
		...(about ? { about: { '@id': about } } : {}),
		...(listed.length
			? { mainEntity: { '@type': 'ItemList', itemListElement: listed.map((place, i) => ({ '@type': 'ListItem', position: i + 1, name: place.name, url: absoluteUrl(origin, destinationHref(place)) })) } }
			: {})
	};
}
