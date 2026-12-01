import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsonLdText } from './seo.js';
import { clip, fromPriceOffer, isoTimestamp, itinerarySchema, overviewText, tourSeo } from './tour-seo.js';
import type { TourDetail } from './types/api.js';

const tour = (overrides: Partial<TourDetail> & { updated_at?: string | null } = {}): TourDetail => ({ id: 't1', title: 'Classic Northern Safari', slug: 'classic-northern-safari', duration_days: 6, currency: 'USD', ...overrides });
type Node = Record<string, unknown> & { '@type': string };
const nodes = (seo: ReturnType<typeof tourSeo>) => seo.jsonLd as Node[];
const byType = (seo: ReturnType<typeof tourSeo>, type: string) => nodes(seo).find((node) => node['@type'] === type) as Record<string, any> | undefined;

test('title prefers the meta title, then the SEO title, then the tour title', () => {
	assert.equal(tourSeo(tour({ meta_title: 'Meta', seo_title: 'Seo' }), 'https://site.test', '/images/serengeti.jpg').title, 'Meta | Key2africa');
	assert.equal(tourSeo(tour({ seo_title: 'Seo' }), 'https://site.test', '/images/serengeti.jpg').title, 'Seo | Key2africa');
	assert.equal(tourSeo(tour(), 'https://site.test', '/images/serengeti.jpg').title, 'Classic Northern Safari | Key2africa');
});

test('description falls back to the short description as plain text', () => {
	const seo = tourSeo(tour({ short_description: '<p>Big cats &amp; the <strong>crater</strong>.</p>' }), 'https://site.test', '/images/serengeti.jpg');
	assert.equal(seo.description, 'Big cats & the crater.');
	assert.equal(seo.canonical, 'https://site.test/tours/classic-northern-safari');
});

test('share image is absolute and falls back to the bundled photo', () => {
	assert.equal(tourSeo(tour(), 'https://site.test', '/images/serengeti.jpg').image, 'https://site.test/images/serengeti.jpg');
	assert.equal(tourSeo(tour({ main_image_url: 'https://cdn.example/main.jpg', og_image_url: 'https://cdn.example/og.jpg' }), 'https://site.test', '/x.jpg').image, 'https://cdn.example/og.jpg');
	assert.equal(tourSeo(tour({ main_image_url: 'javascript:alert(1)' }), 'https://site.test', '/x.jpg').image, 'https://site.test/x.jpg');
});

test('the trip shows the hero photo, never the share-only image or the bundled stand-in', () => {
	const trip = (overrides: Partial<TourDetail>) => byType(tourSeo(tour(overrides), 'https://site.test', '/images/serengeti.jpg'), 'TouristTrip')!;
	assert.equal(trip({ og_image_url: 'https://cdn.example/og.jpg', banner_image_url: 'https://cdn.example/banner.jpg', main_image_url: 'https://cdn.example/main.jpg' }).image, 'https://cdn.example/banner.jpg');
	assert.equal(trip({ main_image_url: '/uploads/main.jpg' }).image, 'https://site.test/uploads/main.jpg');
	assert.equal(trip({ og_image_url: 'https://cdn.example/og.jpg' }).image, undefined);
	assert.equal(trip({ main_image_url: 'javascript:alert(1)' }).image, undefined);
});

test('the trip description is the overview text the page opens with, not the meta description', () => {
	const trip = byType(tourSeo(tour({ meta_description: 'Hidden meta text', short_description: '<p>Lead &amp; more.</p>', full_description: '<p>Something else entirely.</p>' }), 'https://site.test', '/x.jpg'), 'TouristTrip')!;
	assert.equal(trip.description, 'Lead & more.');
	assert.equal(overviewText({ short_description: 'Big cats and the crater.', full_description: '<p>Big cats and the crater. Then the plains.</p>' }), 'Big cats and the crater. Then the plains.');
	assert.equal(overviewText({ short_description: 'Only a lead.', full_description: '' }), 'Only a lead.');
	assert.equal(overviewText({ short_description: null, full_description: null }), '');
	assert.equal(byType(tourSeo(tour({ meta_description: 'Hidden meta text' }), 'https://site.test', '/x.jpg'), 'TouristTrip')!.description, undefined);
	const long = byType(tourSeo(tour({ full_description: `<p>${'Long day on the plains. '.repeat(40)}</p>` }), 'https://site.test', '/x.jpg'), 'TouristTrip')!;
	assert.ok(long.description.length <= 300);
});

