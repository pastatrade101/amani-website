import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentFacts, EXPLORE_PLACES, exploreGroups, relatedTours, tourLength, tourLinks, tourStyle } from './related-tours';
import type { CatalogueCounts } from './safari-collections';
import { tourFacts } from './tour-filter';
import type { Tour } from './types/api';

const SERENGETI = 'serengeti-id';
const NGORONGORO = 'ngorongoro-id';
const TARANGIRE = 'tarangire-id';
const ZANZIBAR = 'zanzibar-id';
const MIGRATION = 'migration-id';
const BEACH = 'beach-id';

const place = (id: string, sort_order = 0) => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name: id, slug: id, country: 'Tanzania' } });
const tour = (slug: string, overrides: Partial<Tour> = {}): Tour => ({ id: slug, title: slug, slug, duration_days: 5, currency: 'USD', ...overrides });
const facts = (tours: Tour[]) => tours.map(tourFacts);
const slugs = (list: { tour: Tour }[]) => list.map((item) => item.tour.slug);

test('related: shared stops count most, then the style, then a close length', () => {
	const all = facts([
		tour('current', { duration_days: 5, category_id: MIGRATION, tour_destinations: [place(SERENGETI), place(NGORONGORO, 1)] }),
		tour('style-only', { duration_days: 5, category_id: MIGRATION, tour_destinations: [place(ZANZIBAR)] }),
		tour('one-stop', { duration_days: 5, tour_destinations: [place(SERENGETI)] }),
		tour('two-stops', { duration_days: 11, tour_destinations: [place(SERENGETI), place(NGORONGORO, 1)] }),
		tour('stop-and-style', { duration_days: 8, category_id: MIGRATION, tour_destinations: [place(NGORONGORO)] })
	]);
	// two-stops 6 - 1.5 = 4.5; stop-and-style 3 + 2 - 0.75 = 4.25; one-stop 3; style-only 2.
	assert.deepEqual(slugs(relatedTours(all[0], all, 4)), ['two-stops', 'stop-and-style', 'one-stop', 'style-only']);
	assert.deepEqual(slugs(relatedTours(all[0], all)), ['two-stops', 'stop-and-style', 'one-stop']);
});

test('related: a safari must share a stop or the style, and never lists itself', () => {
	const all = facts([
		tour('current', { category_id: MIGRATION, tour_destinations: [place(SERENGETI)] }),
		tour('stranger', { category_id: BEACH, tour_destinations: [place(ZANZIBAR)] }),
		tour('no-style-no-place')
	]);
	assert.deepEqual(relatedTours(all[0], all), []);
	assert.deepEqual(relatedTours(all[0], all, 0), []);
	// A safari without a style shares none with another safari without one.
	const plain = facts([tour('a'), tour('b')]);
	assert.deepEqual(relatedTours(plain[0], plain), []);
});

test('related: equal scores keep the catalogue order; an unknown length counts as the furthest', () => {
	const all = facts([
		tour('current', { duration_days: 4, tour_destinations: [place(TARANGIRE)] }),
		tour('first', { duration_days: 6, tour_destinations: [place(TARANGIRE)] }),
		tour('second', { duration_days: 2, tour_destinations: [place(TARANGIRE)] }),
		tour('no-length', { duration_days: 0, tour_destinations: [place(TARANGIRE)] }),
		tour('far', { duration_days: 30, tour_destinations: [place(TARANGIRE)] })
	]);
	// first and second are both 2 days off; no-length and far both take the full 1.5.
	assert.deepEqual(slugs(relatedTours(all[0], all, 4)), ['first', 'second', 'no-length', 'far']);
});

test('related: works for a safari the catalogue does not hold yet', () => {
	const all = facts([tour('older', { tour_destinations: [place(SERENGETI)] })]);
	const fresh = tourFacts(tour('fresh', { tour_destinations: [place(SERENGETI)] }), all.length);
	assert.deepEqual(slugs(relatedTours(fresh, all)), ['older']);
});

