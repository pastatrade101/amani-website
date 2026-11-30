import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeChips, ageChoices, EMPTY_QUERY, facetGroups, filterTours, flightsFacet, includesFlights, parseTourQuery, placeLabel, rangeFacets, reviewsFirst, routePlaces, safariTypes, tourFacts, tourPriceValue, tourQueryParams, toggleOption, withoutChip, withRange, type TourQuery } from './tour-filter';
import { tourFromPrice } from './home-content';
import type { Tour } from './types/api';

const SERENGETI = '11111111-1111-4111-8111-111111111111';
const NGORONGORO = '22222222-2222-4222-8222-222222222222';
const ZANZIBAR = '33333333-3333-4333-8333-333333333333';
const TARANGIRE = '44444444-4444-4444-8444-444444444444';
const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEACH = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const place = (id: string, name: string, sort_order: number) => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name, slug: name.toLowerCase() } });
const tour = (overrides: Partial<Tour>): Tour => ({ id: overrides.slug ?? 'x', title: 'A safari', slug: 'x', duration_days: 5, currency: 'USD', ...overrides });

const tours: Tour[] = [
	tour({ slug: 'migration', title: '5-Day Fly-In Tanzania Migration Safari', duration_days: 5, duration_nights: 4, price_from: 1850, pricing_summary: { styles: [], from: null, currency: null }, budget_tier: 'midrange', category_id: MIGRATION, experience_type: 'Migration, Big Five Safari', minimum_age: 3, start_location: 'Arusha, Tanzania', tour_destinations: [place(SERENGETI, 'Serengeti National Park', 0), place(NGORONGORO, 'Ngorongoro Crater', 1)] }),
	tour({ slug: 'beach', title: '8-Day Tanzania Safari & Zanzibar Beach Escape', duration_days: 8, duration_nights: 7, price_from: 2920, pricing_summary: { styles: ['midrange'], from: 2920, currency: 'USD' }, category_id: BEACH, highlights: ['Elephants and baobabs in Tarangire National Park'], start_point: { id: 'k', name: 'Kilimanjaro International Airport', slug: 'kia', role: 'both', gateway_type: 'airport', status: 'published' }, tour_destinations: [place(TARANGIRE, 'Tarangire National Park', 0), place(SERENGETI, 'Serengeti National Park', 1), place(NGORONGORO, 'Ngorongoro Crater', 2), place(ZANZIBAR, 'Zanzibar', 3)] }),
	tour({ slug: 'short', title: '2 Days Safari From Zanzibar', duration_days: 2, duration_nights: 1, price_from: 920, pricing_summary: { styles: ['midrange'], from: 920, currency: 'USD' }, category_id: BEACH, minimum_age: 12, start_location: 'zanzibar', tour_destinations: [place(NGORONGORO, 'Ngorongoro Crater', 0), place(TARANGIRE, 'Tarangire National Park', 1)] }),
	tour({ slug: 'luxury', title: '12-Day Luxury Northern Circuit', duration_days: 12, price_from: null, pricing_summary: { styles: ['luxury'], from: null, currency: null }, is_featured: true, start_location: 'Arusha', tour_destinations: [place(SERENGETI, 'Serengeti National Park', 0)] })
];
const facts = tours.map(tourFacts);
const slugs = (query: Partial<TourQuery>) => filterTours(facts, { ...EMPTY_QUERY, ...query }).map((item) => item.tour.slug);

