import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseGroups, bySafaris, chromeLinksData, footerGroups, lengthPageLinks, MENU_STYLES, placePageLinks, styleLinksByCount, type FooterInput } from './footer-links';
import type { CatalogueCounts } from './safari-collections';

const categories = [
	{ id: 'mig', name: 'Great Migration Safaris', slug: 'great-migration-safaris' },
	{ id: 'fam', name: 'Family Safaris', slug: 'family-safaris' },
	{ id: 'lux', name: 'Luxury Safaris', slug: 'luxury-safaris' },
	{ id: 'new', name: 'Walking Safaris', slug: 'walking-safaris' },
	{ id: 'raw', name: 'Unslugged', slug: '' }
];
const destinations = [
	{ id: 'ser', name: 'Serengeti National Park', slug: 'serengeti', country: 'Tanzania' },
	{ id: 'ngo', name: 'Ngorongoro Crater', slug: 'ngorongoro', country: 'Tanzania' },
	{ id: 'mara', name: 'Maasai Mara', slug: 'maasai-mara', country: 'Kenya' },
	{ id: 'znz', name: 'Zanzibar', slug: 'zanzibar', country: 'Tanzania' }
];
const counts: CatalogueCounts = {
	styles: { mig: 4, fam: 7, lux: 4, new: 2, raw: 9 },
	lengths: [
		{ days: 7, count: 5 },
		{ days: 2, count: 1 },
		{ days: 3, count: 3 }
	],
	places: { ser: 12, ngo: 12, mara: 2, znz: 3 }
};

test('styles with a page worth indexing, the most safaris first, ties in the styles’ own order', () => {
	assert.deepEqual(styleLinksByCount(categories, counts), [
		{ href: '/safaris/family-safaris', label: 'Family Safaris', count: 7 },
		{ href: '/safaris/great-migration-safaris', label: 'Great Migration Safaris', count: 4 },
		{ href: '/safaris/luxury-safaris', label: 'Luxury Safaris', count: 4 }
	]);
	// Too few safaris (Walking) or no slug (no page): left out.
	assert.equal(styleLinksByCount(categories, counts, 2).length, 2);
	assert.deepEqual(styleLinksByCount(categories, null), []);
	assert.deepEqual(styleLinksByCount([], counts), []);
});

test('one link per style page, even if two records share a slug', () => {
	const twice = [...categories, { id: 'mig2', name: 'Migration (copy)', slug: 'great-migration-safaris' }];
	const links = styleLinksByCount(twice, { ...counts, styles: { ...counts.styles, mig2: 20 } });
	assert.equal(links.filter((link) => link.href === '/safaris/great-migration-safaris').length, 1);
	assert.equal(links[0].label, 'Migration (copy)');
});

test('length pages: only the indexable ones, shortest first', () => {
	assert.deepEqual(lengthPageLinks(counts), [
		{ href: '/safaris/3-days', label: '3-Day Safaris', count: 3 },
		{ href: '/safaris/7-days', label: '7-Day Safaris', count: 5 }
	]);
	assert.deepEqual(lengthPageLinks(null), []);
});

test('place safaris pages: published places with enough safaris, the most first', () => {
	assert.deepEqual(placePageLinks(destinations, counts), [
		{ href: '/destinations/serengeti/safaris', label: 'Serengeti National Park', count: 12 },
		{ href: '/destinations/ngorongoro/safaris', label: 'Ngorongoro Crater', count: 12 },
		{ href: '/destinations/zanzibar/safaris', label: 'Zanzibar', count: 3 }
	]);
	// A place no published destination matches has no page to link.
	assert.deepEqual(placePageLinks([], counts), []);
	assert.deepEqual(placePageLinks(destinations, null), []);
});

test('the tours page’s browse groups leave out a group with nothing to link', () => {
	assert.deepEqual(browseGroups(categories, destinations, counts).map((group) => [group.id, group.title, group.links.length]), [
		['styles', 'By style', 3],
		['lengths', 'By length', 2],
		['places', 'By place', 3]
	]);
	assert.deepEqual(browseGroups(categories, destinations, { styles: {}, lengths: [{ days: 4, count: 1 }], places: { ser: 3 } }).map((group) => group.id), ['places']);
	assert.deepEqual(browseGroups(categories, destinations, null), []);
});

