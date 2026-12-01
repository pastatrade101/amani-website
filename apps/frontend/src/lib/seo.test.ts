import assert from 'node:assert/strict';
import { test } from 'node:test';
import { absoluteUrl, breadcrumbSchema, clampDescription, fitTitle, jsonLdText, organizationSchema, shareImageUrl, shareTitle, withoutBrand } from './seo.ts';

test('fitTitle keeps the company name when it fits, then the short brand, then the name alone', () => {
	assert.equal(fitTitle('About us'), 'About us | Key2africa Tours and Safaris ltd');
	assert.equal(fitTitle('Safari tours & itineraries | Key2africa Tours and Safaris ltd'), 'Safari tours & itineraries | Key2africa');
	const long = '5-day Tarangire, Serengeti and Ngorongoro Crater safari';
	assert.equal(fitTitle(long), long);
	for (const t of ['Safari lodges & camps in Tanzania | Key2africa Tours and Safaris ltd', '7-day private Tanzania luxury safari | Key2africa'])
		assert.ok(fitTitle(t).length <= 60, fitTitle(t));
});

test('old brand endings from the CMS are removed before the suffix is added', () => {
	assert.equal(withoutBrand('Materuni Waterfalls Coffee Tour | Key 2 Africa Safaris'), 'Materuni Waterfalls Coffee Tour');
	assert.equal(withoutBrand('Short safari guide - Key 2 Africa Safaris'), 'Short safari guide');
	assert.equal(withoutBrand('Serengeti | Key2africa'), 'Serengeti');
	assert.equal(withoutBrand('7-Day Kenya & Tanzania Safari | Key2Africa Safaris | Key2africa'), '7-Day Kenya & Tanzania Safari');
	assert.equal(shareTitle('Serengeti | Key2africa'), 'Serengeti | Key2africa Tours and Safaris ltd');
	assert.equal(fitTitle(''), 'Key2africa Tours and Safaris ltd');
});

test('clampDescription cuts on a sentence when it keeps most of the text, else on a word', () => {
	const short = 'A short description.';
	assert.equal(clampDescription(short), short);
	const sentences = `${'Plan a private safari in Tanzania with local guides who know the parks well. '.repeat(2)}More text follows here and goes on.`;
	const a = clampDescription(sentences);
	assert.ok(a.length <= 160 && a.endsWith('.'), a);
	const words = 'word '.repeat(60);
	const b = clampDescription(words);
	assert.ok(b.length <= 160 && b.endsWith('…') && !b.includes('wor…'), b);
	assert.equal(clampDescription('  spaced \n out  '), 'spaced out');
});

test('an abbreviation such as "Mt." is not taken for the end of a sentence', () => {
	const text = 'Climb with local guides who know every route and camp well, then see sunrise from Uhuru Peak, the summit of Mt. Kilimanjaro at 5,895 metres above the plains below.';
	const out = clampDescription(text);
	assert.ok(out.length <= 160 && !out.endsWith('Mt.'), out);
	const initials = `${'A long and careful safari through the northern parks. '.repeat(2)}Guided by J. Mollel and friends for many seasons now.`;
	assert.ok(!clampDescription(initials).endsWith(' J.'), clampDescription(initials));
});

test('absolute, protocol-relative and data image URLs are handled', () => {
	const origin = 'https://www.key2africasafaris.com';
	assert.equal(absoluteUrl(origin, '//cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
	assert.equal(absoluteUrl(origin, '/images/a.jpg'), `${origin}/images/a.jpg`);
	assert.equal(shareImageUrl(origin, 'data:image/png;base64,AAAA'), '');
	assert.equal(shareImageUrl(origin, '//cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
	assert.equal(shareImageUrl(origin, null), '');
});

test('JSON-LD text never contains a raw "<"', () => {
	assert.equal(jsonLdText({ name: '</script><b>' }).includes('<'), false);
});

test('breadcrumbs start at Home with absolute URLs', () => {
	const b = breadcrumbSchema('https://www.key2africasafaris.com/', [{ name: 'Tours', path: '/tours' }]);
	assert.deepEqual(
		b.itemListElement.map((i) => [i.position, i.name, i.item]),
		[
			[1, 'Home', 'https://www.key2africasafaris.com/'],
			[2, 'Tours', 'https://www.key2africasafaris.com/tours']
		]
	);
});

test('the organization carries only published details', () => {
	const bare = organizationSchema('https://www.key2africasafaris.com');
	assert.equal(bare['@id'], 'https://www.key2africasafaris.com/#organization');
	assert.equal('email' in bare || 'sameAs' in bare || 'aggregateRating' in bare || 'areaServed' in bare, false);
	const served = organizationSchema('https://www.key2africasafaris.com', { areaServed: ['Tanzania', 'Kenya', 'Tanzania', ' '] });
	assert.deepEqual(served.areaServed?.map((c) => c.name), ['Tanzania', 'Kenya']);
	const full = organizationSchema('https://www.key2africasafaris.com', { email: 'a@b.co', sameAs: ['https://instagram.com/x', 'http://insecure', 'https://instagram.com/x'], locality: 'Arusha' });
	assert.deepEqual(full.sameAs, ['https://instagram.com/x']);
	assert.equal(full.address?.addressLocality, 'Arusha');
});
