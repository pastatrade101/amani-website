import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allFacts, lengthLinks, lengthList, otherStyleLinks, placeLinks, placeList, styleLinks, styleList, summarize, toursFilterHref } from './safari-collections';
import { filterTours, parseTourQuery } from './tour-filter';
import type { Tour } from './types/api';

const SERENGETI = '11111111-1111-4111-8111-111111111111';
const NGORONGORO = '22222222-2222-4222-8222-222222222222';
const ZANZIBAR = '33333333-3333-4333-8333-333333333333';
const DRAFT_PLACE = '44444444-4444-4444-8444-444444444444';
const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEACH = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRIVATE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const stop = (id: string, name: string, sort_order: number) => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name, slug: name.toLowerCase().replace(/ /g, '-'), country: 'Tanzania' } });
const tour = (slug: string, days: number, category_id: string, places: ReturnType<typeof stop>[]): Tour => ({ id: slug, slug, title: slug, duration_days: days, currency: 'USD', category_id, tour_destinations: places });

const tours: Tour[] = [
	tour('a', 3, MIGRATION, [stop(SERENGETI, 'Serengeti National Park', 0), stop(NGORONGORO, 'Ngorongoro Crater', 1)]),
	tour('b', 3, MIGRATION, [stop(SERENGETI, 'Serengeti National Park', 0), stop(DRAFT_PLACE, 'Hidden Camp', 1)]),
	tour('c', 3, BEACH, [stop(SERENGETI, 'Serengeti National Park', 0), stop(ZANZIBAR, 'Zanzibar', 1)]),
	tour('d', 7, PRIVATE, [stop(NGORONGORO, 'Ngorongoro Crater', 0)]),
	tour('e', 7, PRIVATE, [stop(NGORONGORO, 'Ngorongoro Crater', 0)])
];
const facts = allFacts(tours);
// Published records only: the draft place and the unpublished "private" style are missing.
const destinations = [
	{ id: SERENGETI, slug: 'serengeti-national-park' },
	{ id: NGORONGORO, slug: 'ngorongoro-crater' },
	{ id: ZANZIBAR, slug: 'zanzibar' }
];
const styles = [
	{ id: BEACH, name: 'Safari & Zanzibar Beach Holidays', slug: 'safari-zanzibar-beach-holidays' },
	{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'great-migration-safaris' },
	{ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Honeymoon Safaris', slug: 'honeymoon-safaris' }
];

test('place links: counted on this list, leading to a place page only when the catalogue has enough', () => {
	const migration = summarize(styleList(facts, MIGRATION));
	assert.deepEqual(placeLinks(migration.places, destinations, facts), [
		// Three safaris visit the Serengeti across the catalogue: its own page.
		{ href: '/destinations/serengeti-national-park/safaris', label: 'Serengeti National Park', count: 2 },
		// Ngorongoro has three as well (a, d, e), even though only one is in this list.
		{ href: '/destinations/ngorongoro-crater/safaris', label: 'Ngorongoro Crater', count: 1 }
		// The draft place has no published destination: left out.
	]);
	const beach = summarize(styleList(facts, BEACH));
	assert.deepEqual(placeLinks(beach.places, destinations, facts, SERENGETI), [
		// One safari visits Zanzibar: the filtered tours list, not a page.
		{ href: `/tours?destination_id=${ZANZIBAR}#tour-results`, label: 'Zanzibar', count: 1 }
	]);
});

test('style links: published styles only, the most safaris first', () => {
	assert.deepEqual(styleLinks(facts, styles), [
		{ href: '/safaris/great-migration-safaris', label: 'Great Migration Safaris', count: 2 },
		{ href: '/safaris/safari-zanzibar-beach-holidays', label: 'Safari & Zanzibar Beach Holidays', count: 1 }
	]);
	// Every other published style has a page, with or without safaris, in the styles' order.
	assert.deepEqual(otherStyleLinks(styles, 'great-migration-safaris').map((link) => link.href), ['/safaris/safari-zanzibar-beach-holidays', '/safaris/honeymoon-safaris']);
	assert.equal(otherStyleLinks(styles).length, 3);
});

test('length links: only lengths with a page, shortest first', () => {
	assert.deepEqual(lengthLinks(facts), [{ href: '/safaris/3-days', label: '3-Day Safaris', count: 3 }]);
	assert.deepEqual(lengthLinks(facts, 3), []);
});

test('the filter link opens the tours list on exactly the same safaris', () => {
	const slugs = (list: { tour: Tour }[]) => list.map((item) => item.tour.slug);
	const shown = (href: string) => slugs(filterTours(facts, parseTourQuery(new URL(href, 'https://x.test').searchParams)));
	assert.equal(toursFilterHref({ styles: [MIGRATION] }), `/tours?category_id=${MIGRATION}#tour-results`);
	assert.equal(toursFilterHref({ daysMin: 7, daysMax: 7 }), '/tours?days_min=7&days_max=7#tour-results');
	assert.equal(toursFilterHref({}), '/tours#tour-results');
	assert.deepEqual(shown(toursFilterHref({ styles: [MIGRATION] })), slugs(styleList(facts, MIGRATION)));
	assert.deepEqual(shown(toursFilterHref({ places: [NGORONGORO] })), slugs(placeList(facts, NGORONGORO)));
	assert.deepEqual(shown(toursFilterHref({ daysMin: 3, daysMax: 3 })), slugs(lengthList(facts, 3)));
});
