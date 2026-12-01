import { apiGet } from '$lib/server/api';
import { allPublishedTours } from '$lib/server/tours';
import { enquire } from '$lib/server/enquiry';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { parseTourQuery, tourFacts } from '$lib/tour-filter';
import { toursCanonical } from '$lib/collection-links';
import { approvedReviews, averageRating, type GuestReview } from '$lib/homepage-guides';
import type { Paginated, Tour } from '$lib/types/api';
import type { FaqItem } from '$lib/components/faq/faq-list.svelte';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	// Filter links (?destination_id=…&category_id=…&search=…, from older menus
	// and pages, places with too few safaris for a page of their own, and the
	// home search) parse into the same query.
	const query = parseTourQuery(url.searchParams);
	// A list filtered to one safari style shows that style's questions too, as its own page (/safaris/{slug}) does.
	const faqStyleId = query.styles.length === 1 ? query.styles[0] : '';
	const [chrome, tours, faqs, generalFaqs, reviews] = await Promise.all([
		loadSiteChrome(fetch),
		allPublishedTours(fetch),
		faqStyleId
			? apiGet<Paginated<FaqItem>>(`faqs?placement=category&target_id=${encodeURIComponent(faqStyleId)}&limit=50`, fetch).then((r) => r.items).catch(() => [] as FaqItem[])
			: ([] as FaqItem[]),
		// The general safari questions (the home page's), for any list without a style of its own.
		apiGet<Paginated<FaqItem>>('faqs?placement=home&limit=12', fetch).then((r) => r.items).catch(() => [] as FaqItem[]),
		apiGet<Paginated<GuestReview>>('reviews?status=approved&limit=100', fetch).catch(() => null)
	]);
	return {
		// A list filtered to just one style, place or length is that collection's
		// own page once it has one worth indexing; anything else is /tours. Decided
		// here, from the address served, so the layout's language alternates name
		// the same page as the canonical link.
		canonicalPath: toursCanonical(query, (tours ?? []).map(tourFacts), { categories: chrome.categories, destinations: chrome.destinations }),
		faqs,
		faqStyleId,
		generalFaqs,
		reviews: reviews ? approvedReviews(reviews.items, 100) : [],
		reviewTotal: reviews?.pagination.total ?? 0,
		reviewAverage: reviews ? averageRating(reviews.items) : null,
		siteOrigin: url.origin,
		...chrome,
		tours: tours ?? [],
		toursUnavailable: tours === null,
		query
	};
};

export const actions: Actions = {
	enquire
};