test('the offer is the from price the page shows: same rounding and currency, per person, at the prices section', () => {
	assert.deepEqual(fromPriceOffer({ amount: 1750.4, currency: 'usd' }, 'https://site.test/tours/x#prices'), {
		'@type': 'Offer',
		price: 1750,
		priceCurrency: 'USD',
		url: 'https://site.test/tours/x#prices',
		priceSpecification: { '@type': 'UnitPriceSpecification', price: 1750, minPrice: 1750, priceCurrency: 'USD', unitText: 'person' }
	});
	assert.equal(fromPriceOffer({ amount: 2999.5, currency: 'USD' }, '#')?.price, 3000);
	for (const from of [null, undefined, { amount: 0, currency: 'USD' }, { amount: Number.NaN, currency: 'USD' }, { amount: 1200, currency: '' }, { amount: 1200, currency: 'dollars' }])
		assert.equal(fromPriceOffer(from, '#'), null);

	const seo = tourSeo(tour(), 'https://site.test', '/x.jpg', { from: { amount: 1850, currency: 'USD' } });
	const trip = byType(seo, 'TouristTrip')!;
	assert.equal(trip.offers['@type'], 'Offer');
	assert.equal(trip.offers.price, 1850);
	assert.equal(trip.offers.url, 'https://site.test/tours/classic-northern-safari#prices');
	assert.equal(byType(tourSeo(tour(), 'https://site.test', '/x.jpg', { from: null }), 'TouristTrip')!.offers, undefined);
});

test('itinerary stops are the days the page lists, in order, each place a TouristDestination by name', () => {
	const seo = tourSeo(
		tour({ itinerary_days: [{ id: 'b', day_number: 2, title: 'Serengeti', summary: '<p>Full &amp; long day</p>' }, { id: 'a', day_number: 1, title: 'Arrive', destination: { id: 'x', name: ' Arusha ', slug: 'arusha', latitude: -3.37, longitude: 36.69 } }] }),
		'https://site.test',
		'/x.jpg'
	);
	const list = byType(seo, 'TouristTrip')!.itinerary;
	assert.equal(list.numberOfItems, 2);
	assert.deepEqual(list.itemListElement.map((item: { name: string }) => item.name), ['Day 1: Arrive', 'Day 2: Serengeti']);
	// Without published destinations the page shows the place's name only, so no url, @id or coordinates.
	assert.deepEqual(list.itemListElement[0].item, { '@type': 'TouristDestination', name: 'Arusha' });
	assert.equal(list.itemListElement[0].description, undefined);
	assert.equal(list.itemListElement[1].description, 'Full & long day');
	assert.equal(list.itemListElement[1].item, undefined);
	assert.equal(itinerarySchema([]), null);
	assert.equal(itinerarySchema([{ id: 'c', day_number: 3, title: '  ' }])?.itemListElement[0].name, 'Day 3');
});