test('the URL round-trips, keeps old single-value links and drops anything malformed', () => {
	const query = parseTourQuery(new URLSearchParams(`country=Kenya&country=tanzania,uganda&country=../x&destination_id=${SERENGETI}&destination_id=${ZANZIBAR}&destination_id=all&category_id=nope&days_min=3&days_max=9&price_min=900&price_max=abc&start=arusha&start=../x&comfort=luxury&age=5&sort=price-low&search=%20big%20%20five%20`));
	assert.deepEqual(query, { search: 'big five', countries: ['kenya', 'tanzania', 'uganda'], places: [SERENGETI, ZANZIBAR], styles: [], start: ['arusha'], comfort: ['luxury'], safariType: [], flights: false, daysMin: 3, daysMax: 9, priceMin: 900, priceMax: null, age: 5, sort: 'price-low' });
	assert.deepEqual(parseTourQuery(tourQueryParams(query)), query);
	// Old length and price links read as ranges; "on request" and an open top leave that end open.
	const old = parseTourQuery(new URLSearchParams('days=4-6&days=7-10&days=99&budget=1000-2000&budget=on-request'));
	assert.deepEqual([old.daysMin, old.daysMax, old.priceMin, old.priceMax], [4, 10, 1000, 2000]);
	const open = parseTourQuery(new URLSearchParams('days=11-plus&budget=under-1000&budget=5000-plus'));
	assert.deepEqual([open.daysMin, open.daysMax, open.priceMin, open.priceMax], [11, null, null, null]);
	// Ends the wrong way round swap; zero and nonsense drop out.
	const swapped = parseTourQuery(new URLSearchParams('days_min=9&days_max=3&price_min=0&price_max=2000'));
	assert.deepEqual([swapped.daysMin, swapped.daysMax, swapped.priceMin, swapped.priceMax], [3, 9, null, 2000]);
	assert.equal(tourQueryParams(EMPTY_QUERY).toString(), '');
	assert.equal(parseTourQuery(new URLSearchParams('age=18&sort=cheapest')).age, null);
	assert.equal(parseTourQuery(new URLSearchParams('sort=cheapest')).sort, 'recommended');
});

test('places must all be on the route; other facets match any chosen option', () => {
	assert.deepEqual(slugs({ places: [SERENGETI] }), ['luxury', 'migration', 'beach']);
	assert.deepEqual(slugs({ places: [SERENGETI, ZANZIBAR] }), ['beach']);
	assert.deepEqual(slugs({ styles: [MIGRATION, BEACH] }), ['migration', 'beach', 'short']);
	assert.deepEqual(slugs({ daysMin: 5, daysMax: 8 }), ['migration', 'beach']);
	assert.deepEqual(slugs({ daysMin: 8 }), ['luxury', 'beach']);
	assert.deepEqual(slugs({ daysMax: 5 }), ['migration', 'short']);
	// A narrowed price leaves out the safari priced on request.
	assert.deepEqual(slugs({ priceMax: 1850 }), ['migration', 'short']);
	assert.deepEqual(slugs({ priceMin: 1000, priceMax: 3000 }), ['migration', 'beach']);
	assert.deepEqual(slugs({ start: ['arusha'] }), ['luxury', 'migration']);
	assert.deepEqual(slugs({ comfort: ['midrange'] }), ['migration', 'beach', 'short']);
	assert.deepEqual(slugs({ age: 4 }), ['luxury', 'migration', 'beach']);
	assert.deepEqual(slugs({ age: 12 }), ['luxury', 'migration', 'beach', 'short']);
});

test('search reads every word against the title, route, highlights, style and start', () => {
	assert.deepEqual(slugs({ search: 'zanzibar beach' }), ['beach']);
	assert.deepEqual(slugs({ search: 'Zanzibar' }), ['beach', 'short']);
	assert.deepEqual(slugs({ search: 'elephants' }), ['beach']);
	assert.deepEqual(slugs({ search: 'big 5' }), ['migration']);
	assert.deepEqual(slugs({ search: 'migrat' }), ['migration']);
	assert.deepEqual(slugs({ search: 'ngorongoro crater tours' }), ['migration', 'beach', 'short']);
	assert.deepEqual(slugs({ search: 'kilimanjaro' }), ['beach']);
	assert.deepEqual(slugs({ search: 'Sérengeti & luxury' }), ['luxury']);
	assert.deepEqual(slugs({ search: 'gorilla' }), []);
});

test('sorting puts unknown prices and lengths last', () => {
	assert.deepEqual(slugs({}), ['luxury', 'migration', 'beach', 'short']);
	assert.deepEqual(slugs({ sort: 'price-low' }), ['short', 'migration', 'beach', 'luxury']);
	assert.deepEqual(slugs({ sort: 'price-high' }), ['beach', 'migration', 'short', 'luxury']);
	assert.deepEqual(slugs({ sort: 'days-short' }), ['short', 'migration', 'beach', 'luxury']);
	assert.deepEqual(slugs({ sort: 'days-long' }), ['luxury', 'beach', 'migration', 'short']);
});

