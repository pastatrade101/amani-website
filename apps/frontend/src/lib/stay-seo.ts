import { safeUrl, textContent } from './home-content.js';
import { absoluteUrl, clampDescription, shareImageUrl, type Crumb } from './seo.js';
import { siteInfo } from './site-info.js';
import { bestForLabels, mapUrl, stayCoordinates, stayGallery, stayLocation, stayTypeLabel } from './stay-content.js';
import { sanitizeRichText } from './tour-html.js';
import { visibleText } from './visible-text.js';
import type { StayDetail } from './types/api.js';

// textContent turns tags into spaces; pull punctuation back onto its word.
const plain = (value?: string | null) => textContent(value).replace(/\s+([.,;:!?])/g, '$1');

/** An absolute URL for og:image and JSON-LD; bundled images resolve against the site. */
const absolute = (value: string, origin: string) => (value.startsWith('/') ? new URL(value, origin).href : value);

/** How many of the page's photos the LodgingBusiness lists. */
export const STAY_SCHEMA_IMAGES = 6;

/**
 * Amenities rendered before "Show all" (FIRST in stay-amenities.svelte); the
 * rest only exist after a click, so they are not marked up.
 */
export const STAY_AMENITIES_SHOWN = 12;

/** The longest description the LodgingBusiness carries; cut on a sentence or word. */
export const STAY_SCHEMA_DESCRIPTION_MAX = 300;

export { visibleText };

/**
 * The stay's own words as its page shows them. The page prints the short
 * description as a lead unless the full story already opens with it, so the
 * lead is used when it stands on the page by itself, and the story otherwise.
 * CMS meta descriptions are not on the page, so they never feed this.
 */
export function stayPageCopy(stay: Pick<StayDetail, 'short_description' | 'description'>): string {
	const lead = textContent(stay.short_description);
	const story = visibleText(sanitizeRichText(stay.description));
	const leadShown = Boolean(lead) && !textContent(stay.description).includes(lead.slice(0, 80));
	return leadShown ? lead : story;
}

/**
 * The address the page names, as a PostalAddress (null when it names none).
 * The hero's location line shows the park area and the country; the
 * "Location" tile falls back to the region only when there is no park area,
 * so the region is listed only then. A part that just repeats the country is
 * left out, as the page leaves it out.
 */
export function stayAddress(stay: Pick<StayDetail, 'park_area' | 'region' | 'country'>) {
	const country = stay.country?.trim() ?? '';
	const park = stay.park_area?.trim() ?? '';
	const region = stay.region?.trim() ?? '';
	const notCountry = (value: string) => Boolean(value) && value.toLowerCase() !== country.toLowerCase();
	const locality = notCountry(park) ? park : '';
	const shownRegion = !park && notCountry(region) ? region : '';
	if (!locality && !shownRegion && !country) return null;
	return {
		'@type': 'PostalAddress',
		...(locality ? { addressLocality: locality } : {}),
		...(shownRegion ? { addressRegion: shownRegion } : {}),
		...(country ? { addressCountry: country } : {})
	};
}

/**
 * "From $450 per night", exactly as the "Plan your stay" card prints it on the
 * server, only when the property shows its rates publicly. It is formatted
 * from the stored amount and currency, never the visitor's converted one.
 */