const counts = (overrides: Partial<CatalogueCounts> = {}): CatalogueCounts => ({
	styles: { [MIGRATION]: 4, [BEACH]: 2, other: 3 },
	lengths: [{ days: 3, count: 2 }, { days: 7, count: 5 }],
	places: { [SERENGETI]: 9, [NGORONGORO]: 4, [ZANZIBAR]: 2, [TARANGIRE]: 4 },
	...overrides
});
const categories = [
	{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'great-migration-safaris' },
	{ id: BEACH, name: 'Beach Holidays', slug: 'beach-holidays' },
	{ id: 'other', name: 'Family Safaris', slug: 'family-safaris' },
	{ id: 'no-slug', name: 'Draft-like', slug: '' }
];
const destinations = [
	{ id: ZANZIBAR, name: 'Zanzibar', slug: 'zanzibar' },
	{ id: TARANGIRE, name: 'Tarangire National Park', slug: 'tarangire' },
	{ id: NGORONGORO, name: 'Ngorongoro Crater', slug: 'ngorongoro' },
	{ id: SERENGETI, name: 'Serengeti National Park', slug: 'serengeti' },
	{ id: 'empty', name: 'Mikumi National Park', slug: 'mikumi' }
];

test('the tour style: a published category with a slug, by id or else by slug', () => {
	assert.deepEqual(tourStyle({ category_id: MIGRATION }, categories, counts()), { id: MIGRATION, name: 'Great Migration Safaris', href: '/safaris/great-migration-safaris', count: 4 });
	assert.equal(tourStyle({ category_id: 'unknown', tour_categories: { slug: 'beach-holidays' } }, categories, null)?.href, '/safaris/beach-holidays');
	assert.equal(tourStyle({ category_id: MIGRATION }, categories, null)?.count, 0);
	// Unpublished (not in the list), without a slug, or no style at all: no link.
	assert.equal(tourStyle({ category_id: 'draft', tour_categories: { slug: 'draft-style' } }, categories, counts()), null);
	assert.equal(tourStyle({ category_id: 'no-slug' }, categories, counts()), null);
	assert.equal(tourStyle({}, categories, counts()), null);
});

test('the length page is linked only while it is worth indexing', () => {
	assert.deepEqual(tourLength(7, counts()), { days: 7, href: '/safaris/7-days', count: 5 });
	assert.equal(tourLength(3, counts()), null);
	assert.equal(tourLength(9, counts()), null);
	assert.equal(tourLength(0, counts()), null);
	assert.equal(tourLength(7, null), null);
});

test('explore: the length, the other indexable styles and places off the route', () => {
	const groups = exploreGroups({ days: 7, styleId: MIGRATION, routeIds: [SERENGETI], counts: counts(), categories, destinations });
	assert.deepEqual(groups.length, [{ href: '/safaris/7-days', label: '7-Day Safaris', count: 5 }]);
	// Migration is this safari's own style; Beach has only 2; the slugless one has no page.
	assert.deepEqual(groups.styles, [{ href: '/safaris/family-safaris', label: 'Family Safaris', count: 3 }]);
	// Serengeti is on the route and Mikumi has no safari; ties keep the places' order.
	assert.deepEqual(groups.places, [
		{ href: '/destinations/tarangire/safaris', label: 'Tarangire National Park', count: 4 },
		{ href: '/destinations/ngorongoro/safaris', label: 'Ngorongoro Crater', count: 4 },
		{ href: '/tours?destination_id=zanzibar-id#tour-results', label: 'Zanzibar', count: 2 }
	]);
});

test('explore: at most seven places, and nothing while the counts are unknown', () => {
	const many = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `Place ${i}`, slug: `place-${i}` }));
	const placeCounts = Object.fromEntries(many.map((item, i) => [item.id, i + 1]));
	const groups = exploreGroups({ days: 7, styleId: null, routeIds: [], counts: counts({ places: placeCounts }), categories: [], destinations: many });
	assert.equal(groups.places.length, EXPLORE_PLACES);
	assert.deepEqual(groups.places.map((link) => link.label).slice(0, 2), ['Place 9', 'Place 8']);
	assert.deepEqual(exploreGroups({ days: 7, styleId: null, routeIds: [], counts: null, categories, destinations }), { length: [], styles: [], places: [] });
});