test('the filter price is the price the card shows', () => {
	for (const item of tours) {
		const value = tourPriceValue(item);
		assert.equal(Boolean(value), Boolean(tourFromPrice(item)), item.slug);
	}
	assert.equal(facts[0].price, 1850);
	assert.equal(facts[3].usdPrice, null);
	const euro = tourFacts(tour({ price_from: 1500, currency: 'EUR' }), 0);
	assert.deepEqual([euro.price, euro.usdPrice], [1500, null]);
});

test('start points read as places', () => {
	assert.equal(placeLabel('Arusha, Tanzania'), 'Arusha');
	assert.equal(placeLabel('zanzibar'), 'Zanzibar');
	assert.equal(placeLabel('Kilimanjaro International Airport'), 'Kilimanjaro International Airport');
	assert.deepEqual(facts.map((item) => item.start?.key), ['arusha', 'kilimanjaro-international-airport', 'zanzibar', 'arusha']);
});

test('options count what each would show, and options no tour has are left out', () => {
	const categories = [{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'm' }, { id: BEACH, name: 'Safari & Zanzibar Beach Holidays', slug: 'b' }, { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Southern Circuit Safaris', slug: 's' }];
	const query: TourQuery = { ...EMPTY_QUERY, places: [SERENGETI], styles: [BEACH] };
	const groups = facetGroups(facts, query, { categories });
	const options = (id: string) => Object.fromEntries(groups.find((item) => item.id === id)!.options.map((option) => [option.label, `${option.count}${option.checked ? '*' : ''}`]));
	// Serengeti is on every route but one, so it leads; picking Zanzibar too still leaves the beach safari.
	assert.deepEqual(options('places'), { Serengeti: '1*', 'Ngorongoro Crater': '1', Tarangire: '1', Zanzibar: '1' });
	// A style with no published tours is not offered; counts ignore the style already picked.
	assert.deepEqual(options('styles'), { 'Great Migration Safaris': '1', 'Safari & Zanzibar Beach Holidays': '1*' });
	assert.deepEqual(activeChips(query, groups).map((chip) => chip.label), ['Serengeti', 'Safari & Zanzibar Beach Holidays']);
	assert.deepEqual(toggleOption(query, 'places', SERENGETI).places, []);
});

test('a group that could never narrow the list is hidden, unless it was chosen', () => {
	const allMidrange = tours.slice(0, 3).map(tourFacts);
	assert.equal(facetGroups(allMidrange, EMPTY_QUERY, { categories: [] }).some((item) => item.id === 'comfort'), false);
	assert.equal(facetGroups(allMidrange, { ...EMPTY_QUERY, comfort: ['midrange'] }, { categories: [] }).some((item) => item.id === 'comfort'), true);
});

test('ages count the safaris that welcome the youngest traveller', () => {
	const choices = ageChoices(facts, EMPTY_QUERY);
	assert.equal(choices[0].count, 4);
	assert.equal(choices.find((choice) => choice.value === '2')!.count, 2);
	assert.equal(choices.find((choice) => choice.value === '12')!.count, 4);
	assert.deepEqual(ageChoices([tourFacts(tour({}), 0)], EMPTY_QUERY), []);
});

test('the places under the list follow the safaris on show', () => {
	assert.deepEqual(routePlaces(filterTours(facts, { ...EMPTY_QUERY, search: 'zanzibar' })).map((place) => `${place.name} ${place.count}`), ['Tarangire National Park 2', 'Ngorongoro Crater 2', 'Serengeti National Park 1', 'Zanzibar 1']);
	assert.deepEqual(routePlaces([]), []);
});

test('reviews of the safaris on show come first', () => {
	const reviews = [{ id: 'a' }, { id: 'b', is_featured: true }, { id: 'c', tour_id: 'beach' }, { id: 'd', tour_id: 'other' }];
	assert.deepEqual(reviewsFirst(reviews, new Set(['beach'])).map((review) => review.id), ['c', 'b', 'a', 'd']);
});

test('countries come from the route; a safari with any chosen country matches', () => {
	const kenya = (id: string, name: string, order: number) => ({ ...place(id, name, order), destinations: { id, name, slug: name.toLowerCase(), country: 'Kenya' } });
	const MARA = '55555555-5555-4555-8555-555555555555';
	const mixed = [
		...tours,
		tour({ slug: 'mara', duration_days: 4, tour_destinations: [kenya(MARA, 'Maasai Mara', 0)] }),
		tour({ slug: 'cross', duration_days: 9, tour_destinations: [kenya(MARA, 'Maasai Mara', 0), place(SERENGETI, 'Serengeti National Park', 1)] })
	].map(tourFacts);
	const pick = (countries: string[]) => filterTours(mixed, { ...EMPTY_QUERY, countries }).map((item) => item.tour.slug);
	assert.deepEqual(mixed.at(-1)!.countries.map((country) => country.name), ['Tanzania', 'Kenya']);
	assert.deepEqual(pick(['kenya']), ['mara', 'cross']);
	assert.deepEqual(pick(['kenya', 'tanzania']).length, 6);
	// A tour with no places is a Tanzania safari, and a country name finds its safaris in the search.
	assert.deepEqual(tourFacts(tour({}), 0).countries.map((country) => country.slug), ['tanzania']);
	assert.deepEqual(filterTours(mixed, { ...EMPTY_QUERY, search: 'kenya' }).map((item) => item.tour.slug), ['mara', 'cross']);
	const groups = facetGroups(mixed, { ...EMPTY_QUERY, countries: ['kenya'] }, { categories: [] });
	const countries = groups.find((item) => item.id === 'countries')!.options;
	assert.deepEqual(countries.map((option) => `${option.label} ${option.count}${option.checked ? '*' : ''}`), ['Tanzania 5', 'Kenya 2*']);
	assert.deepEqual(activeChips({ ...EMPTY_QUERY, countries: ['kenya'] }, groups).map((chip) => chip.label), ['Kenya']);
});

test('the length and price sliders span the catalogue and count with the other filters', () => {
	const { days, price } = rangeFacets(facts, EMPTY_QUERY);
	assert.deepEqual([days!.min, days!.max, days!.low, days!.high, days!.bins.length], [2, 12, 2, 12, 11]);
	assert.deepEqual(days!.bins.filter((bin) => bin.count).map((bin) => `${bin.from}:${bin.count}`), ['2:1', '5:1', '8:1', '12:1']);
	// Prices run from the lowest to the highest in whole hundreds; one safari has no price.
	assert.deepEqual([price!.min, price!.max, price!.missing], [900, 3000, 1]);
	assert.equal(price!.bins.reduce((sum, bin) => sum + bin.count, 0), 3);
	// Another filter changes the counts, not the scale.
	const narrowed = rangeFacets(facts, { ...EMPTY_QUERY, search: 'zanzibar', daysMin: 3 });
	assert.deepEqual([narrowed.price!.min, narrowed.price!.max, narrowed.price!.bins.reduce((sum, bin) => sum + bin.count, 0)], [900, 3000, 1]);
	assert.deepEqual([narrowed.days!.low, narrowed.days!.high], [3, 12]);
	// A slider at its ends leaves the query open; a chip names the span and removes it.
	assert.deepEqual(withRange(EMPTY_QUERY, 'days', days!, [2, 12]), EMPTY_QUERY);
	const query = withRange(withRange(EMPTY_QUERY, 'days', days!, [4, 12]), 'price', price!, [900, 2000]);
	assert.deepEqual([query.daysMin, query.daysMax, query.priceMin, query.priceMax], [4, null, null, 2000]);
	const chips = activeChips(query, []);
	assert.deepEqual(chips.map((chip) => chip.label), ['4+ days', 'Up to $2,000']);
	assert.deepEqual(withoutChip(withoutChip(query, chips[0]), chips[1]), EMPTY_QUERY);
	assert.deepEqual(activeChips({ ...EMPTY_QUERY, daysMin: 3, daysMax: 3, priceMin: 1000, priceMax: 2500 }, []).map((chip) => chip.label), ['3 days', '$1,000–$2,500']);
	// One length, or one priced safari, is no slider.
	assert.equal(rangeFacets(facts.slice(0, 1), EMPTY_QUERY).days, null);
	assert.equal(rangeFacets([facts[0], facts[3]], EMPTY_QUERY).price, null);
});

test('private or shared, and flights, come from what each safari includes', () => {
	// The CMS's own inclusion lines.
	assert.deepEqual(safariTypes(['Park entry and conservation fees', 'Private 4x4 safari vehicle with pop-up roof']), ['private']);
	assert.deepEqual(safariTypes(['Shared 4x4 Land Cruiser with other travellers']), ['shared']);
	assert.deepEqual(safariTypes(['Small-group safari vehicle']), ['shared']);
	// "Private" on something that isn't the vehicle, or a group in a private vehicle, says nothing about sharing.
	assert.deepEqual(safariTypes(['Private beach dinner', 'Private vehicle for your group']), ['private']);
	assert.deepEqual(safariTypes(['Game drives with a professional guide']), []);
	assert.equal(includesFlights(['Domestic Flight']), true);
	assert.equal(includesFlights(['Domestic flight from Zanzibar to Arusha and Back']), true);
	assert.equal(includesFlights(['Airport transfers on arrival and departure', 'Airport and hotel transfers in Zanzibar']), false);

	const inclusions = (...titles: string[]) => titles.map((title, sort_order) => ({ title, sort_order }));
	const list = [
		tour({ slug: 'private-fly', tour_inclusions: inclusions('Private 4x4 safari vehicle with pop-up roof', 'Domestic Flight') }),
		tour({ slug: 'private-road', tour_inclusions: inclusions('Private 4x4 safari vehicle with pop-up roof', 'Pick-up and drop-off in Arusha') }),
		tour({ slug: 'unsaid', tour_inclusions: inclusions('Meals as listed in the itinerary') }),
		tour({ slug: 'old-api' })
	].map(tourFacts);
	const pick = (query: Partial<TourQuery>) => filterTours(list, { ...EMPTY_QUERY, ...query }).map((item) => item.tour.slug);
	assert.deepEqual(pick({ safariType: ['private'] }), ['private-fly', 'private-road']);
	assert.deepEqual(pick({ flights: true }), ['private-fly']);
	assert.deepEqual(pick({ flights: true, safariType: ['private'] }), ['private-fly']);

	// Only the types a safari has are offered; the flights box counts with the other filters kept.
	const groups = facetGroups(list, EMPTY_QUERY, { categories: [] });
	assert.deepEqual(groups.find((item) => item.id === 'safariType')!.options.map((option) => `${option.label} ${option.count}`), ['Private safari 2']);
	assert.deepEqual(flightsFacet(list, EMPTY_QUERY), { checked: false, count: 1 });
	assert.deepEqual(flightsFacet(list, { ...EMPTY_QUERY, search: 'nothing like this' }), { checked: false, count: 0 });
	// No flights anywhere, or flights on every safari, is no box.
	assert.equal(flightsFacet(list.slice(1), EMPTY_QUERY), null);
	assert.equal(flightsFacet(list.slice(0, 1), EMPTY_QUERY), null);

	// Both round-trip through the address and come off with their chips.
	const query: TourQuery = { ...EMPTY_QUERY, safariType: ['private'], flights: true };
	assert.equal(tourQueryParams(query).toString(), 'safari_type=private&flights=1');
	assert.deepEqual(parseTourQuery(new URLSearchParams('safari_type=private&safari_type=nope&flights=1')), query);
	const chips = activeChips(query, facetGroups(list, query, { categories: [] }));
	assert.deepEqual(chips.map((chip) => chip.label), ['Private safari', 'Flights included']);
	assert.deepEqual(chips.reduce((next, chip) => withoutChip(next, chip), query), EMPTY_QUERY);
});
