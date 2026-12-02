import { imageVariantsFor } from '$lib/server/image-variants';
import { apiGet } from '$lib/server/api';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { loadContactDetails } from '$lib/server/company';
import { approvedReviews, averageRating, type GuestReview } from '$lib/homepage-guides';
import { countryGroups } from '$lib/countries';
import { safeUrl } from '$lib/home-content';
import type { Country, Destination, HomepageSection, Paginated } from '$lib/types/api';
import type { PageServerLoad } from './$types';

/**
 * The company page. Everything on it comes from the CMS or the catalogue: the
 * approach and planning steps are the homepage's own records, the countries are
 * the ones with published places, the counts are live and the reviews are the
 * approved ones. Each part fails soft, so a slow API never blanks the page.
 */
export const load: PageServerLoad = async ({ fetch, url }) => {
	const [chrome, contact, countries, tours, stays, reviews, sections] = await Promise.all([
		loadSiteChrome(fetch),
		loadContactDetails(fetch),
		apiGet<Paginated<Country>>('countries?limit=50', fetch).then((r) => r.items).catch(() => [] as Country[]),
		apiGet<Paginated<{ id: string }>>('tours?status=published&limit=1', fetch).then((r) => r.pagination.total).catch(() => 0),
		apiGet<Paginated<{ id: string }>>('lodges?status=published&limit=1', fetch).then((r) => r.pagination.total).catch(() => 0),
		apiGet<Paginated<GuestReview>>('reviews?status=approved&limit=100', fetch).catch(() => null),
		// The CMS's "About page hero" record (Admin → Homepage): its photos and words.
		apiGet<HomepageSection[]>('homepage', fetch).catch(() => [] as HomepageSection[])
	]);
	const heroRow = (Array.isArray(sections) ? sections : []).find((s) => s.section_key === 'about_hero' && s.is_active !== false);
	const savedPhotos = Array.isArray(heroRow?.extra_data?.hero_slides) ? (heroRow.extra_data.hero_slides as Array<Record<string, unknown>>) : [];
	const hero = {
		title: String(heroRow?.title ?? '').trim(),
		intro: String(heroRow?.subtitle ?? heroRow?.content ?? '').trim(),
		photos: savedPhotos
			.map((slide) => ({ src: safeUrl(String(slide?.image_url ?? ''), ''), alt: String(slide?.alt ?? '').trim() }))
			.filter((photo) => photo.src)
			.slice(0, 5)
	};

	// Countries with published places, in the site's country order, each with
	// its CMS photo or else the photo of one of its own places.
	const places = chrome.destinationsAreReference ? [] : chrome.destinations;
	const photoOf = (d: Destination) => safeUrl(d.banner_image_url || d.main_image_url || d.image_url, '');
	const regions = countryGroups(places).map((group) => {
		const record = countries.find((c) => c.slug === group.slug && c.status !== 'draft' && c.status !== 'archived');
		// Featured places first, so a country is named by its best-known parks.
		const own = places.filter((d) => countryGroups([d])[0]?.slug === group.slug).sort((a, b) => Number(!a.is_featured) - Number(!b.is_featured));
		const photo = safeUrl(record?.hero_image_url, '') || own.map(photoOf).find(Boolean) || '';
		return { name: group.name, href: group.href, count: group.count, photo, highlights: own.slice(0, 3).map((d) => d.name) };
	});

	const page = {
		siteOrigin: url.origin,
		hero,
		contact,
		regions,
		counts: { tours, stays, places: places.length },
		reviews: reviews ? approvedReviews(reviews.items, 24) : [],
		reviewTotal: reviews?.pagination.total ?? 0,
		reviewAverage: reviews ? averageRating(reviews.items) : null
	};
	// Smaller copies of photos whose records came without them.
	return { ...page, imageVariants: await imageVariantsFor({ ...page, chrome }, fetch) };
};