test('tour links: the style page under the similar safaris once it has three, else every tour', () => {
	const links = tourLinks({ tour: { category_id: MIGRATION }, days: 7, routeIds: [], counts: counts(), categories, destinations });
	assert.deepEqual(links.style, { name: 'Great Migration Safaris', href: '/safaris/great-migration-safaris' });
	assert.deepEqual(links.length, { days: 7, href: '/safaris/7-days' });
	assert.deepEqual(links.more, { href: '/safaris/great-migration-safaris', label: 'More Great Migration Safaris' });
	assert.deepEqual(tourLinks({ tour: { category_id: BEACH }, days: 3, routeIds: [], counts: counts(), categories, destinations }).more, { href: '/tours', label: 'View more tours' });
	// API down: the style still has its page, nothing counted is linked.
	const down = tourLinks({ tour: { category_id: MIGRATION }, days: 7, routeIds: [], counts: null, categories, destinations });
	assert.equal(down.style?.href, '/safaris/great-migration-safaris');
	assert.equal(down.length, null);
	assert.deepEqual(down.more, { href: '/tours', label: 'View more tours' });
	assert.deepEqual(down.explore, { length: [], styles: [], places: [] });
});

test('tour links: an unpublished style is left out of the onward styles too', () => {
	const links = tourLinks({ tour: { category_id: 'draft' }, days: 7, routeIds: [], counts: counts({ styles: { draft: 5, other: 3 } }), categories, destinations });
	assert.equal(links.style, null);
	assert.deepEqual(links.explore.styles.map((link) => link.label), ['Family Safaris']);
});

test('current facts: the fresh record wins over the catalogue copy, which keeps its position', () => {
	// The catalogue was read before the safari went from 7 to 8 days, gained Zanzibar and became a beach safari.
	const all = facts([
		tour('first', { duration_days: 8, category_id: BEACH, tour_destinations: [place(ZANZIBAR)] }),
		tour('edited', { duration_days: 7, category_id: MIGRATION, tour_destinations: [place(SERENGETI)] }),
		tour('migration', { duration_days: 7, category_id: MIGRATION, tour_destinations: [place(TARANGIRE)] })
	]);
	const fresh = tour('edited', { duration_days: 8, category_id: BEACH, tour_destinations: [place(SERENGETI), place(ZANZIBAR, 1)] });
	const current = currentFacts(fresh, all);
	assert.equal(current.tour, fresh);
	assert.equal(current.index, 1);
	assert.equal(current.days, 8);
	assert.equal(current.style, BEACH);
	assert.deepEqual([...current.placeIds], [SERENGETI, ZANZIBAR]);
	// The stale copy is still left out by id; the old style's safari no longer counts as similar.
	assert.deepEqual(slugs(relatedTours(current, all)), ['first']);
	// The onward links follow the new length and route: 8 days has no page, Zanzibar is no longer a place to add.
	const links = tourLinks({ tour: fresh, days: current.days, routeIds: current.placeIds, counts: counts({ lengths: [{ days: 7, count: 5 }, { days: 8, count: 3 }] }), categories, destinations });
	assert.deepEqual(links.length, { days: 8, href: '/safaris/8-days' });
	assert.equal(links.style?.name, 'Beach Holidays');
	assert.ok(!links.explore.places.some((link) => link.label === 'Zanzibar'));
	assert.ok(links.explore.styles.some((link) => link.label === 'Great Migration Safaris'));
});

test('current facts: a safari the catalogue does not hold yet, or no catalogue, goes last', () => {
	const all = facts([tour('older'), tour('oldest')]);
	assert.equal(currentFacts(tour('fresh'), all).index, 2);
	assert.equal(currentFacts(tour('fresh'), null).index, 0);
	assert.equal(currentFacts(tour('fresh'), undefined).days, 5);
});
