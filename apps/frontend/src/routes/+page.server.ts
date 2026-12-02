import { publishedGallery, type GalleryPhoto } from '$lib/homepage-gallery';
import { approvedReviews, averageRating, type GuestReview } from '$lib/homepage-guides';
import { apiGet } from '$lib/server/api';
import { loadCatalogue } from '$lib/server/catalogue';
import { enquire } from '$lib/server/enquiry';
import { mergeSections, tourFilters } from '$lib/home-content';
import { referenceActivities, referenceDestinations } from '$lib/data/reference';
import type { Activity, Category, Destination, HomepageSection, Paginated, Stay, Tour } from '$lib/types/api';
import { fallbackSeasons, type Season } from '$lib/seasons';
import type { JournalPost } from '$lib/journal';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	const { filters, query } = tourFilters(url.searchParams);
	// "Which safari should you choose?" shows the tours marked Popular in the
	// CMS (Tours → Essentials → Popular tour); a search shows every match.
	const searching = Boolean(filters.search || filters.destination_id || filters.category_id);
	if (!searching) query.set('is_popular', 'true');
	const [catalogue, journal, stays, latest, homepage, destinations, activities, categories, tours, seasons, reviews, faqs, gallery, optionalActivities] = await Promise.allSettled([
		// Safaris per style, length and place (the five-minute catalogue every
		// page's header and footer share), so they link only to pages that exist.
		// Also sent before the search, for the same reason.
		loadCatalogue(fetch),
		// The travel journal is linked from the header and footer once it has a published article (as loadSiteChrome does).
		// The newest articles for the journal section (newest first from the API).
		apiGet<Paginated<JournalPost>>('blog?view=card&limit=6', fetch),
		apiGet<Paginated<Stay>>('lodges?status=published&limit=4', fetch),
		// The Tours menu shows the newest tours (sent first, so the list below stays the last tours request).
		apiGet<Paginated<Tour>>('tours?status=published&limit=6', fetch),
		apiGet<HomepageSection[]>('homepage', fetch),
		apiGet<Paginated<Destination>>('destinations?status=published&limit=100', fetch),
		apiGet<Paginated<Activity>>('activities?status=published&limit=12', fetch),
		apiGet<Paginated<Category>>('categories?status=published&limit=100', fetch),
		apiGet<Paginated<Tour>>(`tours?${query}`, fetch),
		apiGet<Paginated<Season>>('seasons?status=published&limit=24', fetch),
		// Enough approved reviews to average for the hero rating and fill the reviews slider.
		apiGet<Paginated<GuestReview>>('reviews?status=approved&limit=100', fetch),
		apiGet<Paginated<{id:string;question:string;answer:string}>>('faqs?placement=home&limit=12', fetch),
		apiGet<Paginated<GalleryPhoto>>('gallery?status=published&media_type=image&limit=24', fetch),
        apiGet<import('$lib/types/api').TourActivityItem[]>('activities/optional',fetch)
	]);
	// No tour marked Popular yet: the section shows the newest ones rather than nothing.
	const shown = !searching && tours.status === 'fulfilled' && tours.value.items.length === 0
		? await Promise.allSettled([apiGet<Paginated<Tour>>(`tours?${new URLSearchParams({ status: 'published', limit: '12' })}`, fetch)]).then(([r]) => r)
		: tours;
	return {
		siteOrigin: url.origin,
		hasJournal: journal.status === 'fulfilled' && journal.value.pagination.total > 0,
		posts: journal.status === 'fulfilled' ? journal.value.items.filter((post) => post.slug && post.title) : [],
        optionalActivities: optionalActivities.status === 'fulfilled' ? optionalActivities.value : [],
		gallery: gallery.status === 'fulfilled' ? publishedGallery(gallery.value.items) : [],
		// The home reviews slider shows every approved review it was sent.
		reviews: reviews.status === 'fulfilled' ? approvedReviews(reviews.value.items, 24) : [],
		reviewTotal: reviews.status === 'fulfilled' ? reviews.value.pagination.total : 0,
		reviewAverage: reviews.status === 'fulfilled' ? averageRating(reviews.value.items) : null,
		faqs: faqs.status === 'fulfilled' ? faqs.value.items : null,
		sections: mergeSections(homepage.status === 'fulfilled' && Array.isArray(homepage.value) ? homepage.value : []),
		destinations: destinations.status === 'fulfilled' ? destinations.value.items : referenceDestinations,
		activities: activities.status === 'fulfilled' ? activities.value.items : referenceActivities,
		categories: categories.status === 'fulfilled' ? categories.value.items : [],
		tours: shown.status === 'fulfilled' ? shown.value.items : [],
		navStays: stays.status === 'fulfilled' ? stays.value.items : [],
		navTours: latest.status === 'fulfilled' ? latest.value.items : [],
		// Built-in seasons only when the API is unreachable; an empty CMS list hides the cards.
		seasons: seasons.status === 'fulfilled' ? seasons.value.items : fallbackSeasons,
		tourTotal: shown.status === 'fulfilled' ? shown.value.pagination.total : 0,
		page: Number(query.get('page')),
		pageCount: shown.status === 'fulfilled' ? shown.value.pagination.totalPages : 1,
		toursUnavailable: shown.status === 'rejected',
		destinationsAreReference: destinations.status === 'rejected',
		// Null while the tours can't be read: the menus then leave those links out.
		counts: catalogue.status === 'fulfilled' ? (catalogue.value?.counts ?? null) : null,
		filters
	};
};

export const actions: Actions = {
	enquire
};
