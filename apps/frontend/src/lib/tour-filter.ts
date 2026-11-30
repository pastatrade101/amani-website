/**
 * The tours page filter. Every published tour is loaded once and filtered
 * here, on the server for the first paint and in the browser after that, so
 * results change as the visitor picks options and every option shows how many
 * safaris it leaves. Options come from the tours themselves: a place, a length
 * or a price band only appears when a published tour has it.
 */
import { normalizeSafariStyle } from './lodge-levels';
import { shortPlaceName, textContent, tourDuration } from './home-content';
import { countryFromSlug, countrySlug, DEFAULT_COUNTRY, EAST_AFRICA_COUNTRIES, isHomeCountry, toEastAfricaCountry } from './countries';
import type { SafariStyle } from './safari-pricing.js';
import type { Category, Tour } from './types/api.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Length presets: the hero finder's choices, and how old ?days= links read. */
export const DAY_RANGES = [
	{ key: '1-3', label: '1–3 days', min: 1, max: 3 },
	{ key: '4-6', label: '4–6 days', min: 4, max: 6 },
	{ key: '7-10', label: '7–10 days', min: 7, max: 10 },
	{ key: '11-plus', label: '11 days or more', min: 11, max: Infinity }
] as const;

/** Per-person USD bands, min inclusive, max exclusive: how old ?budget= links read. */
export const BUDGETS = [
	{ key: 'under-1000', label: 'Under $1,000', min: 0, max: 1000 },
	{ key: '1000-2000', label: '$1,000–2,000', min: 1000, max: 2000 },
	{ key: '2000-3000', label: '$2,000–3,000', min: 2000, max: 3000 },
	{ key: '3000-5000', label: '$3,000–5,000', min: 3000, max: 5000 },
	{ key: '5000-plus', label: '$5,000+', min: 5000, max: Infinity },
	{ key: 'on-request', label: 'Price on request', min: NaN, max: NaN }
] as const;

export const COMFORT: { key: SafariStyle; label: string }[] = [
	{ key: 'budget', label: 'Budget' },
	{ key: 'midrange', label: 'Midrange' },
	{ key: 'luxury', label: 'Luxury' }
];

/**
 * Private or shared, read from what the tour includes ("Private 4x4 safari
 * vehicle with pop-up roof"). A tour whose inclusions name no vehicle is
 * neither, so it drops out while a type is chosen.
 */
export type SafariType = 'private' | 'shared';
export const SAFARI_TYPES: { key: SafariType; label: string }[] = [
	{ key: 'private', label: 'Private safari' },
	{ key: 'shared', label: 'Shared safari' }
];

const VEHICLE_LINE = /\b(vehicle|4x4|4wd|land ?cruiser|jeep|safari|game ?drives?)\b/i;

export function safariTypes(inclusions: string[]): SafariType[] {
	const found = new Set<SafariType>();
	for (const line of inclusions) {
		if (!VEHICLE_LINE.test(line)) continue;
		if (/\bprivate\b/i.test(line)) found.add('private');
		else if (/\b(shared|join(?:ing)?[- ]in|group)\b/i.test(line)) found.add('shared');
	}
	return SAFARI_TYPES.map((item) => item.key).filter((key) => found.has(key));
}

/** A flight among the inclusions ("Domestic flight from Arusha to Zanzibar"). */
export const includesFlights = (inclusions: string[]) => inclusions.some((line) => /\bflights?\b/i.test(line));

export const SORTS = [
	{ key: 'recommended', label: 'Recommended' },
	{ key: 'price-low', label: 'Price: low to high' },
	{ key: 'price-high', label: 'Price: high to low' },
	{ key: 'days-short', label: 'Shortest first' },
	{ key: 'days-long', label: 'Longest first' }
] as const;

export type SortKey = (typeof SORTS)[number]['key'];
export type FacetId = 'countries' | 'places' | 'styles' | 'start' | 'comfort' | 'safariType';
/** The two ranges, set with sliders rather than options. */
export type RangeId = 'days' | 'price';

