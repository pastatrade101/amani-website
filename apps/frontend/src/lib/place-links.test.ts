import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countrySafarisHref, indexableStyleLinks, lengthLinksAmong, morePlaceLinks, onwardStyleHref, placeCountry, placeNames, placeSafarisTile } from './place-links';
import { allFacts, placeList } from './safari-collections';
import { parseTourQuery } from './tour-filter';
import type { Tour } from './types/api';

const SERENGETI = '11111111-1111-4111-8111-111111111111';
const NGORONGORO = '22222222-2222-4222-8222-222222222222';
const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEACH = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HONEYMOON = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const stop = (id: string, name: string, sort_order: number) => ({ destination_id: id, sort_order, is_primary: sort_order === 0, destinations: { id, name, slug: name.toLowerCase().replace(/ /g, '-'), country: 'Tanzania' } });
const tour = (slug: string, days: number, style: string, places: string[]): Tour => ({
	id: slug,
	title: slug,
	slug,
	duration_days: days,
	currency: 'USD',
	category_id: style,
	tour_destinations: places.map((id, i) => stop(id, id === SERENGETI ? 'Serengeti National Park' : 'Ngorongoro Crater', i))
});

test('a place is matched by its full name and its short form', () => {
	assert.deepEqual(placeNames('Serengeti National Park'), ['Serengeti National Park', 'Serengeti']);
	assert.deepEqual(placeNames('Ngorongoro Crater'), ['Ngorongoro Crater', 'Ngorongoro']);
	assert.deepEqual(placeNames('Ngorongoro Conservation Area'), ['Ngorongoro Conservation Area', 'Ngorongoro']);
	assert.deepEqual(placeNames('Mount Kilimanjaro'), ['Mount Kilimanjaro', 'Kilimanjaro']);
	assert.deepEqual(placeNames('Lake Manyara National Park'), ['Lake Manyara National Park', 'Lake Manyara']);
	// Towns have no suffix; a short form under five letters would match too much.
	assert.deepEqual(placeNames('Arusha'), ['Arusha']);
	assert.deepEqual(placeNames('Mount Meru'), ['Mount Meru']);
	assert.deepEqual(placeNames('  Stone   Town '), ['Stone Town']);
	assert.deepEqual(placeNames(''), []);
});

test('the breadcrumb steps through a country page only when the country has one', () => {
	assert.deepEqual(placeCountry('Kenya'), { name: 'Kenya', href: '/destinations/kenya' });
	assert.deepEqual(placeCountry('tanzania'), { name: 'Tanzania', href: '/destinations/tanzania' });
	// A blank country is Tanzania, as on the country pages.
	assert.deepEqual(placeCountry(''), { name: 'Tanzania', href: '/destinations/tanzania' });
	assert.deepEqual(placeCountry(null), { name: 'Tanzania', href: '/destinations/tanzania' });
	assert.deepEqual(placeCountry('Democratic Republic of the Congo'), { name: 'Democratic Republic of the Congo', href: '/destinations/democratic-republic-of-the-congo' });
	assert.equal(placeCountry('Zambia'), null);
});

test('other places: same region first, then the same country, the most visited first', () => {
	const serengeti = { id: 's', name: 'Serengeti National Park', slug: 'serengeti', country: 'Tanzania', region: 'Northern Circuit' };
	const places = [
		{ id: 'z', name: 'Zanzibar', slug: 'zanzibar', country: 'Tanzania', region: 'Zanzibar & Coast' },
		{ id: 'm', name: 'Masai Mara', slug: 'masai-mara', country: 'Kenya', region: '' },
		{ id: 't', name: 'Tarangire National Park', slug: 'tarangire', country: 'Tanzania', region: 'Northern Circuit' },
		serengeti,
		{ id: 'n', name: 'Ngorongoro Crater', slug: 'ngorongoro', country: 'Tanzania', region: 'Northern Circuit' },
		{ id: 'r', name: 'Ruaha National Park', slug: 'ruaha', country: '', region: 'Southern Circuit' },
		{ id: 'x', name: 'No guide', slug: '', country: 'Tanzania', region: 'Northern Circuit' }
	];
	const counts = { t: 2, n: 9, z: 4, r: 7, m: 30 };
	assert.deepEqual(
		morePlaceLinks(serengeti, places, counts).map((link) => link.label),
		['Ngorongoro Crater', 'Tarangire National Park', 'Ruaha National Park', 'Zanzibar', 'Masai Mara']
	);
	assert.equal(morePlaceLinks(serengeti, places, counts)[0].href, '/destinations/ngorongoro');
	// Without counts the published order decides within each group.
	assert.deepEqual(morePlaceLinks(serengeti, places, null).map((link) => link.label), ['Tarangire National Park', 'Ngorongoro Crater', 'Zanzibar', 'Ruaha National Park', 'Masai Mara']);
	assert.equal(morePlaceLinks(serengeti, places, counts, 2).length, 2);
	assert.deepEqual(morePlaceLinks(serengeti, [serengeti], counts), []);
	// A place in another country: its own country's places are its region.
	const mara = places[1];
	assert.equal(morePlaceLinks(mara, [...places, { id: 'a', name: 'Amboseli', slug: 'amboseli', country: 'Kenya', region: '' }], counts)[0].label, 'Amboseli');
});

