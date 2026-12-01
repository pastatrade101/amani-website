import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSafarisByPlace, styleLink, toursCanonical } from './collection-links';
import { homeExperiences, offerHref, upgradeStyleLink } from './homepage-refresh';
import { allFacts, placeList, styleHref } from './safari-collections';
import { EMPTY_QUERY, parseTourQuery } from './tour-filter';
import type { HomepageSection, Tour } from './types/api';

const SERENGETI = '11111111-1111-4111-8111-111111111111';
const NGORONGORO = '22222222-2222-4222-8222-222222222222';
const TARANGIRE = '33333333-3333-4333-8333-333333333333';
const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FAMILY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRIVATE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const stop = (id: string, name: string, sort_order: number) => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name, slug: name.toLowerCase().replace(/ /g, '-') } });
const tour = (slug: string, overrides: Partial<Tour>): Tour => ({ id: slug, title: slug, slug, duration_days: 3, currency: 'USD', ...overrides });

const tours: Tour[] = [
	tour('a', { category_id: MIGRATION, tour_destinations: [stop(SERENGETI, 'Serengeti', 0), stop(NGORONGORO, 'Ngorongoro', 1)] }),
	tour('b', { category_id: MIGRATION, tour_destinations: [stop(SERENGETI, 'Serengeti', 0)] }),
	// The primary destination counts as a place on the route too.
	tour('c', { category_id: MIGRATION, duration_days: 5, destination_id: SERENGETI, destinations: { name: 'Serengeti', slug: 'serengeti' }, tour_destinations: [stop(TARANGIRE, 'Tarangire', 0)] }),
	tour('d', { category_id: FAMILY, tour_destinations: [stop(NGORONGORO, 'Ngorongoro', 0)] }),
	tour('e', { category_id: FAMILY, duration_days: 5 }),
	tour('f', { category_id: PRIVATE, duration_days: 7, tour_destinations: [stop(TARANGIRE, 'Tarangire', 0)] })
];
const facts = allFacts(tours);
const categories = [{ id: MIGRATION, slug: 'great-migration-safaris' }, { id: FAMILY, slug: 'family-safaris' }];
const destinations = [{ id: SERENGETI, slug: 'serengeti' }, { id: NGORONGORO, slug: 'ngorongoro' }, { id: TARANGIRE, slug: 'tarangire' }];
const canonical = (params: string) => toursCanonical(parseTourQuery(new URLSearchParams(params)), facts, { categories, destinations });

test('a published style links to its own page whatever its count; one without a slug keeps the filtered list', () => {
	assert.equal(styleLink({ id: FAMILY, slug: 'family-safaris' }), '/safaris/family-safaris');
	assert.equal(styleLink({ id: FAMILY, slug: ' family-safaris ' }), styleHref('family-safaris'));
	assert.equal(styleLink({ id: PRIVATE, slug: '' }), `/tours?category_id=${PRIVATE}`);
	assert.equal(styleLink({ id: PRIVATE }, '#tour-results'), `/tours?category_id=${PRIVATE}#tour-results`);
});

test('place counts are exactly what each place page lists', () => {
	const counts = countSafarisByPlace(facts);
	// Checked before deepEqual, which narrows `counts` to the literal it compares with.
	for (const id of [SERENGETI, NGORONGORO, TARANGIRE]) assert.equal(counts[id], placeList(facts, id).length);
	assert.deepEqual(counts, { [SERENGETI]: 3, [NGORONGORO]: 2, [TARANGIRE]: 2 });
	assert.deepEqual(countSafarisByPlace([]), {});
});