export type TourQuery = {
	search: string;
	/** Country slugs ("tanzania"); a tour in any one matches. */
	countries: string[];
	/** Destination ids; a tour must visit every one. */
	places: string[];
	/** Safari style (category) ids; any one. */
	styles: string[];
	/** Start point keys, e.g. "arusha". */
	start: string[];
	comfort: SafariStyle[];
	/** Private or shared; any one. */
	safariType: SafariType[];
	/** Only safaris with a flight in the price. */
	flights: boolean;
	/** Days on safari, both ends included; null leaves that end open. */
	daysMin: number | null;
	daysMax: number | null;
	/** The per-person USD "from" price, both ends included; null leaves that end open. */
	priceMin: number | null;
	priceMax: number | null;
	/** Youngest traveller's age; null when no children. */
	age: number | null;
	sort: SortKey;
};

export const EMPTY_QUERY: TourQuery = { search: '', countries: [], places: [], styles: [], start: [], comfort: [], safariType: [], flights: false, daysMin: null, daysMax: null, priceMin: null, priceMax: null, age: null, sort: 'recommended' };

const unique = (values: string[], ok: (value: string) => boolean) => [...new Set(values.map((value) => value.trim()).filter(ok))].slice(0, 20);
const comfortKeys = new Set<string>(COMFORT.map((item) => item.key));
const safariTypeKeys = new Set<string>(SAFARI_TYPES.map((item) => item.key));
const sortKeys = new Set<string>(SORTS.map((item) => item.key));
/** A whole number above zero, up to `cap`, or null. */
const positive = (value: string | null, cap: number) => (value && /^\d{1,7}$/.test(value) && Number(value) > 0 && Number(value) <= cap ? Number(value) : null);
/** Both ends of a range, the right way round. */
const ordered = (low: number | null, high: number | null): [number | null, number | null] => (low !== null && high !== null && low > high ? [high, low] : [low, high]);

/** The tours URL as a query. Old links (one destination_id, "all", ?days=4-6, ?budget=…) still work. */
export function parseTourQuery(params: URLSearchParams): TourQuery {
	const age = params.get('age') ?? '';
	const sort = params.get('sort') ?? '';
	const oldDays = DAY_RANGES.filter((range) => params.getAll('days').includes(range.key));
	const oldPrices = BUDGETS.filter((band) => band.key !== 'on-request' && params.getAll('budget').includes(band.key));
	const [daysMin, daysMax] = ordered(
		positive(params.get('days_min'), 365) ?? (oldDays.length ? Math.min(...oldDays.map((range) => range.min)) : null),
		positive(params.get('days_max'), 365) ?? (oldDays.length && oldDays.every((range) => Number.isFinite(range.max)) ? Math.max(...oldDays.map((range) => range.max)) : null)
	);
	const [priceMin, priceMax] = ordered(
		positive(params.get('price_min'), 1_000_000) ?? (oldPrices.length ? Math.min(...oldPrices.map((band) => band.min)) || null : null),
		positive(params.get('price_max'), 1_000_000) ?? (oldPrices.length && oldPrices.every((band) => Number.isFinite(band.max)) ? Math.max(...oldPrices.map((band) => band.max)) : null)
	);
	return {
		search: (params.get('search') ?? '').replace(/\s+/g, ' ').trim().slice(0, 150),
		countries: unique(params.getAll('country').flatMap((value) => value.toLowerCase().split(',')), (value) => value.length <= 60 && KEY.test(value)),
		places: unique(params.getAll('destination_id'), (value) => UUID.test(value)),
		styles: unique(params.getAll('category_id'), (value) => UUID.test(value)),
		start: unique(params.getAll('start'), (value) => value.length <= 80 && KEY.test(value)),
		comfort: unique(params.getAll('comfort'), (value) => comfortKeys.has(value)) as SafariStyle[],
		safariType: unique(params.getAll('safari_type'), (value) => safariTypeKeys.has(value)) as SafariType[],
		flights: ['1', 'true', 'yes'].includes((params.get('flights') ?? '').toLowerCase()),
		daysMin,
		daysMax,
		priceMin,
		priceMax,
		age: /^\d{1,2}$/.test(age) && Number(age) <= 17 ? Number(age) : null,
		sort: (sortKeys.has(sort) ? sort : 'recommended') as SortKey
	};
}

