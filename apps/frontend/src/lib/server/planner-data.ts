import { apiGet } from '$lib/server/api';
import type { SiteChrome } from '$lib/server/site-chrome';
import { referenceDestinations } from '$lib/data/reference';
import { fallbackSeasons, type Season } from '$lib/seasons';
import { countryGroups } from '$lib/countries';
import { destinationFlag } from '$lib/forms/regions';
import { MONTH_NAMES, NOT_SURE, PARTIES, type PlanContext } from '$lib/planner/options';
import { plannerStay, plannerTour, tripTypes, type PlannerSeason } from '$lib/planner/planner';
import type { PlanPrefill, PlannerData } from '$lib/planner/prefill';
import type { Category, Destination, Paginated, Stay, Tour } from '$lib/types/api';

type Catalogue = Pick<SiteChrome, 'destinations' | 'destinationsAreReference' | 'categories'>;

/** The places and trip types on their own, for the popup, which has no page chrome to borrow them from. */
async function catalogue(fetch: typeof globalThis.fetch): Promise<Catalogue> {
	const [destinations, categories] = await Promise.allSettled([
		apiGet<Paginated<Destination>>('destinations?status=published&limit=100', fetch),
		apiGet<Paginated<Category>>('categories?status=published&limit=100', fetch)
	]);
	return {
		destinations: destinations.status === 'fulfilled' ? destinations.value.items : referenceDestinations,
		destinationsAreReference: destinations.status === 'rejected',
		categories: categories.status === 'fulfilled' ? categories.value.items : []
	};
}

/**
 * The planner's options and what the link prefills: shared by the /plan-my-trip
 * page and the popup (/plan-my-trip/options). Every part fails soft: without
 * the API the planner still collects the request with less to choose from.
 */
export async function plannerData(fetch: typeof globalThis.fetch, url: URL, base?: Promise<Catalogue>): Promise<PlannerData> {
	const [chrome, tours, stays, seasons] = await Promise.all([
		base ?? catalogue(fetch),
		apiGet<Paginated<Tour>>('tours?status=published&limit=100', fetch).then((result) => result.items.map(plannerTour)).catch(() => []),
		apiGet<Paginated<Stay>>('lodges?status=published&limit=100', fetch).then((result) => result.items.map(plannerStay)).catch(() => []),
		// Built-in seasons only when the API is unreachable, as on the home page.
		apiGet<Paginated<Season>>('seasons?status=published&limit=24', fetch).then((result) => result.items).catch(() => fallbackSeasons)
	]);
	const types = tripTypes(chrome.categories, tours).map(({ slug, name }) => ({ slug, name }));
	// The countries with published places, in the site's order, each with its flag.
	const places = chrome.destinationsAreReference ? [] : chrome.destinations;
	const countries = countryGroups(places).map((group) => ({ slug: group.slug, name: group.name, flag: destinationFlag(group.name) }));
	const query = url.searchParams;
	const slug = (key: string) => (query.get(key) ?? '').trim().toLowerCase();

	// Where the visitor came from: a tour, a stay or a destination, looked up by slug.
	const tour = tours.find((item) => item.slug === slug('tour'));
	const stay = stays.find((item) => item.slug === slug('stay'));
	const destination = chrome.destinationsAreReference ? undefined : chrome.destinations.find((item) => item.slug === slug('destination'));
	const context: PlanContext | null = tour
		? { kind: 'tour', slug: tour.slug, name: tour.title }
		: stay
			? { kind: 'stay', slug: stay.slug, name: stay.name }
			: destination
				? { kind: 'destination', slug: destination.slug, name: destination.name }
				: null;

	// A month as YYYY-MM or a month name; a month already past this year means next year's.
	const now = new Date();
	let year: number | null = null;
	let month: number | null = null;
	const rawMonth = slug('month');
	const iso = rawMonth.match(/^(\d{4})-(\d{2})$/);
	if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) {
		year = Number(iso[1]);
		month = Number(iso[2]) - 1;
	} else if (rawMonth.length >= 3) {
		const index = MONTH_NAMES.findIndex((name) => name.toLowerCase().startsWith(rawMonth.slice(0, 3)));
		if (index >= 0) [year, month] = [index < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear(), index];
	}
	if (year !== null && month !== null && (year > now.getFullYear() + 2 || year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth()))) [year, month] = [null, null];
	// An exact start date must be a real day, today or later.
	const rawDate = slug('date');
	const parsed = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(`${rawDate}T00:00:00Z`) : null;
	const date = parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === rawDate && rawDate >= now.toISOString().slice(0, 10) && Number(rawDate.slice(0, 4)) <= now.getFullYear() + 2 ? rawDate : '';

	// Countries by slug (?country=kenya&country=uganda, from the home hero), plus the place's own country.
	const asked = query.getAll('country').flatMap((value) => value.split(',')).map((value) => value.trim().toLowerCase());
	const place = destination ? (countryGroups([destination])[0]?.slug ?? '') : '';
	const picked = countries.filter((country) => country.slug === place || asked.includes(country.slug)).map((country) => country.slug);

	const prefill: PlanPrefill = {
		context,
		countries: picked,
		countriesUnsure: !picked.length && asked.includes(NOT_SURE),
		type: types.find((type) => type.slug === slug('category'))?.slug ?? '',
		party: PARTIES.find((party) => party.id === slug('persona'))?.id ?? '',
		year,
		month,
		date,
		monthUnsure: !date && year === null && rawMonth === NOT_SURE,
		from: /^[a-z0-9_]{1,40}$/.test(slug('from')) ? slug('from') : ''
	};
	return {
		countries,
		types,
		seasons: seasons.map(({ name, start_month, end_month, best_for, description }): PlannerSeason => ({ name, start_month, end_month, best_for, description })),
		prefill
	};
}
