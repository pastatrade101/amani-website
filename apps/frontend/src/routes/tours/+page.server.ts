import { apiGet } from '$lib/server/api';
import { allPublishedTours } from '$lib/server/tours';
import { enquire } from '$lib/server/enquiry';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { parseTourQuery, tourFacts } from '$lib/tour-filter';
import { toursCanonical } from '$lib/collection-links';
import { catalogueCounts } from '$lib/safari-collections';
import { browseGroups } from '$lib/footer-links';
import { approvedReviews, averageRating, type GuestReview } from '$lib/homepage-guides';
import type { Paginated, Tour } from '$lib/types/api';
import type { FaqItem } from '$lib/components/faq/faq-list.svelte';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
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
	const facts = (tours ?? []).map(tourFacts);
	// Counted from the safaris this page lists, not the five-minute catalogue,
	// so its links and numbers agree with the list. The header and footer read
	// these too; while the tours can't be read they keep the catalogue's.
	const counts = tours ? catalogueCounts(facts) : null;
	return {
		// A list filtered to just one style, place or length is that collection's
		// own page once it has one worth indexing; anything else is /tours. Decided
		// here, from the address served, so the layout's language alternates name
		// the same page as the canonical link.
		canonicalPath: toursCanonical(query, facts, { categories: chrome.categories, destinations: chrome.destinations }),
		faqs,
		faqStyleId,
		generalFaqs,
		reviews: reviews ? approvedReviews(reviews.items, 100) : [],
		reviewTotal: reviews?.pagination.total ?? 0,
		reviewAverage: reviews ? averageRating(reviews.items) : null,
		siteOrigin: url.origin,
		...chrome,
		counts: counts ?? chrome.counts,
		// Every style, length and place page under the list, server-rendered so
		// they are reachable from /tours whatever the filter shows. Published
		// places only: the built-in stand-ins (API down) have no pages.
		browse: browseGroups(chrome.categories, chrome.destinationsAreReference ? [] : chrome.destinations, counts),
		tours: tours ?? [],
		toursUnavailable: tours === null,
		query
	};
};

export const actions: Actions = {
	enquire
};