/** The query as URL parameters; defaults drop out. */
export function tourQueryParams(query: TourQuery): URLSearchParams {
	const params = new URLSearchParams();
	if (query.search) params.set('search', query.search);
	for (const slug of query.countries) params.append('country', slug);
	for (const id of query.places) params.append('destination_id', id);
	for (const id of query.styles) params.append('category_id', id);
	for (const key of query.start) params.append('start', key);
	for (const key of query.comfort) params.append('comfort', key);
	for (const key of query.safariType) params.append('safari_type', key);
	if (query.flights) params.set('flights', '1');
	if (query.daysMin !== null) params.set('days_min', String(query.daysMin));
	if (query.daysMax !== null) params.set('days_max', String(query.daysMax));
	if (query.priceMin !== null) params.set('price_min', String(query.priceMin));
	if (query.priceMax !== null) params.set('price_max', String(query.priceMax));
	if (query.age !== null) params.set('age', String(query.age));
	if (query.sort !== 'recommended') params.set('sort', query.sort);
	return params;
}

const hasDays = (query: TourQuery) => query.daysMin !== null || query.daysMax !== null;
const hasPrice = (query: TourQuery) => query.priceMin !== null || query.priceMax !== null;

export const isFiltered = (query: TourQuery) =>
	Boolean(query.search || query.countries.length || query.places.length || query.styles.length || query.start.length || query.comfort.length || query.safariType.length || query.flights || hasDays(query) || hasPrice(query) || query.age !== null);

/** The same query with one option of a facet switched on or off. */
export function toggleOption(query: TourQuery, facet: FacetId, value: string): TourQuery {
	const current = query[facet] as string[];
	const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
	return { ...query, [facet]: next };
}

/** Everything cleared except the sort order. */
export const clearedQuery = (query: TourQuery): TourQuery => ({ ...EMPTY_QUERY, sort: query.sort });

// ---------------------------------------------------------------------------
// What each tour offers, worked out once per tour.

export const normalizeText = (value: string) =>
	value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

