import { apiGet } from '$lib/server/api';
import { linkedSections, mergeSections } from '$lib/home-content';
import { referenceActivities, referenceDestinations } from '$lib/data/reference';
import { loadCatalogue } from './catalogue';
import { averageRating, type GuestReview } from '$lib/homepage-guides';
import type { TourFacts } from '$lib/tour-filter';
import type { Activity, Category, Destination, HomepageSection, Paginated, Stay, Tour } from '$lib/types/api';

/**
 * What the site header and footer need on every public page: which homepage
 * sections are switched on (the menus follow them), the destinations and
 * activities in the menus, the tour categories, and a few tours and stays for
 * the Tours and Stays menus. Each part fails soft, so a slow API never blanks a page.
 * `counts` (safaris per style, length and place, from the five-minute
 * catalogue) lets every page link only to collection pages that exist; null
 * while the tours can't be read.
 */
export async function loadSiteChrome(fetch: typeof globalThis.fetch) {
	const [homepage, destinations, activities, categories, tours, stays, homeFaqs, journal, catalogue, reviews] = await Promise.allSettled([
		apiGet<HomepageSection[]>('homepage', fetch),
		apiGet<Paginated<Destination>>('destinations?status=published&limit=100', fetch),
		apiGet<Paginated<Activity>>('activities?status=published&limit=12', fetch),
		apiGet<Paginated<Category>>('categories?status=published&limit=100', fetch),
		apiGet<Paginated<Tour>>('tours?status=published&limit=6', fetch),
		apiGet<Paginated<Stay>>('lodges?status=published&limit=6', fetch),
		apiGet<Paginated<{ id: string }>>('faqs?placement=home&limit=1', fetch),
		apiGet<Paginated<{ id: string }>>('blog?view=card&limit=1', fetch),
		loadCatalogue(fetch),
		apiGet<Paginated<GuestReview>>('reviews?status=approved&limit=100', fetch)
	]);
	const sections = mergeSections(homepage.status === 'fulfilled' && Array.isArray(homepage.value) ? homepage.value : []);
	// The home FAQ section only renders with questions placed on it, so the
	// footer's link to it follows the same rule.
	const noHomeFaqs = homeFaqs.status === 'fulfilled' && homeFaqs.value.pagination.total === 0;
	// The travel journal is linked once it has a published article.
	const hasJournal = journal.status === 'fulfilled' && journal.value.pagination.total > 0;
	return {
		sections,
		visible: [...linkedSections(sections, noHomeFaqs), ...(hasJournal ? ['journal'] : [])],
		destinations: destinations.status === 'fulfilled' ? destinations.value.items : referenceDestinations,
		destinationsAreReference: destinations.status === 'rejected',
		activities: activities.status === 'fulfilled' ? activities.value.items : referenceActivities,
		categories: categories.status === 'fulfilled' ? categories.value.items : [],
		navTours: tours.status === 'fulfilled' ? tours.value.items : [],
		navStays: stays.status === 'fulfilled' ? stays.value.items : [],
		counts: catalogue.status === 'fulfilled' ? (catalogue.value?.counts ?? null) : null,
		// The desktop Tours menu: one photo per safari style, from its own safaris
		// (featured first), and how many safaris are published in all.
		stylePhotos: catalogue.status === 'fulfilled' && catalogue.value ? stylePhotos(catalogue.value.facts) : {},
		totalTours: catalogue.status === 'fulfilled' && catalogue.value ? catalogue.value.tours.length : null,
		// The top bar's rating: the approved guest reviews, as on the home and About pages.
		reviewStats:
			reviews.status === 'fulfilled' && reviews.value.pagination.total > 0
				? { average: averageRating(reviews.value.items), total: reviews.value.pagination.total }
				: null
	};
}

/** A photo for each style (category id): its featured safari's own photo, else its newest one's. */
function stylePhotos(facts: TourFacts[]): Record<string, string> {
	const photos: Record<string, string> = {};
	const ranked = [...facts].sort((a, b) => Number(Boolean(b.tour.is_featured)) - Number(Boolean(a.tour.is_featured)) || a.index - b.index);
	for (const { style, tour } of ranked) {
		const photo = tour.main_image_url_thumbnail || tour.main_image_url || tour.banner_image_url;
		if (style && photo && !photos[style]) photos[style] = photo;
	}
	return photos;
}

export type SiteChrome = Awaited<ReturnType<typeof loadSiteChrome>>;
