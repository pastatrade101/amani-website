import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsonLdText } from './seo.js';
import { STAY_AMENITIES_SHOWN, stayAddress, stayAmenityNames, stayGuidePlace, stayLodgingSchema, stayPageCopy, stayPriceRange, staySeo, stayShownPhotos, visibleText } from './stay-seo.js';
import type { StayDetail } from './types/api.js';

const stay = (overrides: Partial<StayDetail> = {}): StayDetail => ({ id: 's1', name: 'Kuro Camp', slug: 'kuro-camp', ...overrides });
const ORIGIN = 'https://site.test';

test('title prefers the meta title and the description is plain text', () => {
	assert.equal(staySeo(stay({ meta_title: 'Kuro Tarangire' }), ORIGIN).title, 'Kuro Tarangire | Key2africa');
	const seo = staySeo(stay({ short_description: '<p>Tents by the <strong>river</strong> .</p>' }), ORIGIN);
	assert.equal(seo.description, 'Tents by the river.');
	assert.equal(seo.canonical, 'https://site.test/stays/kuro-camp');
});

test('a stay without copy gets a factual meta description, but no JSON-LD description', () => {
	const seo = staySeo(stay({ lodge_type: 'TENTED_CAMP', park_area: 'Tarangire', country: 'Tanzania' }), ORIGIN);
	assert.match(seo.description, /^Tented camp in Tarangire, Tanzania\./);
	assert.equal(seo.jsonLd[0].description, undefined);
});

test('the share image is the property’s own photo or nothing', () => {
	assert.equal(staySeo(stay(), ORIGIN).image, '');
	assert.equal(staySeo(stay({ images: [{ id: 'a', image_url: 'https://cdn.example/a.jpg', is_cover: true }] }), ORIGIN).image, 'https://cdn.example/a.jpg');
	assert.equal(staySeo(stay({ social_image_url: 'https://cdn.example/og.jpg', hero_image_url: 'https://cdn.example/hero.jpg' }), ORIGIN).image, 'https://cdn.example/og.jpg');
	assert.equal(staySeo(stay({ social_image_url: 'javascript:alert(1)' }), ORIGIN).image, '');
});

test('breadcrumbs follow the hero trail, the place step to its guide; Home is added by <Seo>', () => {
	const seo = staySeo(stay({ destination: { id: 'd1', name: 'Tarangire National Park', slug: 'tarangire' } }), ORIGIN);
	assert.deepEqual(seo.breadcrumbs, [
		{ name: 'Stays', path: '/stays' },
		{ name: 'Tarangire National Park', path: '/destinations/tarangire' },
		{ name: 'Kuro Camp', path: '/stays/kuro-camp' }
	]);
	// An unpublished destination (explicit null) is not in the trail, even when listed.
	const hidden = stay({ destination: null, destination_id: 'd1', destinations: { name: 'Hidden', slug: 'hidden' } });
	assert.deepEqual(staySeo(hidden, ORIGIN, [{ id: 'd1', slug: 'hidden' }]).breadcrumbs.map((crumb) => crumb.name), ['Stays', 'Kuro Camp']);
	// A destination without a slug has no guide to link.
	assert.equal(staySeo(stay({ destination: { id: 'd1', name: 'No slug', slug: '' } }), ORIGIN).breadcrumbs.length, 2);
	// Older payloads only have the list join: linked only when the place is published.
	const older = stay({ destination_id: 'd2', destinations: { name: 'Serengeti', slug: 'old-slug' } });
	assert.equal(staySeo(older, ORIGIN, [{ id: 'd2', slug: 'serengeti' }]).breadcrumbs[1].path, '/destinations/serengeti');
	assert.deepEqual(staySeo(older, ORIGIN).breadcrumbs.map((crumb) => crumb.name), ['Stays', 'Kuro Camp']);
	assert.deepEqual(staySeo(older, ORIGIN, [{ id: 'd3', slug: 'ruaha' }]).breadcrumbs.map((crumb) => crumb.name), ['Stays', 'Kuro Camp']);
});

test('the guide place is the API’s published destination, or a listed published one', () => {
	assert.deepEqual(stayGuidePlace({ destination: { id: 'd1', name: ' Ngorongoro Crater ', slug: 'ngorongoro crater' } }), { id: 'd1', name: 'Ngorongoro Crater', href: '/destinations/ngorongoro%20crater' });
	assert.equal(stayGuidePlace({ destination: null, destination_id: 'd1', destinations: { name: 'Hidden', slug: 'hidden' } }, [{ id: 'd1', slug: 'hidden' }]), null);
	assert.equal(stayGuidePlace({}), null);
	assert.equal(stayGuidePlace({ destination_id: 'd2', destinations: null }, [{ id: 'd2', slug: 'serengeti' }]), null);
});