test('the place’s safaris link names the place and leads to its page only once it has one', () => {
	const place = { id: SERENGETI, name: 'Serengeti National Park', slug: 'serengeti' };
	assert.deepEqual(placeSafarisTile(place, 12), { href: '/destinations/serengeti/safaris', label: 'All Serengeti safaris', count: 12 });
	assert.equal(placeSafarisTile(place, 2)?.href, `/tours?destination_id=${SERENGETI}#tour-results`);
	assert.equal(placeSafarisTile(place, 0), null);
	assert.equal(placeSafarisTile(place, null), null);
});

test('styles that visit a place: only those with enough safaris overall, counted here', () => {
	const tours = [
		tour('a', 3, MIGRATION, [SERENGETI]),
		tour('b', 4, MIGRATION, [SERENGETI, NGORONGORO]),
		tour('c', 5, MIGRATION, [NGORONGORO]),
		tour('d', 3, BEACH, [SERENGETI]),
		tour('e', 3, HONEYMOON, [NGORONGORO]),
		tour('f', 3, HONEYMOON, [NGORONGORO]),
		tour('g', 3, HONEYMOON, [NGORONGORO]),
		tour('h', 3, HONEYMOON, [SERENGETI])
	];
	const facts = allFacts(tours);
	const styles = [
		{ id: MIGRATION, name: 'Great Migration Safaris', slug: 'great-migration-safaris' },
		{ id: BEACH, name: 'Beach Holidays', slug: 'beach-holidays' },
		{ id: HONEYMOON, name: 'Honeymoon Safaris', slug: 'honeymoon-safaris' }
	];
	const totals = { [MIGRATION]: 3, [BEACH]: 1, [HONEYMOON]: 4 };
	assert.deepEqual(indexableStyleLinks(placeList(facts, SERENGETI), styles, totals), [
		{ href: '/safaris/great-migration-safaris', label: 'Great Migration Safaris', count: 2 },
		{ href: '/safaris/honeymoon-safaris', label: 'Honeymoon Safaris', count: 1 }
	]);
	assert.deepEqual(indexableStyleLinks(placeList(facts, SERENGETI), styles, {}), []);
});

test('lengths among a list: only those with a page of their own, counted in the list', () => {
	const tours = [tour('a', 3, MIGRATION, [SERENGETI]), tour('b', 3, MIGRATION, [NGORONGORO]), tour('c', 3, MIGRATION, [NGORONGORO]), tour('d', 7, BEACH, [SERENGETI]), tour('e', 0, BEACH, [SERENGETI])];
	const facts = allFacts(tours);
	assert.deepEqual(lengthLinksAmong(placeList(facts, SERENGETI), facts), [{ href: '/safaris/3-days', label: '3-Day Safaris', count: 1 }]);
	assert.deepEqual(lengthLinksAmong(placeList(facts, NGORONGORO), facts), [{ href: '/safaris/3-days', label: '3-Day Safaris', count: 2 }]);
	assert.deepEqual(lengthLinksAmong([], facts), []);
});

test('a country’s safaris are the tours list filtered by its country, which reads back', () => {
	assert.equal(countrySafarisHref('kenya'), '/tours?country=kenya#tour-results');
	const href = countrySafarisHref('democratic-republic-of-the-congo');
	assert.deepEqual(parseTourQuery(new URL(href, 'https://site.test').searchParams).countries, ['democratic-republic-of-the-congo']);
	assert.equal(countrySafarisHref(''), '/tours#tour-results');
});

test('a style in an onward list links only when published and worth indexing', () => {
	const published = [{ id: MIGRATION, slug: 'great-migration-safaris' }, { id: BEACH, slug: '' }];
	assert.equal(onwardStyleHref(MIGRATION, published, { [MIGRATION]: 3 }), '/safaris/great-migration-safaris');
	assert.equal(onwardStyleHref(MIGRATION, published, { [MIGRATION]: 2 }), '');
	assert.equal(onwardStyleHref(MIGRATION, published, null), '');
	assert.equal(onwardStyleHref(BEACH, published, { [BEACH]: 9 }), '');
	// Not published (e.g. a draft Private Safari style): plain text.
	assert.equal(onwardStyleHref(HONEYMOON, published, { [HONEYMOON]: 9 }), '');
});