test('the chrome is read from under `chrome` first, then from the page’s own data', () => {
	const nested = chromeLinksData({ chrome: { counts, categories, destinationsAreReference: false }, counts: null });
	assert.equal(nested.counts, counts);
	assert.equal(nested.categories, categories);
	assert.equal(nested.reference, false);
	const spread = chromeLinksData({ counts, categories, destinationsAreReference: true });
	assert.equal(spread.counts, counts);
	assert.equal(spread.reference, true);
	assert.deepEqual(chromeLinksData({}), { counts: null, categories: [], reference: false });
	assert.deepEqual(chromeLinksData(undefined), { counts: null, categories: [], reference: false });
});

const input = (over: Partial<FooterInput> = {}): FooterInput => ({ visible: [], onPage: ['top'], destinations, categories, counts, ...over });
const group = (groups: ReturnType<typeof footerGroups>, id: string) => groups.find((item) => item.id === id);

test('the footer’s Safaris column: all tours, the styles with a page (most first), then stays', () => {
	assert.deepEqual(group(footerGroups(input()), 'safaris')?.links, [
		{ label: 'All safari tours', href: '/tours' },
		{ label: 'Family Safaris', href: '/safaris/family-safaris' },
		{ label: 'Great Migration Safaris', href: '/safaris/great-migration-safaris' },
		{ label: 'Luxury Safaris', href: '/safaris/luxury-safaris' },
		{ label: 'Where to stay', href: '/stays' }
	]);
	// At most MENU_STYLES styles.
	const many = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: `Style ${i}`, slug: `style-${i}` }));
	const manyCounts = { ...counts, styles: Object.fromEntries(many.map((style) => [style.id, 5])) };
	assert.equal(group(footerGroups(input({ categories: many, counts: manyCounts })), 'safaris')!.links.length, 2 + MENU_STYLES);
	// Without counts the styles drop out quietly; the rest stays.
	assert.deepEqual(group(footerGroups(input({ counts: null })), 'safaris')?.links.map((link) => link.href), ['/tours', '/stays']);
});

test('the footer lists the length pages in a column of their own, only when there are some', () => {
	assert.deepEqual(group(footerGroups(input()), 'lengths')?.links, [
		{ label: '3-Day Safaris', href: '/safaris/3-days' },
		{ label: '7-Day Safaris', href: '/safaris/7-days' }
	]);
	assert.deepEqual(footerGroups(input({ counts: null })).map((item) => item.id), ['safaris', 'places', 'plan']);
});

test('place pages are linked whatever the homepage’s destinations toggle says', () => {
	const off = group(footerGroups(input({ visible: [] })), 'places')!.links;
	const on = group(footerGroups(input({ visible: ['destinations'] })), 'places')!.links;
	assert.deepEqual(off, on);
	// Two countries: the countries lead, then Tanzania's places, six at most, then the hub.
	assert.deepEqual(off.map((link) => link.href), ['/destinations/tanzania', '/destinations/kenya', '/destinations/serengeti', '/destinations/ngorongoro', '/destinations/zanzibar', '/destinations/maasai-mara', '/destinations']);
	// One country: only the places.
	const tanzania = destinations.filter((place) => place.country === 'Tanzania');
	assert.deepEqual(group(footerGroups(input({ destinations: tanzania })), 'places')!.links.map((link) => link.label), ['Serengeti National Park', 'Ngorongoro Crater', 'Zanzibar', 'All destinations']);
});

