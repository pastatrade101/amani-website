import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinationGuide, type DestinationDetail } from './destination-content.js';
import {
	countryPageSchema,
	countryPlaceId,
	countrySchema,
	destinationCoordinates,
	destinationFaqEntries,
	destinationSchema,
	guideFacts,
	libraryFaqs
} from './destination-seo.js';
import { destinationListOrder as listedPlaces } from './site-pages-seo.js';
import { faqPageSchema, jsonLdText } from './seo.js';
import type { ExplorerQuery, Place, Region } from './destination-explorer.js';

const origin = 'https://site.test';
const place = (overrides: Partial<DestinationDetail> = {}): DestinationDetail => ({ id: 'd1', name: 'Serengeti National Park', slug: 'serengeti-national-park', ...overrides });
const guide = destinationGuide([
	{ type: 'facts', title: 'Quick facts', items: [{ title: 'Size', body: '14,763 sq km' }, { title: 'Best time to visit', body: '<p>All year <strong>round</strong> .</p>' }, { title: '', body: 'No label' }, { title: 'Empty', body: '' }] },
	{ type: 'richtext', title: 'The story', body: '<p>Copy</p>' },
	{ type: 'faq', title: 'Questions travellers ask', items: [{ title: 'When is the migration?', body: '<p>January to March in the south.</p>' }, { title: 'Can I drive?', body: '<p>Yes, about eight hours.</p>' }] }
]);

test('a place is a TouristDestination with its id, visible copy, photo, coordinates, country and facts', () => {
	const schema = destinationSchema(
		place({ country: 'Tanzania', short_description: '<p>Endless plains.</p>', description: '<p>Long copy.</p>', meta_description: 'Search-only text', banner_image_url: 'https://cdn.example/hero.jpg', latitude: -2.3333, longitude: 34.8333 }),
		origin,
		guide
	);
	assert.equal(schema['@type'], 'TouristDestination');
	assert.equal(schema['@id'], 'https://site.test/destinations/serengeti-national-park#place');
	assert.equal(schema.url, 'https://site.test/destinations/serengeti-national-park');
	assert.equal(schema.description, 'Endless plains.');
	assert.equal(schema.image, 'https://cdn.example/hero.jpg');
	assert.deepEqual(schema.geo, { '@type': 'GeoCoordinates', latitude: -2.3333, longitude: 34.8333 });
	assert.deepEqual(schema.containedInPlace, { '@type': 'Country', '@id': 'https://site.test/destinations/tanzania#place', name: 'Tanzania', url: 'https://site.test/destinations/tanzania' });
	assert.deepEqual(schema.additionalProperty, [
		{ '@type': 'PropertyValue', name: 'Size', value: '14,763 sq km' },
		{ '@type': 'PropertyValue', name: 'Best time to visit', value: 'All year round.' }
	]);
	for (const key of ['aggregateRating', 'review', 'offers', 'touristType', 'address']) assert.equal((schema as Record<string, unknown>)[key], undefined);
});

test('a bare place prints only what it has: no image, geo, country or facts', () => {
	const schema = destinationSchema(place({ description: '<p>Only the about copy.</p>' }), origin, []);
	assert.deepEqual(Object.keys(schema), ['@context', '@type', '@id', 'name', 'description', 'url']);
	assert.equal(schema.description, 'Only the about copy.');
	assert.ok(!jsonLdText(schema).includes('undefined') && !jsonLdText(schema).includes('null'));
	assert.deepEqual(Object.keys(destinationSchema(place(), origin, [])), ['@context', '@type', '@id', 'name', 'url']);
});

test('long about copy is cut at a sentence, and an unknown country is not linked', () => {
	const long = `${'Plains and kopjes stretch to the horizon. '.repeat(6)}`.trim();
	const schema = destinationSchema(place({ description: long, country: 'Atlantis' }), origin, []);
	assert.ok(schema.description!.length <= 160 && long.startsWith(schema.description!));
	assert.equal(schema.containedInPlace, undefined);
	assert.equal(countryPlaceId(origin, 'Atlantis'), '');
	assert.equal(countryPlaceId(origin, ' kenya '), 'https://site.test/destinations/kenya#place');
});

test('coordinates come only from two real in-range numbers', () => {
	assert.deepEqual(destinationCoordinates({ latitude: -3.16, longitude: 35.58 }), { latitude: -3.16, longitude: 35.58 });
	for (const [latitude, longitude] of [[null, 35], [-3, undefined], ['-3', '35'], [0, 0], [91, 35], [-3, 181], [Number.NaN, 35]] as const)
		assert.equal(destinationCoordinates({ latitude, longitude } as never), null);
});

test('facts come only from facts blocks, never from prose or tables', () => {
	const blocks = destinationGuide([{ type: 'richtext', title: 'Size', body: '<p>About 14,763 sq km</p>' }, { type: 'table', columns: ['Size'], rows: [['1 km']] }, { type: 'facts', items: [{ label: 'Altitude', value: '1,800 m' }] }]);
	assert.deepEqual(guideFacts(blocks), [{ '@type': 'PropertyValue', name: 'Altitude', value: '1,800 m' }]);
});

