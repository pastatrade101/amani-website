import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryWords, daySpan, indexableLengths, lengthCounts, lengthFromSlug, lengthHref, lengthList, lengthSlug, placeList, placeSafarisLink, styleCounts, styleHref, styleList, summarize } from './safari-collections';
import { EMPTY_QUERY, filterTours, parseTourQuery, tourFacts } from './tour-filter';
import type { Tour } from './types/api';

const SERENGETI = '11111111-1111-4111-8111-111111111111';
const NGORONGORO = '22222222-2222-4222-8222-222222222222';
const MASAI_MARA = '33333333-3333-4333-8333-333333333333';
const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEACH = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const place = (id: string, name: string, sort_order: number, country = 'Tanzania') => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name, slug: name.toLowerCase().replace(/ /g, '-'), country } });
const tour = (overrides: Partial<Tour>): Tour => ({ id: overrides.slug ?? 'x', title: 'A safari', slug: 'x', duration_days: 5, currency: 'USD', ...overrides });

const tours: Tour[] = [
	tour({ slug: 'a', duration_days: 3, category_id: MIGRATION, pricing_summary: { styles: ['midrange'], from: 1500, currency: 'USD' }, tour_destinations: [place(SERENGETI, 'Serengeti National Park', 0), place(NGORONGORO, 'Ngorongoro Crater', 1)] }),
	tour({ slug: 'b', duration_days: 3, category_id: MIGRATION, price_from: 990, tour_destinations: [place(SERENGETI, 'Serengeti National Park', 0)] }),
	tour({ slug: 'c', duration_days: 7, category_id: MIGRATION, is_featured: true, price_from: null, tour_destinations: [place(MASAI_MARA, 'Masai Mara', 0, 'Kenya'), place(SERENGETI, 'Serengeti National Park', 1)] }),
	tour({ slug: 'd', duration_days: 3, category_id: BEACH, price_from: 2000, currency: 'EUR', tour_destinations: [place(NGORONGORO, 'Ngorongoro Crater', 0)] }),
	tour({ slug: 'e', duration_days: 0, category_id: null, tour_destinations: [] })
];
const facts = tours.map(tourFacts);
const slugs = (list: { tour: Tour }[]) => list.map((item) => item.tour.slug);

test('addresses: styles and places by slug, lengths as n-days with 1-day for one', () => {
	assert.equal(styleHref('great-migration-safaris'), '/safaris/great-migration-safaris');
	assert.equal(lengthSlug(1), '1-day');
	assert.equal(lengthHref(7), '/safaris/7-days');
	assert.equal(lengthFromSlug('1-day'), 1);
	assert.equal(lengthFromSlug('12-days'), 12);
	for (const slug of ['1-days', '7-day', '07-days', '0-days', '-3-days', '3-days-x', 'days', '1000-days', 'short-safaris']) assert.equal(lengthFromSlug(slug), null, slug);
	assert.equal(placeSafarisLink({ id: SERENGETI, slug: 'serengeti' }, 3), '/destinations/serengeti/safaris');
	// Too few for a page of its own: the filtered tours list, as before.
	assert.equal(placeSafarisLink({ id: SERENGETI, slug: 'serengeti' }, 2), `/tours?destination_id=${SERENGETI}#tour-results`);
	assert.equal(placeSafarisLink({ id: SERENGETI, slug: '' }, 9), `/tours?destination_id=${SERENGETI}#tour-results`);
});

test('every collection lists exactly what the tours filter shows for it', () => {
	const filter = (params: string) => slugs(filterTours(facts, parseTourQuery(new URLSearchParams(params))));
	assert.deepEqual(slugs(styleList(facts, MIGRATION)), filter(`category_id=${MIGRATION}`));
	assert.deepEqual(slugs(placeList(facts, SERENGETI)), filter(`destination_id=${SERENGETI}`));
	assert.deepEqual(slugs(lengthList(facts, 3)), filter('days_min=3&days_max=3'));
	// Featured first, then the API's order, as /tours sorts "recommended".
	assert.deepEqual(slugs(styleList(facts, MIGRATION)), ['c', 'a', 'b']);
	assert.deepEqual(slugs(filterTours(facts, EMPTY_QUERY)).length, tours.length);
});

test('counts: lengths shortest first without unknown lengths, styles by id, pages from three', () => {
	assert.deepEqual(lengthCounts(facts), [{ days: 3, count: 3 }, { days: 7, count: 1 }]);
	assert.deepEqual(indexableLengths(facts), [{ days: 3, count: 3 }]);
	assert.deepEqual([...styleCounts(facts)], [[MIGRATION, 3], [BEACH, 1]]);
});

test('a summary says only what the safaris themselves say', () => {
	const summary = summarize(styleList(facts, MIGRATION));
	assert.equal(summary.count, 3);
	assert.deepEqual(summary.days, { min: 3, max: 7 });
	// The lowest dollar price; a tour priced on request is not "from $0". Ties keep the list's order.
	assert.equal(summary.fromUsd, 990);
	assert.deepEqual(summary.places.map((p) => [p.name, p.count]), [['Serengeti National Park', 3], ['Masai Mara', 1], ['Ngorongoro Crater', 1]]);
	assert.deepEqual(summary.countries.map((c) => c.name), ['Tanzania', 'Kenya']);
	// A price in another currency is never shown as dollars.
	assert.equal(summarize(styleList(facts, BEACH)).fromUsd, null);
	assert.deepEqual(summarize([]), { count: 0, days: null, fromUsd: null, places: [], countries: [] });
});

test('words: country lists and day spans', () => {
	assert.equal(countryWords([]), '');
	assert.equal(countryWords([{ name: 'Tanzania' }]), 'Tanzania');
	assert.equal(countryWords([{ name: 'Tanzania' }, { name: 'Kenya' }]), 'Tanzania and Kenya');
	assert.equal(countryWords([{ name: 'Tanzania' }, { name: 'Kenya' }, { name: 'Uganda' }]), 'Tanzania, Kenya and Uganda');
	assert.equal(daySpan(null), '');
	assert.equal(daySpan({ min: 1, max: 1 }), '1 day');
	assert.equal(daySpan({ min: 3, max: 3 }), '3 days');
	assert.equal(daySpan({ min: 1, max: 4 }), '1–4 days');
});
