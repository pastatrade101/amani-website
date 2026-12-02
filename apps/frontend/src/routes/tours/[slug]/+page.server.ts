import { error, redirect } from '@sveltejs/kit';
import { apiGet, ApiError } from '$lib/server/api';
import { enquire } from '$lib/server/enquiry';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { loadCatalogue } from '$lib/server/catalogue';
import { imageVariantsFor } from '$lib/server/image-variants';
import { approvedReviews, type GuestReview } from '$lib/homepage-guides';
import { currentFacts, relatedTours, tourLinks } from '$lib/related-tours';
import type { Paginated, TourDetail } from '$lib/types/api';
import type { FaqItem } from '$lib/components/faq/faq-list.svelte';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, params, url, request, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	// The API only returns published tours to the public; header/footer data fails soft on its own.
	// The catalogue (shared with the header's counts, five minutes) is null while the API is down.
	const [tour, chrome, catalogue] = await Promise.all([
		apiGet<TourDetail>(`tours/${encodeURIComponent(params.slug)}`, fetch).catch((reason: unknown) => (reason instanceof ApiError ? reason : new ApiError(503))),
		loadSiteChrome(fetch),
		loadCatalogue(fetch)
	]);
	if (tour instanceof ApiError) {
		if (tour.status === 404 || tour.status === 400) error(404, 'We couldn’t find that safari. It may have been renamed or is no longer offered.');
		error(503, 'We can’t show this safari right now. Please try again in a few minutes.');
	}
	// A tour can also be opened by its id; send people to the address worth sharing.
	// GET only, so a form posted to the old address is never sent twice.
	if (request.method === 'GET' && tour.slug && tour.slug !== params.slug) redirect(301, `/tours/${encodeURIComponent(tour.slug)}${url.search}`);
	// The questions the FAQ library places on this tour, in the library's order.
	const [faqs, reviews] = await Promise.all([
		apiGet<Paginated<FaqItem>>(`faqs?placement=tour&target_id=${encodeURIComponent(tour.id)}&limit=50`, fetch).then(r => r.items).catch(() => [] as FaqItem[]),
		apiGet<Paginated<GuestReview>>('reviews?status=approved&limit=3', fetch).then(r => ({ items: approvedReviews(r.items), total: r.pagination.total })).catch(() => ({ items: [] as GuestReview[], total: 0 }))
	]);
	// The safaris most like this one, from the whole catalogue. This safari's own facts come
	// from the record just read, never the catalogue's copy (up to five minutes old), so the
	// length, places and style below match the hero right after an edit. Without the
	// catalogue the row keeps the newest tours, as before.
	const current = currentFacts(tour, catalogue?.facts);
	const related = catalogue ? relatedTours(current, catalogue.facts).map((item) => item.tour) : chrome.navTours.filter((item) => item.id !== tour.id).slice(0, 3);
	// The stand-in places shown while the destinations can't be read have no guide of their own.
	const destinations = chrome.destinationsAreReference ? [] : chrome.destinations;
	// The route's places from the fresh record too: its listed places and every day's stop.
	const routeIds = [...current.placeIds, ...(tour.itinerary_days ?? []).map((day) => day.destination?.id || day.destination_id || '').filter(Boolean)];
	const links = tourLinks({ tour, days: current.days, routeIds, counts: catalogue?.counts ?? null, categories: chrome.categories, destinations });
	const page = { siteOrigin: url.origin, tour, faqs, reviews: reviews.items, reviewTotal: reviews.total, related, relatedScored: Boolean(catalogue), links };
	// Smaller copies of the photos whose records came without them (itinerary stops, lodges).
	return { ...page, imageVariants: await imageVariantsFor({ ...page, chrome }, fetch) };
};

export const actions: Actions = {
	enquire
};