test('the footer names the places most safaris visit, not the first the API lists', () => {
	// API order puts the side trips first; the counts say where the safaris go.
	const listed = [
		{ id: 'chm', name: 'Chemka Hot Springs', slug: 'chemka-hot-springs', country: 'Tanzania' },
		{ id: 'mat', name: 'Materuni Waterfalls', slug: 'materuni-waterfalls', country: 'Tanzania' },
		{ id: 'nat', name: 'Lake Natron', slug: 'lake-natron', country: 'Tanzania' },
		{ id: 'ser', name: 'Serengeti National Park', slug: 'serengeti', country: 'Tanzania' },
		{ id: 'tar', name: 'Tarangire National Park', slug: 'tarangire', country: 'Tanzania' },
		{ id: 'ngo', name: 'Ngorongoro Crater', slug: 'ngorongoro', country: 'Tanzania' },
		{ id: 'man', name: 'Lake Manyara', slug: 'lake-manyara', country: 'Tanzania' },
		{ id: 'znz', name: 'Zanzibar', slug: 'zanzibar', country: 'Tanzania' }
	];
	const placeCounts: CatalogueCounts = { ...counts, places: { chm: 1, mat: 1, nat: 2, ser: 14, tar: 9, ngo: 9, man: 6 } };
	const labels = (over: Partial<FooterInput>) => group(footerGroups(input({ destinations: listed, ...over })), 'places')!.links.map((link) => link.label);
	// The most safaris first, six at most; Tarangire and Ngorongoro tie and keep
	// the API's order; Zanzibar, missing from the counts, counts as none.
	assert.deepEqual(labels({ counts: placeCounts }), ['Serengeti National Park', 'Tarangire National Park', 'Ngorongoro Crater', 'Lake Manyara', 'Lake Natron', 'Chemka Hot Springs', 'All destinations']);
	// Without counts the order is the API's, as before.
	assert.deepEqual(labels({ counts: null }), ['Chemka Hot Springs', 'Materuni Waterfalls', 'Lake Natron', 'Serengeti National Park', 'Tarangire National Park', 'Ngorongoro Crater', 'All destinations']);
	// With a second country the countries still lead and share the six links.
	const abroad = [...listed, { id: 'mara', name: 'Maasai Mara', slug: 'maasai-mara', country: 'Kenya' }];
	assert.deepEqual(labels({ destinations: abroad, counts: { ...placeCounts, places: { ...placeCounts.places, mara: 3 } } }), ['Tanzania', 'Kenya', 'Serengeti National Park', 'Tarangire National Park', 'Ngorongoro Crater', 'Lake Manyara', 'All destinations']);
});

test('bySafaris: the most safaris first, ties and unread counts in the order given', () => {
	const places = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
	assert.deepEqual(bySafaris(places, { ...counts, places: { b: 2, c: 5, d: 2 } }).map((place) => place.id), ['c', 'b', 'd', 'a']);
	assert.equal(bySafaris(places, null), places);
});

test('the built-in stand-in places (API down) and places without a slug are never linked', () => {
	assert.deepEqual(group(footerGroups(input({ reference: true })), 'places')!.links, [{ label: 'All destinations', href: '/destinations' }]);
	const noSlug = [{ id: 'x', name: 'Nowhere', slug: '', country: 'Tanzania' }];
	assert.deepEqual(group(footerGroups(input({ destinations: noSlug })), 'places')!.links.map((link) => link.href), ['/destinations']);
});

test('anchors into the home page and the guide still follow the toggles', () => {
	const home = footerGroups(input({ visible: ['experiences', 'cost_ranges', 'when_to_go'], onPage: undefined }));
	assert.ok(group(home, 'safaris')!.links.some((link) => link.href === '#experiences'));
	assert.ok(group(home, 'plan')!.links.some((link) => link.href === '/safari-guide#cost-ranges'));
	assert.ok(group(home, 'plan')!.links.some((link) => link.href === '#when-to-go'));
	const away = footerGroups(input({ visible: ['experiences', 'when_to_go'] }));
	assert.ok(group(away, 'safaris')!.links.some((link) => link.href === '/#experiences'));
	assert.ok(group(away, 'plan')!.links.some((link) => link.href === '/#when-to-go'));
	const off = footerGroups(input({ visible: [] }));
	assert.ok(!group(off, 'safaris')!.links.some((link) => link.href.endsWith('#experiences')));
	assert.deepEqual(group(off, 'plan')!.links, [
		{ label: 'About us', href: '/about' },
		{ label: 'Contact us', href: '/contact', contact: true }
	]);
});