export function stayPriceRange(stay: Pick<StayDetail, 'show_rates_publicly' | 'price_per_night_from' | 'currency'>): string {
	if (stay.show_rates_publicly !== true) return '';
	const amount = Number(stay.price_per_night_from);
	if (!Number.isFinite(amount) || amount <= 0) return '';
	const currency = stay.currency || 'USD';
	let price: string;
	try {
		price = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
	} catch {
		price = `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
	}
	return `From ${price} per night`;
}

/** The amenities the page renders on load, in its order (sort_order), each name once. */
export function stayAmenityNames(stay: Pick<StayDetail, 'amenities'>): string[] {
	const names = [...(stay.amenities ?? [])]
		.filter((item) => item.name?.trim())
		.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
		.slice(0, STAY_AMENITIES_SHOWN)
		.map((item) => item.name.trim());
	return names.filter((name, index) => names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index);
}

/**
 * The property's photos that are on the page without opening the viewer: the
 * hero's lead photo, every photo once the "A closer look" mosaic shows (3 or
 * more), and with only two, the second when the "Why we recommend it" band
 * carries it. The viewer renders nothing while closed.
 */
export function stayShownPhotos(stay: Pick<StayDetail, 'name' | 'images' | 'hero_image_url' | 'image_url' | 'cover_image_url' | 'why_we_recommend'>): string[] {
	const photos = stayGallery(stay).map((photo) => photo.src);
	if (photos.length >= 3) return photos;
	return textContent(stay.why_we_recommend) ? photos : photos.slice(0, 1);
}

/**
 * The destination the breadcrumb names, with its guide (/destinations/{slug}).
 * The API's own `destination` is sent only when that place is published (an
 * explicit null when it is not); an older payload's list join counts only when
 * the place is among the published ones passed in (`published`, from the site
 * menus). Null without a published destination that has a slug, so the trail
 * never sends a visitor to a filtered list or a missing guide.
 */
export function stayGuidePlace(stay: Pick<StayDetail, 'destination' | 'destination_id' | 'destinations'>, published: { id: string; slug: string }[] = []): { id: string; name: string; href: string } | null {
	if (stay.destination !== undefined) {
		const place = stay.destination;
		return place?.id && place.name?.trim() && place.slug?.trim() ? { id: place.id, name: place.name.trim(), href: `/destinations/${encodeURIComponent(place.slug.trim())}` } : null;
	}
	const listed = stay.destination_id ? published.find((place) => place.id === stay.destination_id && place.slug?.trim()) : undefined;
	const name = stay.destinations?.name?.trim();
	return listed && name ? { id: listed.id, name, href: `/destinations/${encodeURIComponent(listed.slug.trim())}` } : null;
}

/**
 * The LodgingBusiness for a stay page, built only from what that page renders
 * without a click: its photos, the location line, the "View on the map" link
 * (geo and hasMap from the record's own coordinates), the amenities shown
 * before "Show all", the "Perfect for"
 * chips (audience), the destination it links to ("Explore …") and, when the
 * property shows rates, the nightly "from" price. Never ratings, reviews,
 * stars or the lodge's phone or email; the comfort level (Budget, Midrange,
 * Luxury) is not a star rating and no schema.org property fits it, so it
 * stays out.
 */
export function stayLodgingSchema(stay: StayDetail, origin: string) {
	const canonical = absoluteUrl(origin, `/stays/${encodeURIComponent(stay.slug)}`);
	const description = clampDescription(stayPageCopy(stay), STAY_SCHEMA_DESCRIPTION_MAX);
	const images = [...new Set(stayShownPhotos(stay).slice(0, STAY_SCHEMA_IMAGES).map((src) => shareImageUrl(origin, src)).filter(Boolean))];
	const address = stayAddress(stay);
	const coordinates = stayCoordinates(stay);
	const amenities = stayAmenityNames(stay);
	const audience = bestForLabels(stay.best_for);
	const destination = stay.destination?.slug && stay.destination.name?.trim() ? stay.destination : null;
	const destinationUrl = destination ? absoluteUrl(origin, `/destinations/${encodeURIComponent(destination.slug)}`) : '';
	const priceRange = stayPriceRange(stay);
	return {
		'@context': 'https://schema.org',
		'@type': 'LodgingBusiness',
		'@id': `${canonical}#lodging`,
		name: stay.name.trim(),
		url: canonical,
		...(description ? { description } : {}),
		...(images.length ? { image: images } : {}),
		...(address ? { address } : {}),
		...(coordinates ? { geo: { '@type': 'GeoCoordinates', latitude: coordinates.latitude, longitude: coordinates.longitude }, hasMap: mapUrl(coordinates) } : {}),
		...(destination ? { containedInPlace: { '@type': 'Place', '@id': `${destinationUrl}#place`, name: destination.name.trim(), url: destinationUrl } } : {}),
		...(amenities.length ? { amenityFeature: amenities.map((name) => ({ '@type': 'LocationFeatureSpecification', name, value: true })) } : {}),
		...(audience.length ? { audience: audience.map((audienceType) => ({ '@type': 'Audience', audienceType })) } : {}),
		...(priceRange ? { priceRange } : {})
	};
}

/**
 * Title, description, canonical URL, share image, breadcrumbs and JSON-LD for
 * a stay page. The share image is only ever the property's own photo (empty
 * without one). The breadcrumbs follow the hero's trail (Home is added by
 * <Seo>): Stays, the destination's guide (stayGuidePlace; `published` are the
 * published places), the stay. jsonLd holds the LodgingBusiness (see stayLodgingSchema).
 */
export function staySeo(stay: StayDetail, origin: string, published: { id: string; slug: string }[] = []) {
	const name = (stay.meta_title || stay.seo_title || stay.name).trim();
	const title = `${name} | Key2africa`;
	const type = stayTypeLabel(stay.lodge_type);
	const location = stayLocation(stay);
	const generated = `${type || 'A place to stay'}${location ? ` in ${location}` : ''}. See the safaris that stay here and plan your visit with ${siteInfo.brand}.`;
	const description = clampDescription(plain(stay.meta_description) || plain(stay.short_description) || plain(stay.description) || generated);
	const path = `/stays/${encodeURIComponent(stay.slug)}`;
	const canonical = absoluteUrl(origin, path);
	const photos = stayGallery(stay);
	const social = safeUrl(stay.social_image_url, '');
	const own = social && !social.startsWith('#') ? social : (photos[0]?.src ?? '');
	const image = own ? absolute(own, origin) : '';
	const place = stayGuidePlace(stay, published);
	const breadcrumbs: Crumb[] = [{ name: 'Stays', path: '/stays' }, ...(place ? [{ name: place.name, path: place.href }] : []), { name: stay.name, path }];
	return { title, description, canonical, image, noindex: stay.indexable === false, breadcrumbs, jsonLd: [stayLodgingSchema(stay, origin)] };
}
