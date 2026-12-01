import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsonLdText } from './seo.js';
import { blogPostingSchema, destinationListOrder, itemListNode, itemListSchema, stayListOrder } from './site-pages-seo.js';
import type { Place } from './destination-explorer.js';
import type { Stay } from './types/api.js';

const ORIGIN = 'https://site.test';

test('an item list keeps the page order, with absolute addresses and positions from 1', () => {
	const list = itemListSchema(ORIGIN, [
		{ name: 'Serengeti  Safari', path: '/tours/serengeti' },
		{ name: '', path: '/tours/nameless' },
		{ name: 'No address', path: '' },
		{ name: 'Zanzibar', path: '/tours/zanzibar' }
	]);
	assert.deepEqual(list, {
		'@context': 'https://schema.org',
		'@type': 'ItemList',
		itemListElement: [
			{ '@type': 'ListItem', position: 1, name: 'Serengeti Safari', url: 'https://site.test/tours/serengeti' },
			{ '@type': 'ListItem', position: 2, name: 'Zanzibar', url: 'https://site.test/tours/zanzibar' }
		]
	});
});

test('an empty list prints nothing, and the count is only kept when it covers the list', () => {
	assert.equal(itemListSchema(ORIGIN, []), null);
	assert.equal(itemListNode(ORIGIN, [{ name: null, path: null }]), null);
	const entries = [{ name: 'A', path: '/a' }, { name: 'B', path: '/b' }];
	assert.equal(itemListNode(ORIGIN, entries, { numberOfItems: 40 })?.numberOfItems, 40);
	assert.equal(itemListNode(ORIGIN, entries, { numberOfItems: 1 })?.numberOfItems, undefined);
	assert.equal(itemListNode(ORIGIN, entries)?.numberOfItems, undefined);
	assert.equal('@context' in (itemListNode(ORIGIN, entries) ?? {}), false);
});

const SER = '11111111-1111-4111-8111-111111111111';
const ZNZ = '22222222-2222-4222-8222-222222222222';
const stay = (over: Partial<Stay>): Stay => ({ id: over.slug ?? 's', name: 'Stay', slug: 's', country: 'Tanzania', ...over });
const stays = [
	stay({ slug: 'hotel', name: 'Park Hyatt', accommodation_level: 'LUXURY', destination_id: ZNZ, destinations: { name: 'Zanzibar', slug: 'zanzibar' } }),
	stay({ slug: 'camp', name: 'Sound of Silence', accommodation_level: 'MID_RANGE', destination_id: SER, destinations: { name: 'Serengeti', slug: 'serengeti' } }),
	stay({ slug: 'nowhere', name: 'Placeless Lodge', accommodation_level: 'LUXURY' }),
	stay({ slug: 'lodge', name: 'Serengeti Explorer', accommodation_level: 'PREMIUM_LUXURY', destination_id: SER, destinations: { name: 'Serengeti', slug: 'serengeti' } })
];
const places = [{ id: SER }, { id: ZNZ }];
const noQuery = { search: '', place: '', style: '', type: '', country: '' } as const;

test('stays are listed place by place, as the explorer groups them, without stays it does not draw', () => {
	assert.deepEqual(stayListOrder(stays, places, noQuery).map((s) => s.slug), ['camp', 'lodge', 'hotel']);
	assert.deepEqual(stayListOrder(stays, places, { ...noQuery, style: 'luxury' }).map((s) => s.slug), ['lodge', 'hotel']);
});

test('a chosen place or a search lists the matching stays as one list', () => {
	assert.deepEqual(stayListOrder(stays, places, { ...noQuery, place: SER }).map((s) => s.slug), ['camp', 'lodge']);
	// The flat list draws every match, a stay without a place included.
	assert.deepEqual(stayListOrder(stays, places, { ...noQuery, search: 'lodge' }).map((s) => s.slug), ['nowhere']);
});