test('FAQs follow the page: guide questions first, then the library ones the guide does not repeat', () => {
	const library = [
		{ id: 'a', question: ' when is the MIGRATION? ', answer: 'Repeated, so the page hides it' },
		{ id: 'b', question: 'Is it safe?', answer: '<p>Yes, with a guide.</p>' },
		{ id: 'c', question: 'No answer', answer: '   ' }
	];
	const shown = libraryFaqs(guide, library);
	assert.deepEqual(shown.map((faq) => faq.id), ['b', 'c']);
	const entries = destinationFaqEntries(guide, shown);
	assert.deepEqual(entries.map((faq) => faq.question), ['When is the migration?', 'Can I drive?', 'Is it safe?']);
	const faq = faqPageSchema('https://site.test/destinations/serengeti-national-park', entries)!;
	assert.equal(faq['@id'], 'https://site.test/destinations/serengeti-national-park#faq');
	assert.deepEqual(faq.mainEntity.map((q) => q.acceptedAnswer.text), ['January to March in the south.', 'Yes, about eight hours.', 'Yes, with a guide.']);
	assert.equal(faqPageSchema('https://site.test/x', destinationFaqEntries([], [])), null);
});

test('a country is a Country node with its own photo and the facts the page lists', () => {
	const tz = countrySchema(origin, { name: 'Tanzania', hero: 'https://cdn.example/tz.avif', heroAlt: 'Tanzania', capital: ' Dodoma ', currency: 'Tanzanian shilling (TZS)', intro: 'Discover Tanzania.' });
	assert.deepEqual(tz, {
		'@context': 'https://schema.org',
		'@type': 'Country',
		'@id': 'https://site.test/destinations/tanzania#place',
		name: 'Tanzania',
		url: 'https://site.test/destinations/tanzania',
		image: 'https://cdn.example/tz.avif',
		additionalProperty: [
			{ '@type': 'PropertyValue', name: 'Capital', value: 'Dodoma' },
			{ '@type': 'PropertyValue', name: 'Currency', value: 'Tanzanian shilling (TZS)' }
		]
	});
	// A place's photo standing in as the hero is not the country's image.
	const borrowed = countrySchema(origin, { name: 'Democratic Republic of the Congo', hero: 'https://cdn.example/park.jpg', heroAlt: 'Virunga', capital: '', currency: '' });
	assert.deepEqual(Object.keys(borrowed), ['@context', '@type', '@id', 'name', 'url']);
	assert.equal(borrowed['@id'], 'https://site.test/destinations/democratic-republic-of-the-congo#place');
});

const spot = (id: string, region: string, name = id): Place => ({ id, slug: id, name, region, area: '', country: 'Tanzania', summary: '', photos: [], lat: null, lng: null, featured: false, scores: { wildlife: Number(id.length) }, safaris: { count: 0, from: null } });
const regionOf = (key: string): Region => ({ key, title: key, description: '', count: 0, country: 'Tanzania' });
const query = (overrides: Partial<ExplorerQuery> = {}): ExplorerQuery => ({ search: '', region: '', country: '', sort: 'recommended', ...overrides });

test('the place list follows the explorer: by region with nothing chosen, else the query’s list', () => {
	const places = [spot('zanzibar', 'coast'), spot('serengeti', 'northern'), spot('mikumi', 'southern'), spot('tarangire', 'northern')];
	const regions = ['northern', 'southern', 'coast'].map(regionOf);
	assert.deepEqual(listedPlaces(places, regions, query()).map((p) => p.id), ['serengeti', 'tarangire', 'mikumi', 'zanzibar']);
	assert.deepEqual(listedPlaces(places, [regionOf('northern')], query()).map((p) => p.id), ['zanzibar', 'serengeti', 'mikumi', 'tarangire']);
	assert.deepEqual(listedPlaces(places, regions, query({ region: 'northern' })).map((p) => p.id), ['serengeti', 'tarangire']);
	assert.deepEqual(listedPlaces(places, regions, query({ sort: 'wildlife' })).map((p) => p.id), ['serengeti', 'tarangire', 'zanzibar', 'mikumi']);
});

test('the country page is a CollectionPage about the Country, listing its places in order', () => {
	const page = countryPageSchema(origin, 'https://site.test/destinations/kenya', { name: 'Kenya', intro: ' Maasai Mara and more. ' }, [{ name: 'Maasai Mara', slug: 'maasai-mara' }, { name: 'Nairobi', slug: 'nairobi' }]);
	assert.equal(page['@type'], 'CollectionPage');
	assert.equal(page.description, 'Maasai Mara and more.');
	assert.deepEqual(page.about, { '@id': 'https://site.test/destinations/kenya#place' });
	assert.deepEqual(page.mainEntity?.itemListElement, [
		{ '@type': 'ListItem', position: 1, name: 'Maasai Mara', url: 'https://site.test/destinations/maasai-mara' },
		{ '@type': 'ListItem', position: 2, name: 'Nairobi', url: 'https://site.test/destinations/nairobi' }
	]);
	assert.deepEqual(Object.keys(countryPageSchema(origin, 'https://site.test/destinations/uganda', { name: 'Uganda' }, [])), ['@context', '@type', 'name', 'url', 'about']);
});

test('guide text in JSON-LD reads as the page shows it, even a bare "<" the sanitiser escapes', () => {
	const facts = guideFacts([{ type: 'facts', title: 'Facts', items: [{ title: 'Nights', body: 'Nights < 10°C &amp; windy &rsquo;' }] }] as never);
	assert.equal(facts[0]?.value, 'Nights < 10°C & windy ’');
});
