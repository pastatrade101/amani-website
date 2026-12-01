import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectionHero, collectionPageSchema, countWord, lengthDescription, lengthFacts, lengthIntro, lengthTitle, noindexCollection, placeDescription, placeFacts, placeHeading, placeIntro, placeTitle, safariEntries, styleDescription, styleTitle, lengthArticle, capitalise } from './collection-seo';
import { summarize, type CollectionSummary } from './safari-collections';
import { DESCRIPTION_MAX } from './seo';
import type { Tour } from './types/api';

const ORIGIN = 'https://www.example.com';
const summary = (overrides: Partial<CollectionSummary> = {}): CollectionSummary => ({
	count: 6,
	days: { min: 3, max: 10 },
	fromUsd: 1620,
	places: [
		{ id: 'n', name: 'Ngorongoro Crater', count: 6 },
		{ id: 'a', name: 'Arusha', count: 5 },
		{ id: 's', name: 'Serengeti National Park', count: 4 },
		{ id: 't', name: 'Tarangire National Park', count: 2 }
	],
	countries: [{ slug: 'tanzania', name: 'Tanzania' }],
	...overrides
});
const tour = (slug: string, overrides: Partial<Tour> = {}): Tour => ({ id: slug, slug, title: `The ${slug} safari`, duration_days: 3, currency: 'USD', ...overrides });

test('counts open a sentence as words up to ten', () => {
	assert.equal(countWord(1), 'One');
	assert.equal(countWord(6), 'Six');
	assert.equal(countWord(10), 'Ten');
	assert.equal(countWord(14), '14');
	assert.equal(noindexCollection(2), true);
	assert.equal(noindexCollection(3), false);
});

test('a length page says only what its safaris say', () => {
	const s = summary();
	assert.equal(lengthTitle(3, s), '3-Day Safaris in Tanzania');
	assert.equal(lengthTitle(10, summary({ countries: [{ slug: 'tanzania', name: 'Tanzania' }, { slug: 'kenya', name: 'Kenya' }, { slug: 'uganda', name: 'Uganda' }] })), '10-Day Safaris in Tanzania, Kenya and Uganda');
	assert.equal(lengthTitle(1, summary({ countries: [] })), '1-Day Safaris');
	assert.equal(lengthIntro(3, s), 'Six 3-day safaris through Ngorongoro Crater, Arusha and Serengeti, from $1,620 per person.');
	// One safari, priced on request, with no places listed.
	assert.equal(lengthIntro(9, summary({ count: 1, fromUsd: null, places: [] })), 'One 9-day safari.');
	assert.equal(lengthIntro(1, summary({ count: 2, places: [{ id: 'z', name: 'Zanzibar', count: 2 }] }), (n) => `€${n}`), 'Two 1-day safaris through Zanzibar, from €1620 per person.');
	const description = lengthDescription(3, s);
	assert.equal(description, 'Six 3-day safaris in Tanzania, through Ngorongoro Crater, Arusha and Serengeti, from $1,620 per person. Compare their routes and prices.');
	assert.ok(description.length <= DESCRIPTION_MAX);
	assert.deepEqual(lengthFacts(s), [
		{ label: 'Safaris', value: '6' },
		{ label: 'Places visited', value: '4' },
		{ label: 'From', value: '$1,620 per person' }
	]);
	assert.deepEqual(lengthFacts(summary({ fromUsd: null, places: [] })), [{ label: 'Safaris', value: '6' }]);
});

test('a place page names the place and counts its safaris', () => {
	const s = summary();
	assert.equal(placeHeading('Serengeti National Park'), 'Serengeti safaris');
	assert.equal(placeHeading('Arusha'), 'Arusha safaris');
	assert.equal(placeTitle('Lake Manyara National Park'), 'Lake Manyara Safaris & Tours');
	assert.equal(placeIntro('Serengeti National Park', s), 'Six safaris visit Serengeti National Park, lasting 3–10 days, from $1,620 per person.');
	assert.equal(placeIntro('Arusha', summary({ count: 1, days: { min: 5, max: 5 }, fromUsd: null })), 'One safari visits Arusha, lasting 5 days.');
	assert.equal(placeIntro('Arusha', summary({ days: null, fromUsd: null })), 'Six safaris visit Arusha.');
	assert.ok(placeDescription('Northern Serengeti (Kogatende)', s).length <= DESCRIPTION_MAX);
	assert.match(placeDescription('Arusha', s), /^Six safaris visit Arusha, lasting 3–10 days, from \$1,620 per person\. Compare/);
	assert.equal(placeDescription('Arusha', s), 'Six safaris visit Arusha, lasting 3–10 days, from $1,620 per person. Compare their routes, lengths and prices.');
	// All one length: nothing to compare there.
	assert.equal(placeDescription('Lake Naivasha', summary({ count: 2, days: { min: 4, max: 4 }, fromUsd: null })), 'Two safaris visit Lake Naivasha, lasting 4 days. Compare their routes.');
	// One safari: nothing to compare.
	assert.equal(placeDescription('Mikumi National Park', summary({ count: 1, days: { min: 2, max: 2 }, fromUsd: 900 })), 'One safari visits Mikumi National Park, lasting 2 days, from $900 per person.');
	assert.deepEqual(placeFacts(s), [
		{ label: 'Safaris', value: '6' },
		{ label: 'Length', value: '3–10 days' },
		{ label: 'From', value: '$1,620 per person' }
	]);
});

