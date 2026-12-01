import { loadSiteChrome } from '$lib/server/site-chrome';
import { plannerData } from '$lib/server/planner-data';
import { planTrip } from '$lib/server/plan-trip';
import type { Actions, PageServerLoad } from './$types';

/**
 * The planner as a page, for direct visits and visitors without JavaScript.
 * Every link to it on the site opens the same form as a popup instead
 * (lib/components/planner/planner-dialog.svelte); both post to the "plan" action here.
 */
export const load: PageServerLoad = async ({ fetch, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	const chrome = loadSiteChrome(fetch);
	const [site, planner] = await Promise.all([chrome, plannerData(fetch, url, chrome)]);
	return { siteOrigin: url.origin, ...site, planner };
};

export const actions: Actions = {
	plan: planTrip
};