test('a bare stay is a LodgingBusiness with only its name and address', () => {
	const lodging = stayLodgingSchema(stay({ country: 'Tanzania' }), ORIGIN);
	assert.deepEqual(lodging, {
		'@context': 'https://schema.org',
		'@type': 'LodgingBusiness',
		'@id': 'https://site.test/stays/kuro-camp#lodging',
		name: 'Kuro Camp',
		url: 'https://site.test/stays/kuro-camp',
		address: { '@type': 'PostalAddress', addressCountry: 'Tanzania' }
	});
	assert.equal(stayLodgingSchema(stay(), ORIGIN).address, undefined);
});

test('the address names only what the location line and tile show', () => {
	// Park area shown: the region is not on the page, so it stays out.
	assert.deepEqual(stayAddress({ park_area: 'Central Serengeti', region: 'Mara', country: 'Tanzania' }), { '@type': 'PostalAddress', addressLocality: 'Central Serengeti', addressCountry: 'Tanzania' });
	// No park area: the "Location" tile shows the region.
	assert.deepEqual(stayAddress({ park_area: null, region: 'Arusha', country: 'Tanzania' }), { '@type': 'PostalAddress', addressRegion: 'Arusha', addressCountry: 'Tanzania' });
	// A part that only repeats the country is dropped.
	assert.deepEqual(stayAddress({ park_area: 'tanzania', region: '', country: 'Tanzania' }), { '@type': 'PostalAddress', addressCountry: 'Tanzania' });
	assert.equal(stayAddress({ park_area: ' ', region: null, country: null }), null);
});

test('geo and the map link come only from the record’s own coordinates', () => {
	const lodging = stayLodgingSchema(stay({ latitude: '-3.129444', longitude: 35.411111 }), ORIGIN);
	assert.deepEqual(lodging.geo, { '@type': 'GeoCoordinates', latitude: -3.129444, longitude: 35.411111 });
	assert.equal(lodging.hasMap, 'https://www.google.com/maps?q=-3.129444,35.411111');
	for (const coordinates of [{}, { latitude: 0, longitude: 0 }, { latitude: '', longitude: 35 }, { latitude: 95, longitude: 35 }]) {
		const none = stayLodgingSchema(stay(coordinates), ORIGIN);
		assert.equal(none.geo, undefined);
		assert.equal(none.hasMap, undefined);
	}
});

test('images are the page’s own photos, absolute and at most six', () => {
	const images = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, image_url: `https://cdn.example/${i}.jpg`, sort_order: i }));
	const lodging = stayLodgingSchema(stay({ images, hero_image_url: '/media/hero.jpg' }), ORIGIN);
	assert.deepEqual(lodging.image, ['https://site.test/media/hero.jpg', ...images.slice(0, 5).map((image) => image.image_url)]);
	assert.equal(stayLodgingSchema(stay({ hero_image_url: 'javascript:alert(1)' }), ORIGIN).image, undefined);
});