const titleCase = (value: string) => value.replace(/(^|[\s(-])([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase());

/** "Arusha, Tanzania" → "Arusha"; "zanzibar" → "Zanzibar". */
export function placeLabel(value: unknown): string {
	const label = String(value ?? '').replace(/\s+/g, ' ').replace(/,\s*tanzania$/i, '').trim();
	return label && label === label.toLowerCase() ? titleCase(label) : label;
}

const keyOf = (label: string) => normalizeText(label).replace(/ /g, '-').slice(0, 80);

/** The per-person "from" amount the card shows: lowest style price, else the tour's own. */
export function tourPriceValue(tour: Pick<Tour, 'pricing_summary' | 'price_from' | 'currency'>): { amount: number; currency: string } | null {
	const summary = tour.pricing_summary;
	const styled = Number(summary?.from);
	if (summary?.from != null && Number.isFinite(styled) && styled > 0) return { amount: styled, currency: summary.currency || tour.currency || 'USD' };
	const own = Number(tour.price_from);
	return Number.isFinite(own) && own > 0 ? { amount: own, currency: tour.currency || 'USD' } : null;
}

export type TourFacts = {
	tour: Tour;
	/** Position in the API's order (newest first), the "recommended" tie-break. */
	index: number;
	places: { id: string; name: string }[];
	placeIds: Set<string>;
	/** The countries on the route, in the East African list's order. */
	countries: { slug: string; name: string }[];
	countrySlugs: Set<string>;
	style: string | null;
	days: number;
	/** The card's "from" price, in any currency; sorts the list. */
	price: number | null;
	/** The same price when it is in US dollars, the one the price slider reads. */
	usdPrice: number | null;
	start: { key: string; label: string } | null;
	comfort: SafariStyle[];
	/** Private or shared, from the inclusions; empty when they don't say. */
	safariType: SafariType[];
	/** A flight is in the price. */
	flights: boolean;
	minAge: number;
	words: string[];
};

const countryRank = (name: string) => {
	const i = (EAST_AFRICA_COUNTRIES as readonly string[]).indexOf(name);
	return i === -1 ? EAST_AFRICA_COUNTRIES.length : i;
};

/** A stored country as a name and slug; a blank country counts as Tanzania. */
const countryOf = (value: unknown) => {
	const name = isHomeCountry(value) ? DEFAULT_COUNTRY : (toEastAfricaCountry(value) ?? String(value).trim());
	return { slug: countrySlug(name), name };
};

export function tourFacts(tour: Tour, index: number): TourFacts {
	const places: { id: string; name: string }[] = [];
	const links = [...(tour.tour_destinations ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
	for (const link of links) {
		const id = link.destination_id || link.destinations?.id || '';
		const name = String(link.destinations?.name ?? '').trim();
		if (id && name && !places.some((place) => place.id === id)) places.push({ id, name });
	}
	const primaryName = String(tour.destinations?.name ?? '').trim();
	if (tour.destination_id && primaryName && !places.some((place) => place.id === tour.destination_id)) places.unshift({ id: tour.destination_id, name: primaryName });

	// Every place's country; a safari with no places listed is a Tanzania one.
	const countries = new Map<string, { slug: string; name: string }>();
	for (const stored of [...links.filter((link) => link.destinations).map((link) => link.destinations?.country), ...(tour.destinations ? [tour.destinations.country] : [])]) {
		const country = countryOf(stored);
		if (country.slug) countries.set(country.slug, country);
	}
	if (!countries.size) countries.set(countrySlug(DEFAULT_COUNTRY), { slug: countrySlug(DEFAULT_COUNTRY), name: DEFAULT_COUNTRY });
	const countryList = [...countries.values()].sort((a, b) => countryRank(a.name) - countryRank(b.name) || a.name.localeCompare(b.name));

	const days = Math.max(0, Math.floor(Number(tour.duration_days)) || 0);
	const price = tourPriceValue(tour);
	const startLabel = placeLabel(tour.start_point?.name || tour.start_location);
	const endLabel = placeLabel(tour.end_point?.name || tour.end_location);
	const summaryStyles = (tour.pricing_summary?.styles ?? []).filter((style): style is SafariStyle => comfortKeys.has(style));
	const ownStyle = normalizeSafariStyle(tour.budget_tier);
	const comfort = summaryStyles.length ? summaryStyles : ownStyle ? [ownStyle] : [];
	const minAge = Math.max(0, Math.floor(Number(tour.minimum_age)) || 0);
	const inclusions = (tour.tour_inclusions ?? []).map((item) => String(item?.title ?? '')).filter(Boolean);

	const text = [
		tour.title,
		textContent(tour.short_description),
		...(tour.highlights ?? []),
		tour.experience_type,
		...(tour.persona_tags ?? []),
		tour.tour_categories?.name,
		...places.flatMap((place) => [place.name, shortPlaceName(place.name)]),
		...countryList.map((country) => country.name),
		startLabel,
		endLabel,
		...comfort.map((key) => COMFORT.find((item) => item.key === key)?.label),
		tour.difficulty_level,
		tourDuration(tour.duration_days, tour.duration_nights)
	].filter(Boolean).join(' ');

	return {
		tour,
		index,
		places,
		placeIds: new Set(places.map((place) => place.id)),
		countries: countryList,
		countrySlugs: new Set(countryList.map((country) => country.slug)),
		style: tour.category_id || null,
		days,
		price: price?.amount ?? null,
		usdPrice: price && price.currency.toUpperCase() === 'USD' ? price.amount : null,
		start: startLabel ? { key: keyOf(startLabel), label: startLabel } : null,
		comfort,
		safariType: safariTypes(inclusions),
		flights: includesFlights(inclusions),
		minAge,
		words: [...new Set(normalizeText(text).split(' ').filter(Boolean))]
	};
}

// ---------------------------------------------------------------------------
// Matching.

const STOP_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'to', 'with', 'for', 'from', 'on', 'at', 'by', 'or', 'my', 'our', 'me', 'we', 'i', 'tour', 'tours', 'trip', 'trips', 'package', 'packages', 'holiday', 'holidays']);
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** A search word and the spellings it should also match: "lions" → "lion", "5" ↔ "five". */
function variants(token: string): string[] {
	const forms = [token];
	if (token.length > 3 && /(?:es|s)$/.test(token)) forms.push(token.replace(/(?:es|s)$/, ''), token.replace(/s$/, ''));
	const digit = NUMBER_WORDS.indexOf(token);
	if (digit >= 0) forms.push(String(digit));
	else if (/^\d+$/.test(token) && Number(token) < NUMBER_WORDS.length) forms.push(NUMBER_WORDS[Number(token)]);
	return [...new Set(forms.filter(Boolean))];
}

/** Each search word, with its other spellings; every word must match something on the tour. */
export const searchTerms = (search: string) =>
	normalizeText(search).split(' ').filter((token) => token && !STOP_WORDS.has(token)).map(variants);

const matchesTerms = (facts: TourFacts, terms: string[][]) =>
	terms.every((forms) => forms.some((form) => facts.words.some((word) => word.startsWith(form))));

type Matcher = (facts: TourFacts, skip?: FacetId | RangeId | 'flights') => boolean;

/** Inside the chosen length; a safari of unknown length is outside any narrowed one. */
const inDays = (facts: TourFacts, query: TourQuery) =>
	(query.daysMin === null || facts.days >= query.daysMin) && (query.daysMax === null || (facts.days > 0 && facts.days <= query.daysMax));

/** Inside the chosen price; a safari priced on request is outside any narrowed one. */
const inPrice = (facts: TourFacts, query: TourQuery) =>
	!hasPrice(query) || (facts.usdPrice !== null && (query.priceMin === null || facts.usdPrice >= query.priceMin) && (query.priceMax === null || facts.usdPrice <= query.priceMax));

/** A test for one query; `skip` leaves one facet out, for counting that facet's options. */
export function matcher(query: TourQuery): Matcher {
	const terms = searchTerms(query.search);
	return (facts, skip) =>
		matchesTerms(facts, terms) &&
		(skip === 'countries' || !query.countries.length || query.countries.some((slug) => facts.countrySlugs.has(slug))) &&
		(skip === 'places' || query.places.every((id) => facts.placeIds.has(id))) &&
		(skip === 'styles' || !query.styles.length || (facts.style !== null && query.styles.includes(facts.style))) &&
		(skip === 'days' || inDays(facts, query)) &&
		(skip === 'price' || inPrice(facts, query)) &&
		(skip === 'start' || !query.start.length || (facts.start !== null && query.start.includes(facts.start.key))) &&
		(skip === 'comfort' || !query.comfort.length || facts.comfort.some((style) => query.comfort.includes(style))) &&
		(skip === 'safariType' || !query.safariType.length || facts.safariType.some((type) => query.safariType.includes(type))) &&
		(skip === 'flights' || !query.flights || facts.flights) &&
		(query.age === null || facts.minAge <= query.age);
}

const byRecommended = (a: TourFacts, b: TourFacts) =>
	Number(Boolean(b.tour.is_featured)) - Number(Boolean(a.tour.is_featured)) ||
	Number(Boolean(b.tour.is_popular)) - Number(Boolean(a.tour.is_popular)) ||
	a.index - b.index;

/** Unknown prices and lengths always sort last. */
const lastWhenMissing = (a: number | null, b: number | null, direction: 1 | -1) =>
	a === null || b === null ? Number(a === null) - Number(b === null) : (a - b) * direction;

export function sortFacts(list: TourFacts[], sort: SortKey): TourFacts[] {
	const sorted = [...list];
	if (sort === 'price-low' || sort === 'price-high') sorted.sort((a, b) => lastWhenMissing(a.price, b.price, sort === 'price-low' ? 1 : -1) || byRecommended(a, b));
	else if (sort === 'days-short' || sort === 'days-long') sorted.sort((a, b) => lastWhenMissing(a.days || null, b.days || null, sort === 'days-short' ? 1 : -1) || byRecommended(a, b));
	else sorted.sort(byRecommended);
	return sorted;
}

export function filterTours(facts: TourFacts[], query: TourQuery): TourFacts[] {
	const test = matcher(query);
	return sortFacts(facts.filter((item) => test(item)), query.sort);
}

// ---------------------------------------------------------------------------
// The options shown in the filter panel.

export type FacetOption = { value: string; label: string; count: number; checked: boolean };
export type FacetGroup = { id: FacetId; title: string; hint?: string; options: FacetOption[] };

type Candidate = { value: string; label: string; has: (facts: TourFacts) => boolean };

/**
 * The filter groups for a query. Each option counts the safaris it would show
 * with everything else kept as chosen. Options no tour has are left out
 * (unless chosen through a link), and a group whose one option covers every
 * tour is hidden: it could never narrow the list.
 */
export function facetGroups(facts: TourFacts[], query: TourQuery, context: { categories: Category[]; destinations?: { id: string; name: string }[] }): FacetGroup[] {
	const test = matcher(query);
	const group = (id: FacetId, title: string, candidates: Candidate[], hint?: string): FacetGroup | null => {
		const chosen = query[id] as string[];
		const options = candidates
			.map((candidate) => ({ candidate, coverage: facts.filter(candidate.has).length }))
			.filter(({ candidate, coverage }) => coverage > 0 || chosen.includes(candidate.value))
			.map(({ candidate, coverage }) => ({
				coverage,
				option: {
					value: candidate.value,
					label: candidate.label,
					checked: chosen.includes(candidate.value),
					count: facts.filter((item) => test(item, id) && candidate.has(item) && (id !== 'places' || query.places.every((place) => item.placeIds.has(place)))).length
				}
			}));
		const useful = options.length > 1 || options.some(({ option, coverage }) => option.checked || coverage < facts.length);
		return options.length && useful ? { id, title, hint, options: options.map(({ option }) => option) } : null;
	};

	const countryCandidates = new Map<string, Candidate & { rank: number }>();
	for (const item of facts) {
		for (const country of item.countries) {
			if (!countryCandidates.has(country.slug)) countryCandidates.set(country.slug, { value: country.slug, label: country.name, has: (other) => other.countrySlugs.has(country.slug), rank: countryRank(country.name) });
		}
	}
	for (const slug of query.countries) {
		if (!countryCandidates.has(slug)) {
			const name = countryFromSlug(slug) ?? titleCase(slug.replace(/-/g, ' '));
			countryCandidates.set(slug, { value: slug, label: name, has: (other) => other.countrySlugs.has(slug), rank: countryRank(name) });
		}
	}
	const countries = [...countryCandidates.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));

	const placeCandidates = new Map<string, Candidate & { coverage: number; first: number }>();
	facts.forEach((item) =>
		item.places.forEach((place, order) => {
			const known = placeCandidates.get(place.id);
			if (known) known.coverage += 1;
			else placeCandidates.set(place.id, { value: place.id, label: shortPlaceName(place.name), has: (other) => other.placeIds.has(place.id), coverage: 1, first: order });
		})
	);
	for (const id of query.places) {
		if (!placeCandidates.has(id)) {
			const name = context.destinations?.find((place) => place.id === id)?.name;
			placeCandidates.set(id, { value: id, label: name ? shortPlaceName(name) : 'Chosen place', has: (other) => other.placeIds.has(id), coverage: 0, first: 99 });
		}
	}
	const places = [...placeCandidates.values()].sort((a, b) => b.coverage - a.coverage || a.label.localeCompare(b.label));

	const styles: Candidate[] = context.categories.map((category) => ({ value: category.id, label: category.name, has: (item) => item.style === category.id }));
	for (const id of query.styles) if (!styles.some((style) => style.value === id)) styles.push({ value: id, label: 'Chosen style', has: (item) => item.style === id });

	const starts = new Map<string, Candidate & { coverage: number }>();
	for (const item of facts) {
		if (!item.start) continue;
		const { key, label } = item.start;
		const known = starts.get(key);
		if (known) known.coverage += 1;
		else starts.set(key, { value: key, label, has: (other) => other.start?.key === key, coverage: 1 });
	}
	for (const key of query.start) if (!starts.has(key)) starts.set(key, { value: key, label: titleCase(key.replace(/-/g, ' ')), has: (other) => other.start?.key === key, coverage: 0 });

	return [
		group('countries', 'Countries', countries),
		group('places', 'Places to visit', places, 'Safaris that include all you pick'),
		group('start', 'Starts from', [...starts.values()].sort((a, b) => b.coverage - a.coverage || a.label.localeCompare(b.label))),
		group('safariType', 'Safari type', SAFARI_TYPES.map((item) => ({ value: item.key, label: item.label, has: (tour) => tour.safariType.includes(item.key) }))),
		group('comfort', 'Comfort level', COMFORT.map((item) => ({ value: item.key, label: item.label, has: (tour) => tour.comfort.includes(item.key) }))),
		group('styles', 'Experience', styles)
	].filter((item): item is FacetGroup => item !== null);
}

// ---------------------------------------------------------------------------
// Length and price: two-handled sliders over the catalogue's own span.

export type RangeBin = { from: number; to: number; count: number };
export type RangeFacet = {
	/** The slider's ends: the shortest and longest safari, the lowest and highest price. */
	min: number;
	max: number;
	step: number;
	/** The histogram above the slider; counts keep the other filters. */
	bins: RangeBin[];
	/** The chosen span, inside min and max. */
	low: number;
	high: number;
	/** Safaris without a value (priced on request), which narrowing hides. */
	missing: number;
};
export type RangeFacets = { days: RangeFacet | null; price: RangeFacet | null };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * The length and price sliders. Their ends come from every published safari,
 * so the scale holds still while other filters change; a slider whose ends
 * meet (one length, one price, or none) is left out.
 */
export function rangeFacets(facts: TourFacts[], query: TourQuery): RangeFacets {
	const test = matcher(query);
	const build = (id: RangeId, read: (item: TourFacts) => number | null, step: number, chosen: [number | null, number | null], maxBins: number): RangeFacet | null => {
		const values = facts.map(read).filter((value): value is number => value !== null);
		if (values.length < 2) return null;
		const min = Math.floor(Math.min(...values) / step) * step;
		const max = Math.ceil(Math.max(...values) / step) * step;
		if (max <= min) return null;
		const open = facts.filter((item) => test(item, id));
		// One bar a step when they fit, else even spans of whole steps.
		const steps = (max - min) / step;
		const width = Math.ceil((steps + (step === 1 ? 1 : 0)) / maxBins) * step;
		const bins: RangeBin[] = [];
		for (let from = min; from < max || (step === 1 && from === max); from += width) {
			const to = step === 1 ? Math.min(max, from + width - 1) : Math.min(max, from + width);
			const last = to >= max;
			bins.push({ from, to, count: open.filter((item) => { const value = read(item); return value !== null && value >= from && (step === 1 || last ? value <= to : value < to); }).length });
		}
		const low = clamp(chosen[0] ?? min, min, max);
		const high = clamp(chosen[1] ?? max, min, max);
		return { min, max, step, bins, low: Math.min(low, high), high: Math.max(low, high), missing: open.filter((item) => read(item) === null).length };
	};
	return {
		days: build('days', (item) => item.days || null, 1, [query.daysMin, query.daysMax], 20),
		price: build('price', (item) => item.usdPrice, 100, [query.priceMin, query.priceMax], 16)
	};
}

/** A slider's chosen span as a query; an end left at the slider's end stays open. */
export function withRange(query: TourQuery, id: RangeId, facet: RangeFacet, [low, high]: number[]): TourQuery {
	const min = low <= facet.min ? null : low;
	const max = high >= facet.max ? null : high;
	return id === 'days' ? { ...query, daysMin: min, daysMax: max } : { ...query, priceMin: min, priceMax: max };
}

export type ToggleFacet = { count: number; checked: boolean };

/**
 * "Flights included", with the safaris it would leave. Hidden while no safari
 * lists a flight, or every one does (it could never narrow the list), unless chosen.
 */
export function flightsFacet(facts: TourFacts[], query: TourQuery): ToggleFacet | null {
	const coverage = facts.filter((item) => item.flights).length;
	if (!query.flights && (coverage === 0 || coverage === facts.length)) return null;
	const test = matcher(query);
	return { checked: query.flights, count: facts.filter((item) => item.flights && test(item, 'flights')).length };
}

export const dayLabel = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;
export const usd = (amount: number) => `$${Math.round(amount).toLocaleString('en-US')}`;

/** A chosen length or price in words: "3–8 days", "From $1,000", "Up to 6 days". */
export function rangeLabel(id: RangeId, low: number | null, high: number | null): string {
	const one = id === 'days' ? dayLabel : usd;
	if (low !== null && high !== null) return low === high ? one(low) : id === 'days' ? `${low}–${high} days` : `${usd(low)}–${usd(high)}`;
	if (low !== null) return id === 'days' ? `${low}+ days` : `From ${usd(low)}`;
	return high !== null ? `Up to ${one(high)}` : '';
}

export type AgeChoice = { value: string; label: string; count: number };

/**
 * "Travelling with children": the youngest traveller's age, each with the
 * safaris that welcome it. Hidden while no tour sets a minimum age.
 */
export function ageChoices(facts: TourFacts[], query: TourQuery): AgeChoice[] {
	if (!facts.some((item) => item.minAge > 0) && query.age === null) return [];
	const test = matcher({ ...query, age: null });
	const open = facts.filter((item) => test(item));
	return [
		{ value: '', label: 'No children', count: open.length },
		...Array.from({ length: 18 }, (_, age) => ({
			value: String(age),
			label: age === 0 ? 'Under 1 year' : `${age} ${age === 1 ? 'year' : 'years'}`,
			count: open.filter((item) => item.minAge <= age).length
		}))
	];
}

export type FilterChip = { facet: FacetId | RangeId | 'search' | 'age' | 'flights'; value: string; label: string };

/** The chosen filters as removable chips, in panel order. */
export function activeChips(query: TourQuery, groups: FacetGroup[]): FilterChip[] {
	const chips: FilterChip[] = [];
	const options = (id: FacetId) => {
		for (const option of groups.find((item) => item.id === id)?.options ?? []) if (option.checked) chips.push({ facet: id, value: option.value, label: option.label });
	};
	if (query.search) chips.push({ facet: 'search', value: query.search, label: `“${query.search}”` });
	options('countries');
	options('places');
	options('start');
	if (hasDays(query)) chips.push({ facet: 'days', value: '', label: rangeLabel('days', query.daysMin, query.daysMax) });
	if (hasPrice(query)) chips.push({ facet: 'price', value: '', label: rangeLabel('price', query.priceMin, query.priceMax) });
	options('safariType');
	options('comfort');
	options('styles');
	if (query.flights) chips.push({ facet: 'flights', value: '', label: 'Flights included' });
	if (query.age !== null) chips.push({ facet: 'age', value: String(query.age), label: query.age === 0 ? 'Child under 1' : `Youngest ${query.age}` });
	return chips;
}

/** The query without one chip's filter. */
export function withoutChip(query: TourQuery, chip: FilterChip): TourQuery {
	if (chip.facet === 'search') return { ...query, search: '' };
	if (chip.facet === 'age') return { ...query, age: null };
	if (chip.facet === 'flights') return { ...query, flights: false };
	if (chip.facet === 'days') return { ...query, daysMin: null, daysMax: null };
	if (chip.facet === 'price') return { ...query, priceMin: null, priceMax: null };
	return toggleOption(query, chip.facet, chip.value);
}

// ---------------------------------------------------------------------------
// What the sections under the list draw from the safaris on show.

/** The places the shown safaris visit, the most visited first. */
export function routePlaces(results: TourFacts[]): { id: string; name: string; count: number }[] {
	const places = new Map<string, { id: string; name: string; count: number; first: number }>();
	results.forEach((item, order) =>
		item.places.forEach((place) => {
			const known = places.get(place.id);
			if (known) known.count += 1;
			else places.set(place.id, { ...place, count: 1, first: order });
		})
	);
	return [...places.values()].sort((a, b) => b.count - a.count || a.first - b.first).map(({ id, name, count }) => ({ id, name, count }));
}

/** Reviews of the shown safaris first, then featured ones, then the rest in order. */
export function reviewsFirst<T extends { tour_id?: string | null; is_featured?: boolean | null }>(reviews: T[], tourIds: Set<string>): T[] {
	const rank = (review: T) => (review.tour_id && tourIds.has(review.tour_id) ? 0 : review.is_featured ? 1 : 2);
	return reviews.map((review, index) => ({ review, index })).sort((a, b) => rank(a.review) - rank(b.review) || a.index - b.index).map(({ review }) => review);
}