test('the tours list names a collection page canonical only for exactly one style, place or length with enough safaris', () => {
	assert.equal(toursCanonical(EMPTY_QUERY, facts, { categories, destinations }), '/tours');
	// One style, three safaris; the sort order doesn't matter.
	assert.equal(canonical(`category_id=${MIGRATION}`), '/safaris/great-migration-safaris');
	assert.equal(canonical(`category_id=${MIGRATION}&sort=price-low`), '/safaris/great-migration-safaris');
	// Two safaris, or a style that isn't published: the plain list.
	assert.equal(canonical(`category_id=${FAMILY}`), '/tours');
	assert.equal(toursCanonical(parseTourQuery(new URLSearchParams(`category_id=${MIGRATION}`)), facts, { categories: [], destinations }), '/tours');
	assert.equal(toursCanonical(parseTourQuery(new URLSearchParams(`category_id=${MIGRATION}`)), facts, { categories: [{ id: MIGRATION, slug: ' ' }], destinations }), '/tours');
	// One place.
	assert.equal(canonical(`destination_id=${SERENGETI}`), '/destinations/serengeti/safaris');
	assert.equal(canonical(`destination_id=${NGORONGORO}`), '/tours');
	assert.equal(toursCanonical(parseTourQuery(new URLSearchParams(`destination_id=${SERENGETI}`)), facts, { categories, destinations: [] }), '/tours');
	// One length, both ends the same.
	assert.equal(canonical('days_min=3&days_max=3'), '/safaris/3-days');
	assert.equal(canonical('days_min=5&days_max=5'), '/tours');
	assert.equal(canonical('days_min=3'), '/tours');
	assert.equal(canonical('days_min=3&days_max=4'), '/tours');
	// Anything else alongside: the plain list.
	for (const extra of ['search=lion', 'country=tanzania', 'start=arusha', 'comfort=luxury', 'safari_type=private', 'flights=1', 'price_max=3000', 'age=5', `destination_id=${SERENGETI}`, 'days_min=3&days_max=3']) {
		assert.equal(canonical(`category_id=${MIGRATION}&${extra}`), '/tours', extra);
	}
	assert.equal(canonical(`category_id=${MIGRATION}&category_id=${FAMILY}`), '/tours');
	assert.equal(canonical(`destination_id=${SERENGETI}&destination_id=${TARANGIRE}`), '/tours');
	assert.equal(canonical(`destination_id=${SERENGETI}&days_min=3&days_max=3`), '/tours');
});

test('the home page links each safari style to its own page', () => {
	const published = [{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'great-migration-safaris' }];
	assert.equal(offerHref({ title: 'Migration', text: '', image: '', facts: [], cta_label: '', category: 'great-migration-safaris' }, published, []), styleHref('great-migration-safaris'));
	// A style the site doesn't publish falls through to the row's own link or a search.
	assert.equal(offerHref({ title: 'Private Safaris', text: '', image: '', facts: [], cta_label: '', category: 'private-safari' }, published, []), '/tours?search=Private');
	const section = { section_key: 'experiences' } as HomepageSection;
	assert.deepEqual(homeExperiences(section, published, []).map((card) => card.href), [styleHref('great-migration-safaris')]);
	const saved = { section_key: 'experiences', extra_data: { items: [{ name: 'Migration', slug: 'great-migration-safaris' }, { name: 'Own link', href: '/tours?search=x' }] } } as unknown as HomepageSection;
	assert.deepEqual(homeExperiences(saved, published, []).map((card) => card.href), [styleHref('great-migration-safaris'), '/tours?search=x']);
	assert.equal(homeExperiences(section, [{ id: PRIVATE, name: 'No slug', slug: '' }], [])[0].href, `/tours?category_id=${PRIVATE}`);
});

test('links the CMS saved to a style-filtered tours list lead to the style page', () => {
	const published = [{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'great-migration-safaris' }];
	assert.equal(upgradeStyleLink(`/tours?category_id=${MIGRATION}`, published), styleHref('great-migration-safaris'));
	assert.equal(upgradeStyleLink(`/tours?category_id=${MIGRATION.toUpperCase()}#tour-results`, published), styleHref('great-migration-safaris'));
	// Unpublished styles, extra filters and other links stay as saved.
	for (const href of [`/tours?category_id=${PRIVATE}`, `/tours?category_id=${MIGRATION}&days_min=3`, '/tours?search=x', 'https://example.com/']) assert.equal(upgradeStyleLink(href, published), href);
	const saved = { section_key: 'experiences', extra_data: { items: [{ name: 'Migration', slug: 'x', href: `/tours?category_id=${MIGRATION}` }] } } as unknown as HomepageSection;
	assert.deepEqual(homeExperiences(saved, published, []).map((card) => card.href), [styleHref('great-migration-safaris')]);
	assert.equal(offerHref({ title: 'Saved', text: '', image: '', facts: [], cta_label: '', href: `/tours?category_id=${MIGRATION}` }, published, []), styleHref('great-migration-safaris'));
});