test('with two photos the second counts only when the "Why we recommend it" band shows it', () => {
	const images = [
		{ id: 'a', image_url: 'https://cdn.example/a.jpg', sort_order: 0 },
		{ id: 'b', image_url: 'https://cdn.example/b.jpg', sort_order: 1 }
	];
	assert.deepEqual(stayShownPhotos(stay({ images })), ['https://cdn.example/a.jpg']);
	assert.deepEqual(stayShownPhotos(stay({ images, why_we_recommend: '<p> </p>' })), ['https://cdn.example/a.jpg']);
	assert.deepEqual(stayShownPhotos(stay({ images, why_we_recommend: '<p>Great guides.</p>' })), ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']);
	assert.equal(stayShownPhotos(stay({ images: [...images, { id: 'c', image_url: 'https://cdn.example/c.jpg', sort_order: 2 }] })).length, 3);
	assert.deepEqual(stayShownPhotos(stay()), []);
});

test('amenities are the listed ones in page order, each once', () => {
	const amenities = [
		{ id: 'a', name: 'Wi-Fi', sort_order: 2 },
		{ id: 'b', name: ' Pool ', sort_order: 1 },
		{ id: 'c', name: '  ', sort_order: 0 },
		{ id: 'd', name: 'wi-fi', sort_order: 3 }
	];
	assert.deepEqual(stayAmenityNames({ amenities }), ['Pool', 'Wi-Fi']);
	assert.deepEqual(stayLodgingSchema(stay({ amenities }), ORIGIN).amenityFeature, [
		{ '@type': 'LocationFeatureSpecification', name: 'Pool', value: true },
		{ '@type': 'LocationFeatureSpecification', name: 'Wi-Fi', value: true }
	]);
	assert.equal(stayLodgingSchema(stay({ amenities: [] }), ORIGIN).amenityFeature, undefined);
});

test('amenities behind "Show all" are not marked up', () => {
	const amenities = Array.from({ length: 14 }, (_, i) => ({ id: `a${i}`, name: `Amenity ${i + 1}`, sort_order: i }));
	const names = stayAmenityNames({ amenities });
	assert.equal(names.length, STAY_AMENITIES_SHOWN);
	assert.equal(names.at(-1), 'Amenity 12');
});

test('the audience is the "Perfect for" list', () => {
	assert.deepEqual(stayLodgingSchema(stay({ best_for: ['COUPLES', 'HONEYMOON', 'couples'] }), ORIGIN).audience, [
		{ '@type': 'Audience', audienceType: 'Couples' },
		{ '@type': 'Audience', audienceType: 'Honeymooners' }
	]);
	assert.equal(stayLodgingSchema(stay({ best_for: [] }), ORIGIN).audience, undefined);
});

test('containedInPlace points at the destination page the stay links to', () => {
	const lodging = stayLodgingSchema(stay({ destination: { id: 'd1', name: 'Ngorongoro Crater', slug: 'ngorongoro-crater' } }), ORIGIN);
	assert.deepEqual(lodging.containedInPlace, { '@type': 'Place', '@id': 'https://site.test/destinations/ngorongoro-crater#place', name: 'Ngorongoro Crater', url: 'https://site.test/destinations/ngorongoro-crater' });
	assert.equal(stayLodgingSchema(stay({ destination: null }), ORIGIN).containedInPlace, undefined);
	assert.equal(stayLodgingSchema(stay({ destination: { id: 'd1', name: 'No slug', slug: '' } }), ORIGIN).containedInPlace, undefined);
});

test('a price range only when the page shows the nightly rate, never converted', () => {
	assert.equal(stayPriceRange({ show_rates_publicly: true, price_per_night_from: '450', currency: 'USD' }), 'From $450 per night');
	assert.equal(stayPriceRange({ show_rates_publicly: true, price_per_night_from: 449.6, currency: null }), 'From $450 per night');
	assert.equal(stayPriceRange({ show_rates_publicly: false, price_per_night_from: 450, currency: 'USD' }), '');
	assert.equal(stayPriceRange({ show_rates_publicly: null, price_per_night_from: 450, currency: 'USD' }), '');
	assert.equal(stayPriceRange({ show_rates_publicly: true, price_per_night_from: 0, currency: 'USD' }), '');
	assert.equal(stayLodgingSchema(stay({ show_rates_publicly: true, price_per_night_from: 450, currency: 'USD' }), ORIGIN).priceRange, 'From $450 per night');
	assert.equal(stayLodgingSchema(stay({ price_per_night_from: 450 }), ORIGIN).priceRange, undefined);
});

test('the JSON-LD description is the page’s own copy, never the meta description', () => {
	assert.equal(stayPageCopy({ short_description: 'Tents by the river.', description: '<p>A long story.</p>' }), 'Tents by the river.');
	// The page skips a lead that the story already opens with, so the story is used.
	assert.equal(stayPageCopy({ short_description: 'Tents by the river.', description: '<p>Tents by the river. And more.</p>' }), 'Tents by the river. And more.');
	assert.equal(stayPageCopy({ short_description: '', description: '<h2>Overview</h2><p>On the <strong>Wi</strong>-Fi &amp; grid.</p><script>x()</script>' }), 'Overview On the Wi-Fi & grid.');
	const lodging = stayLodgingSchema(stay({ meta_description: 'Not on the page', short_description: 'On the page.' }), ORIGIN);
	assert.equal(lodging.description, 'On the page.');
	assert.ok(String(stayLodgingSchema(stay({ description: `<p>${'Word '.repeat(100)}</p>` }), ORIGIN).description).length <= 300);
});

test('visibleText decodes entities and keeps inline words together', () => {
	assert.equal(visibleText('<p>Lion&rsquo;s <em>den</em>&nbsp;&#8211; 5 &lt; 6</p><p>Next</p>'), 'Lion’s den – 5 < 6 Next');
});

test('never a rating, review, star rating, phone or email, and the script tag cannot be closed', () => {
	const evil = stay({
		name: 'Evil </script><script>alert(1)</script>',
		country: 'Tanzania',
		accommodation_level: 'LUXURY',
		short_description: '</script><b>x</b>',
		destination: { id: 'd1', name: 'Tarangire National Park', slug: 'tarangire' }
	});
	const [lodging] = staySeo(evil, ORIGIN).jsonLd;
	for (const key of ['aggregateRating', 'review', 'starRating', 'telephone', 'email']) assert.equal((lodging as Record<string, unknown>)[key], undefined);
	const text = jsonLdText(lodging);
	assert.ok(!text.includes('<'));
	assert.equal(JSON.parse(text).name, 'Evil </script><script>alert(1)</script>');
	assert.ok(!/undefined|null/.test(text));
});

test('a stay hidden from search engines says so', () => {
	assert.equal(staySeo(stay({ indexable: false }), ORIGIN).noindex, true);
	assert.equal(staySeo(stay(), ORIGIN).noindex, false);
});
