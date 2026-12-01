import { error, redirect } from '@sveltejs/kit';
import { apiGet, ApiError } from '$lib/server/api';
import { allPublishedTours } from '$lib/server/tours';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { enquire } from '$lib/server/enquiry';
import { allFacts, catalogueCounts, isIndexable, placeLinks, placeList, placeSafarisHref, summarize } from '$lib/safari-collections';
import { indexableStyleLinks, lengthLinksAmong, placeCountry } from '$lib/place-links';
import type { DestinationDetail } from '$lib/destination-content';
import type { Actions, PageServerLoad } from './$types';

/**
 * /destinations/{slug}/safaris: every published safari that visits a
 * published place, as the tours filter would list them. A place no safari
 * visits has no such page (404); with fewer than COLLECTION_MIN_TOURS the
 * page is noindex (the page decides that from the count). The place's guide,
 * questions and all stay on its own page.
 */
export const load: PageServerLoad = async ({ fetch, params, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	const [destination, chrome, tours] = await Promise.all([
		apiGet<DestinationDetail>(`destinations/${encodeURIComponent(params.slug)}`, fetch).catch((e: unknown) => (e instanceof ApiError ? e : new ApiError(503))),
		loadSiteChrome(fetch),
		allPublishedTours(fetch)
	]);
	if (destination instanceof ApiError) error(destination.status === 404 ? 404 : 503, destination.status === 404 ? 'This destination is no longer available.' : 'We couldn’t load this destination. Please try again shortly.');
	if (destination.status && destination.status !== 'published') error(404, 'This destination is no longer available.');
	if (destination.slug && destination.slug !== params.slug) redirect(308, placeSafarisHref(destination.slug));
	if (tours === null) error(503, 'We couldn’t load these safaris. Please try again shortly.');

	const facts = allFacts(tours);
	const list = placeList(facts, destination.id);
	if (!list.length) error(404, `None of our safaris visit ${destination.name} at the moment.`);
	const summary = summarize(list);
	return {
		// Too few safaris to index (the layout also leaves out language alternates).
		noindex: !isIndexable(list.length),
		chrome,
		siteOrigin: url.origin,
		// Only what this page shows: the guide, scores and questions belong to the place's own page.
		destination: {
			id: destination.id,
			name: destination.name,
			slug: destination.slug,
			country: destination.country,
			region: destination.region ?? null,
			banner_image_url: destination.banner_image_url ?? null,
			main_image_url: destination.main_image_url ?? null,
			image_url: destination.image_url ?? null,
			og_image_url: destination.og_image_url ?? null
		},
		tours: list.map((item) => item.tour),
		summary,
		// The other places on these routes; each leads to its own safaris page once the catalogue has enough there.
		combined: placeLinks(summary.places, chrome.destinations, facts, destination.id),
		// The styles among these safaris (counted here) whose own page is worth indexing.
		styles: indexableStyleLinks(list, chrome.categories, catalogueCounts(facts).styles),
		// The lengths among these safaris that have a page of their own, counted here.
		lengths: lengthLinksAmong(list, facts),
		// The breadcrumb's country step, when that country has a page.
		country: placeCountry(destination.country)
	};
};

export const actions: Actions = { enquire };