const place = (over: Partial<Place>): Place => ({ id: 'p', slug: 'p', name: 'P', region: 'northern', area: '', country: 'Tanzania', summary: '', photos: [], lat: null, lng: null, featured: false, scores: {}, safaris: { count: 0, from: null }, ...over });
const allPlaces = [
	place({ id: '1', slug: 'zanzibar', name: 'Zanzibar', region: 'coast', scores: { wildlife: 2 } }),
	place({ id: '2', slug: 'serengeti', name: 'Serengeti', region: 'northern', scores: { wildlife: 10 } }),
	place({ id: '3', slug: 'ruaha', name: 'Ruaha', region: 'southern', scores: { wildlife: 8 } }),
	place({ id: '4', slug: 'tarangire', name: 'Tarangire', region: 'northern' })
];
const regions = [{ key: 'northern' }, { key: 'southern' }, { key: 'coast' }] as { key: Place['region'] }[];
const recommended = { search: '', region: '', country: '', sort: 'recommended' } as const;

test('destinations are listed region by region, as the explorer groups them', () => {
	assert.deepEqual(destinationListOrder(allPlaces, regions, recommended).map((p) => p.slug), ['serengeti', 'tarangire', 'ruaha', 'zanzibar']);
	// One region: the page's own order, ungrouped.
	assert.deepEqual(destinationListOrder(allPlaces, [{ key: 'northern' }], recommended).map((p) => p.slug), ['zanzibar', 'serengeti', 'ruaha', 'tarangire']);
	// A sort makes one ranked list.
	assert.deepEqual(destinationListOrder(allPlaces, regions, { ...recommended, sort: 'wildlife' }).map((p) => p.slug), ['serengeti', 'ruaha', 'zanzibar', 'tarangire']);
});

const article = {
	origin: ORIGIN,
	url: 'https://site.test/blog/safari-planning/kenya-vs-tanzania',
	title: 'Kenya vs Tanzania Safari',
	blog: { name: 'Travel journal', url: 'https://site.test/blog' }
};

test('a blog posting carries only what the article shows, with the company as publisher', () => {
	const node = blogPostingSchema({
		...article,
		description: '<p>Compare the two &amp; choose.</p>',
		image: '/media/kenya.jpg',
		publishedAt: '2026-02-26T18:23:44+00:00',
		modifiedAt: '2026-11-30T17:49:38+00:00',
		section: ' Safari planning ',
		minutes: 5
	});
	assert.deepEqual(node, {
		'@type': 'BlogPosting',
		'@id': 'https://site.test/blog/safari-planning/kenya-vs-tanzania#article',
		headline: 'Kenya vs Tanzania Safari',
		description: 'Compare the two & choose.',
		url: article.url,
		mainEntityOfPage: article.url,
		image: 'https://site.test/media/kenya.jpg',
		datePublished: '2026-02-26T18:23:44+00:00',
		dateModified: '2026-11-30T17:49:38+00:00',
		articleSection: 'Safari planning',
		timeRequired: 'PT5M',
		inLanguage: 'en',
		author: { '@id': 'https://site.test/#organization' },
		publisher: { '@id': 'https://site.test/#organization' },
		isPartOf: { '@type': 'Blog', name: 'Travel journal', url: 'https://site.test/blog' }
	});
});

test('empty or invalid fields are left out, never filled in', () => {
	const node = blogPostingSchema({ ...article, description: '  ', image: 'data:image/png;base64,AAAA', publishedAt: 'not a date', modifiedAt: null, section: '', minutes: 0 });
	for (const key of ['description', 'image', 'datePublished', 'dateModified', 'articleSection', 'timeRequired']) assert.equal(key in node, false, key);
	assert.doesNotMatch(jsonLdText(node), /undefined|null/);
});

test('a printed byline makes a person the author; a long headline is cut to 110 characters on a word', () => {
	assert.deepEqual(blogPostingSchema({ ...article, byline: 'Amina Mollel' }).author, { '@type': 'Person', name: 'Amina Mollel' });
	const title = `${'Wildlife adventures for every generation '.repeat(4)}in Tanzania`;
	const { headline } = blogPostingSchema({ ...article, title });
	assert.ok(headline.length <= 110);
	assert.ok(title.startsWith(headline.replace(/…$/, '')));
});

test('a long description is clamped to 300 characters', () => {
	const { description } = blogPostingSchema({ ...article, description: 'Lions rest in the shade. '.repeat(30) });
	assert.ok(description && description.length <= 300);
});
