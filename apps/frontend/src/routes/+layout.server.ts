import { apiGet } from '$lib/server/api';
import { loadContactDetails } from '$lib/server/company';
import { servedCountries } from '$lib/server/served-countries';
import { loadSiteChrome } from '$lib/server/site-chrome';
import type { LayoutServerLoad } from './$types';

export type Branding = { logo_url?: string | null; favicon_url?: string | null };
export type Publisher = { email: string; phone: string; city: string; sameAs: string[] };

/**
 * CMS branding (Settings → branding), and the published contact details and destination countries the site-wide Organization structured data names. An empty
 * or unreachable API keeps the built-in mark and favicon and prints no details.
 */
// Loaded once per full page load: reading `url` here would refetch on every navigation.
export const load: LayoutServerLoad = async ({ fetch }) => {
	const [branding, contact, areaServed, chrome] = await Promise.all([
		apiGet<Branding>('branding', fetch).catch(() => ({}) as Branding),
		loadContactDetails(fetch).catch(() => null),
		servedCountries(fetch).catch((): string[] => []),
		// The header's and footer's menus (destinations, styles, a few tours and
		// stays, which sections are on). Loaded here, once per visit, so moving
		// between pages no longer downloads the same ~140 KB again each time.
		loadSiteChrome(fetch)
	]);
	const publisher: Publisher | null = contact
		? {
				email: contact.email,
				phone: contact.phone,
				city: contact.city,
				sameAs: [...contact.social.map((link) => link.href), contact.tripadvisorUrl].filter(Boolean)
			}
		: null;
	// The review rating, count and review-site links (Settings → Social), for any page that shows them.
	const reviewSummary = contact?.reviews ?? null;
	// The thin bar above the header: only details set in Settings, never stand-ins.
	const contactBar = contact
		? { city: contact.city, phone: contact.phone, phoneHref: contact.phoneHref, email: contact.email, whatsappUrl: contact.whatsappUrl, whatsappNumber: contact.whatsappNumber, hours: contact.hours }
		: null;
	return { branding, publisher, areaServed, reviewSummary, contactBar, chrome };
};
