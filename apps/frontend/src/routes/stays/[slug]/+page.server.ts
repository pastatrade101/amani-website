import { imageVariantsFor } from '$lib/server/image-variants';
import { error } from '@sveltejs/kit';
import { apiGet, ApiError } from '$lib/server/api';
import { enquire } from '$lib/server/enquiry';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { loadPlaceSafariCounts } from '$lib/server/collection-counts';
import { loadStayIndex } from '$lib/server/stay-index';
import { shownNearbyStays, staysAtPlace } from '$lib/stay-links';
import type { Paginated, Stay, StayDetail } from '$lib/types/api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, params, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	// The API only returns published, public properties to the public; the rest fails soft on its own.
	const [stay, chrome, navStays, safariCounts, stayIndex] = await Promise.all([
		apiGet<StayDetail>(`lodges/${encodeURIComponent(params.slug)}`, fetch).catch((reason: unknown) => (reason instanceof ApiError ? reason : new ApiError(503))),
		loadSiteChrome(fetch),
		apiGet<Paginated<Stay>>('lodges?status=published&is_featured=true&limit=4', fetch).then((result) => result.items).catch((): Stay[] => []),
		// How many safaris visit each place: "Safaris to …" leads to a place's own safaris page once it has one.
		loadPlaceSafariCounts(fetch),
		// Every published stay (five-minute cache), so each one is linked from the others at its place.
		loadStayIndex(fetch)
	]);
	if (stay instanceof ApiError) {
		if (stay.status === 404 || stay.status === 400) error(404, 'We couldn’t find that place to stay. It may have been renamed or is no longer offered.');
		error(503, 'We can’t show this place to stay right now. Please try again in a few minutes.');
	}
	// Every other published stay at the same place, A to Z, less the cards above it.
	const placeId = stay.destination_id ?? stay.destination?.id ?? null;
	const moreStays = staysAtPlace(stayIndex, placeId, [stay.id, ...shownNearbyStays(stay).map((other) => other.id)]);
	const page = { siteOrigin: url.origin, stay, navStays, safariCounts, moreStays };
	// Smaller copies of photos whose records came without them.
	return { ...page, imageVariants: await imageVariantsFor({ ...page, chrome }, fetch) };
};

export const actions: Actions = {
	enquire
};