test('a style page uses the editor’s search words, then the short description', () => {
	assert.equal(styleTitle({ metaTitle: 'Great Migration Safaris in Tanzania', name: 'Great Migration Safaris' }), 'Great Migration Safaris in Tanzania');
	assert.equal(styleTitle({ metaTitle: '', name: 'Short Safaris' }), 'Short Safaris');
	assert.equal(styleDescription({ metaDescription: 'Meta.', shortDescription: 'Short.', description: '<p>Long.</p>' }), 'Meta.');
	assert.equal(styleDescription({ metaDescription: '', shortDescription: 'Short.', description: '<p>Long.</p>' }), 'Short.');
	assert.equal(styleDescription({ metaDescription: '', shortDescription: '', description: '<p>Long &amp; full.</p>' }), 'Long & full.');
});

test('the hero shows the first safari’s own photo, full size', () => {
	const fallback = { src: '/fallback.avif', alt: 'Plains' };
	assert.deepEqual(collectionHero([], fallback), fallback);
	const own = tour('a', { banner_image_url: 'https://media.example/banner.avif', main_image_url: 'https://media.example/main.avif', main_image_url_thumbnail: 'https://media.example/thumb.webp' });
	assert.deepEqual(collectionHero([own], fallback), { src: 'https://media.example/banner.avif', alt: 'The a safari' });
	assert.equal(collectionHero([tour('b', { main_image_url: 'https://media.example/main.avif', main_image_url_thumbnail: 'https://media.example/thumb.webp' })], fallback).src, 'https://media.example/main.avif');
	// No photo of its own: the card's photo of a place on the route, never empty.
	const bare = collectionHero([tour('c', { tour_destinations: [{ destination_id: 's', sort_order: 0, is_primary: true, destinations: { id: 's', name: 'Serengeti National Park', slug: 'serengeti' } }] })], fallback);
	assert.ok(bare.src.startsWith('https://'));
	assert.equal(bare.alt, 'The c safari');
	// A script address is no photo.
	assert.notEqual(collectionHero([tour('d', { banner_image_url: 'javascript:alert(1)' })], fallback).src, 'javascript:alert(1)');
});

test('the structured data: a CollectionPage of the website whose main entity lists every safari', () => {
	const tours = [tour('a'), tour('b c')];
	const node = collectionPageSchema({ origin: ORIGIN, path: '/safaris/3-days', name: '3-Day Safaris in Tanzania', description: '  Two 3-day  safaris. ', tours });
	assert.deepEqual(node, {
		'@context': 'https://schema.org',
		'@type': 'CollectionPage',
		'@id': `${ORIGIN}/safaris/3-days#page`,
		url: `${ORIGIN}/safaris/3-days`,
		name: '3-Day Safaris in Tanzania',
		description: 'Two 3-day safaris.',
		isPartOf: { '@id': `${ORIGIN}/#website` },
		publisher: { '@id': `${ORIGIN}/#organization` },
		mainEntity: {
			'@type': 'ItemList',
			numberOfItems: 2,
			itemListElement: [
				{ '@type': 'ListItem', position: 1, name: 'The a safari', url: `${ORIGIN}/tours/a` },
				{ '@type': 'ListItem', position: 2, name: 'The b c safari', url: `${ORIGIN}/tours/b%20c` }
			]
		}
	});
	// A style with no safaris yet: the page, no list and no empty description.
	const empty = collectionPageSchema({ origin: ORIGIN, path: '/safaris/honeymoon-safaris', name: 'Honeymoon Safaris', description: '', tours: [] });
	assert.equal('mainEntity' in empty, false);
	assert.equal('description' in empty, false);
	assert.deepEqual(safariEntries([tour('x')]), [{ name: 'The x safari', path: '/tours/x' }]);
});

test('summaries of real lists feed the words', () => {
	const s = summarize([]);
	assert.equal(placeFacts(s).length, 0);
	assert.equal(lengthFacts(s).length, 0);
});

test('the article before a length reads as the number is said', () => {
	for (const days of [8, 11, 18, 80, 85]) assert.equal(lengthArticle(days), 'an', String(days));
	for (const days of [1, 2, 7, 10, 12, 21, 100]) assert.equal(lengthArticle(days), 'a', String(days));
	assert.equal(capitalise('an 8-day safari'), 'An 8-day safari');
});