test('an itinerary place the page links to its guide carries the guide address', () => {
	const days = [
		{ id: 'a', day_number: 1, title: 'Arrive', destination: { id: 'x', name: 'Arusha', slug: 'old-arusha' } },
		{ id: 'b', day_number: 2, title: 'Tarangire', destination: { id: 'draft', name: 'Tarangire', slug: 'tarangire' } }
	];
	const seo = tourSeo(tour({ itinerary_days: days }), 'https://site.test/fr', '/x.jpg', { destinations: [{ id: 'x', slug: 'arusha' }, { id: 'y', slug: 'tarangire' }] });
	const list = byType(seo, 'TouristTrip')!.itinerary;
	assert.deepEqual(list.itemListElement[0].item, { '@type': 'TouristDestination', name: 'Arusha', url: 'https://site.test/fr/destinations/arusha' });
	// Not a published destination (matched by id): a name only.
	assert.deepEqual(list.itemListElement[1].item, { '@type': 'TouristDestination', name: 'Tarangire' });
	assert.deepEqual(itinerarySchema(days, { origin: 'https://site.test', destinations: [] })?.itemListElement[0].item, { '@type': 'TouristDestination', name: 'Arusha' });
});

test('the WebPage carries the CMS modified time and points to the trip and the company', () => {
	const seo = tourSeo(tour({ updated_at: '2026-11-19T14:30:24.173367+00:00' }), 'https://site.test', '/x.jpg');
	const trip = byType(seo, 'TouristTrip')!;
	const page = byType(seo, 'WebPage')!;
	assert.equal(trip['@id'], 'https://site.test/tours/classic-northern-safari#trip');
	assert.deepEqual(trip.provider, { '@id': 'https://site.test/#organization' });
	assert.equal(page['@id'], 'https://site.test/tours/classic-northern-safari#page');
	assert.equal(page.dateModified, '2026-11-19T14:30:24.173Z');
	assert.deepEqual(page.about, { '@id': trip['@id'] });
	assert.deepEqual(page.publisher, { '@id': 'https://site.test/#organization' });
	assert.equal(byType(tourSeo(tour({ updated_at: 'not a date' }), 'https://site.test', '/x.jpg'), 'WebPage')!.dateModified, undefined);
	assert.equal(isoTimestamp(null), '');
});

test('FAQPage lists only the answered questions the page shows, in its order', () => {
	const faqs = [
		{ id: '1', question: 'When is the best time?', answer: '<p>June to October.</p>' },
		{ id: '2', question: 'Unanswered?', answer: '  ' },
		{ id: '3', question: 'Is it private?', answer: 'Yes, always.' }
	];
	const faq = byType(tourSeo(tour(), 'https://site.test', '/x.jpg', { faqs }), 'FAQPage')!;
	assert.equal(faq['@id'], 'https://site.test/tours/classic-northern-safari#faq');
	assert.deepEqual(faq.mainEntity.map((q: { name: string }) => q.name), ['When is the best time?', 'Is it private?']);
	assert.equal(faq.mainEntity[0].acceptedAnswer.text, 'June to October.');
	assert.equal(byType(tourSeo(tour(), 'https://site.test', '/x.jpg', { faqs: [] }), 'FAQPage'), undefined);
});

test('JSON-LD has no ratings, no empty values and cannot close its script tag', () => {
	const seo = tourSeo(
		tour({ title: 'Evil </script><script>alert(1)</script>', itinerary_days: [{ id: 'a', day_number: 1, title: 'Arrive' }] }),
		'https://site.test',
		'/x.jpg',
		{ from: { amount: 1280, currency: 'USD' }, faqs: [{ question: 'Q?', answer: 'A.' }] }
	);
	assert.equal(seo.jsonLd.length, 3);
	for (const node of seo.jsonLd) {
		const text = jsonLdText(node);
		assert.ok(!text.includes('<'));
		assert.ok(!/rating|review/i.test(text), text);
		assert.ok(!/"(?:undefined|null)"|:null|:""|:\[\]|:\{\}/.test(text), text);
		assert.equal(JSON.parse(text)['@context'], 'https://schema.org');
	}
});

test('clip cuts long text on a word boundary', () => {
	assert.equal(clip('short'), 'short');
	const text = 'word '.repeat(60).trim();
	const clipped = clip(text);
	assert.ok(clipped.length <= 160);
	assert.ok(clipped.endsWith('word…'));
});
