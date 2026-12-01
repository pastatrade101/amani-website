import { safeUrl, textContent } from './home-content.js';
import { richTextWords } from './visible-text.js';
import { absoluteUrl, clampDescription, faqPageSchema, organizationRef, type FaqEntry } from './seo.js';
import { siteInfo } from './site-info.js';
import { placeHref, sortedDays, type PublishedPlace } from './tour-itinerary.js';
import type { ItineraryDay, TourDetail } from './types/api.js';

const DESCRIPTION_MAX = 160;
/** The trip's JSON-LD description is overview text; a long full description is cut here. */
const TRIP_DESCRIPTION_MAX = 300;

// textContent turns tags into spaces; pull punctuation back onto its word ("crater ." → "crater.").
const plain = (value?: string | null) => textContent(value).replace(/\s+([.,;:!?])/g, '$1');

/** Cuts on a word boundary so search snippets never end mid-word. */
export function clip(text: string, max = DESCRIPTION_MAX): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	const space = cut.lastIndexOf(' ');
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** An absolute URL for og:image and JSON-LD; bundled images resolve against the site. */
const absolute = (value: string, origin: string) => (value.startsWith('/') ? new URL(value, origin).href : value);

/** The "from" price the page shows in its hero and pricing section (amount and currency as stored). */
export type ShownPrice = { amount: number; currency: string };

/**
 * An Offer for the page's "From USD 1,750 · per person": the amount rounded as
 * the page rounds it, in the currency the page names (the server renders the
 * stored currency, never a converted one), pointing at the prices section.
 * minPrice says it is a "from" price. Null when the page shows "On request".
 */
export function fromPriceOffer(from: ShownPrice | null | undefined, pricesUrl: string) {
	const amount = Math.round(Number(from?.amount));
	const currency = (from?.currency ?? '').trim().toUpperCase();
	if (!(amount > 0) || !/^[A-Z]{3}$/.test(currency)) return null;
	return {
		'@type': 'Offer',
		price: amount,
		priceCurrency: currency,
		url: pricesUrl,
		priceSpecification: { '@type': 'UnitPriceSpecification', price: amount, minPrice: amount, priceCurrency: currency, unitText: 'person' }
	};
}

/**
 * The overview text the page opens with (safari-overview.svelte): the short
 * description, unless the full one already starts with it, else the full one.
 */
export function overviewText(tour: Pick<TourDetail, 'short_description' | 'full_description'>): string {
	const lead = textContent(tour.short_description);
	// The lead is printed as plain text; the full story through RichText.
	const full = richTextWords(tour.full_description);
	return lead && !textContent(tour.full_description).startsWith(lead.slice(0, 80)) ? lead : full;
}

/**
 * The day-by-day list as the itinerary section prints it: "Day N: title", the
 * one-line summary and the day's place. The page links a place to its guide
 * only when it is a published destination, so only those places carry the
 * guide's address (absolute, on `origin`); the rest carry a name only.
 */
export function itinerarySchema(days: ItineraryDay[], guides: { origin: string; destinations: PublishedPlace[] } | null = null) {
	if (!days.length) return null;
	return {
		'@type': 'ItemList',
		numberOfItems: days.length,
		itemListElement: days.map((day, index) => {
			const title = (day.title ?? '').trim();
			const summary = textContent(day.summary);
			const place = day.destination?.name?.trim() ?? '';
			const guide = place && guides ? placeHref(day.destination, guides.destinations) : '';
			const url = guide && guides ? absoluteUrl(guides.origin, guide) : '';
			return {
				'@type': 'ListItem',
				position: index + 1,
				name: title ? `Day ${day.day_number}: ${title}` : `Day ${day.day_number}`,
				...(summary ? { description: summary } : {}),
				...(place ? { item: { '@type': 'TouristDestination', name: place, ...(url ? { url } : {}) } } : {})
			};
		})
	};
}

/** A CMS timestamp as ISO 8601, or '' when it is missing or unreadable. */
export function isoTimestamp(value?: string | null): string {
	const date = value ? new Date(value) : null;
	return date && !Number.isNaN(date.getTime()) ? date.toISOString() : '';
}

/**
 * What the page renders that the structured data repeats: its "from" price,
 * its questions and the published destinations its places link to.
 */
export type TourPageFacts = { from?: ShownPrice | null; faqs?: FaqEntry[]; destinations?: PublishedPlace[] };

/**
 * Title, description, canonical URL and share image for a tour page, plus its
 * JSON-LD: the TouristTrip (`{canonical}#trip`), the WebPage about it, and a
 * FAQPage when the page shows answered questions. `fallbackImage` is the
 * bundled photo the hero uses when the tour has none; it serves the share card
 * only, never the trip. JSON-LD repeats only what the page shows; never a
 * rating or review.
 */
export function tourSeo(tour: TourDetail & { updated_at?: string | null }, origin: string, fallbackImage: string, shown: TourPageFacts = {}) {
	const name = (tour.meta_title || tour.seo_title || tour.title).trim();
	const title = `${name} | Key2africa`;
	const description = clip(plain(tour.meta_description) || plain(tour.short_description) || plain(tour.full_description) || siteInfo.description);
	// String join, not new URL(): on a translated page the base is www…/fr.
	const canonical = absoluteUrl(origin, `/tours/${encodeURIComponent(tour.slug)}`);
	const image = absolute(safeUrl(tour.og_image_url || tour.banner_image_url || tour.main_image_url, fallbackImage), origin);

	const tripId = `${canonical}#trip`;
	const about = clampDescription(overviewText(tour), TRIP_DESCRIPTION_MAX);
	// The hero's own photo; the bundled stand-in is not a photo of this tour.
	const photo = safeUrl(tour.banner_image_url || tour.main_image_url, '');
	const offer = fromPriceOffer(shown.from, `${canonical}#prices`);
	const itinerary = itinerarySchema(sortedDays(tour.itinerary_days), { origin, destinations: shown.destinations ?? [] });
	const trip = {
		'@context': 'https://schema.org',
		'@type': 'TouristTrip',
		'@id': tripId,
		name: tour.title.trim(),
		...(about ? { description: about } : {}),
		url: canonical,
		...(photo && !photo.startsWith('#') ? { image: absoluteUrl(origin, photo) } : {}),
		provider: organizationRef(origin),
		...(offer ? { offers: offer } : {}),
		...(itinerary ? { itinerary } : {})
	};
	const modified = isoTimestamp(tour.updated_at);
	const webPage = {
		'@context': 'https://schema.org',
		'@type': 'WebPage',
		'@id': `${canonical}#page`,
		url: canonical,
		name: tour.title.trim(),
		...(modified ? { dateModified: modified } : {}),
		about: { '@id': tripId },
		publisher: organizationRef(origin)
	};
	const faq = faqPageSchema(canonical, shown.faqs ?? []);
	return { title, description, canonical, image, jsonLd: faq ? [trip, webPage, faq] : [trip, webPage] };
}
