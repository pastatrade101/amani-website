import { apiGet } from '$lib/server/api';
import { enquire } from '$lib/server/enquiry';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { loadContactDetails } from '$lib/server/company';
import type { TourActivityItem } from '$lib/types/api';
import type { Actions, PageServerLoad } from './$types';

/**
 * Every way to reach the team (Settings → Contact and Social in the CMS) and
 * the enquiry form, which sends through the same pipeline as every other page.
 */
export const load: PageServerLoad = async ({ fetch, url }) => {
	const [chrome, contact, optionalActivities] = await Promise.all([
		loadSiteChrome(fetch),
		loadContactDetails(fetch),
		apiGet<TourActivityItem[]>('activities/optional', fetch).catch(() => [] as TourActivityItem[])
	]);
	return { siteOrigin: url.origin, chrome, contact, optionalActivities };
};

export const actions: Actions = { enquire };
