import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLlmsFullTxt, buildLlmsTxt, priceText, shortText, type LlmsLists } from './llms';
import { siteInfo } from './site-info';

const ORIGIN = 'https://www.key2africasafaris.com';
const SERENGETI = { id: 'd-serengeti', name: 'Serengeti National Park', slug: 'serengeti-national-park' };
const NGORONGORO = { id: 'd-ngorongoro', name: 'Ngorongoro Crater', slug: 'ngorongoro-crater' };
const MARA = { id: 'd-mara', name: 'Masai Mara', slug: 'masai-mara', country: 'Kenya' };
const route = (...places: { id: string; name: string; slug: string; country?: string }[]) =>
	places.map((place, i) => ({ destination_id: place.id, sort_order: i, is_primary: i === 0, destinations: place }));
const tour = (n: number, extra: Record<string, unknown> = {}) => ({
	id: `t${n}`,
	slug: `safari-${n}`,
	title: `Safari ${n}`,
	duration_days: 3,
	duration_nights: 2,
	currency: 'USD',
	category_id: 'style-mig',
	tour_categories: { name: 'Migration safaris', slug: 'migration' },
	tour_destinations: route(SERENGETI, NGORONGORO),
	short_description: `<p>Three days in the <strong>Serengeti</strong> &amp; Ngorongoro, number ${n}.</p>`,
	...extra
});

const lists: LlmsLists = {
	tours: [
		tour(1, { price_from: 1890, is_featured: true, start_location: 'arusha', end_location: 'Arusha, Tanzania' }),
		tour(2, { pricing_summary: { styles: ['midrange'], from: 2450, currency: 'USD' } }),
		tour(3, { price_from: 2100, currency: 'EUR' }),
		tour(4, { duration_days: 8, duration_nights: 7, category_id: 'style-beach', tour_categories: { name: 'Beach', slug: 'beach' }, tour_destinations: route(MARA), price_from: null }),
		tour(1)
	],
	destinations: [
		{ ...SERENGETI, country: 'Tanzania', region: 'Northern circuit', short_description: 'The <em>endless</em> plains.' },
		{ ...NGORONGORO, country: 'Tanzania', short_description: null },
		{ ...MARA, short_description: 'Kenya’s reserve.' }
	],
	stays: [
		{ slug: 'kubu-kubu', name: 'Kubu Kubu Tented Lodge', short_description: 'A camp [central] in the park.' },
		{ slug: 'hidden', name: 'Hidden camp', indexable: false, short_description: 'Not listed.' }
	],
	categories: [
		{ slug: 'safari-planning', name: 'Safari planning', description: 'How to plan.' },
		{ slug: 'empty', name: 'Empty topic' }
	],
	posts: [{ slug: 'best-time', title: 'Best time to visit', excerpt: 'When the herds move.', blog_categories: { slug: 'safari-planning' } }],
	styles: [
		{ id: 'style-mig', slug: 'migration', name: 'Migration safaris', description: '<p>Follow the herds</p>' },
		{ id: 'style-beach', slug: 'beach', name: 'Beach' }
	]
};

const txt = buildLlmsTxt(ORIGIN, lists);
const full = buildLlmsFullTxt(ORIGIN, lists);

test('llms.txt opens with the brand, its own description and the price note', () => {
	const lines = txt.split('\n');
	assert.equal(lines[0], `# ${siteInfo.brand}`);
	assert.equal(lines[2], `> ${siteInfo.about}`);
	assert.match(txt, /"from" prices per person, not quotes/);
	assert.match(txt, /\[contact page\]\(https:\/\/www\.key2africasafaris\.com\/contact\)/);
	assert.match(txt, /\[llms-full\.txt\]\(https:\/\/www\.key2africasafaris\.com\/llms-full\.txt\)/);
});

test('llms.txt lists the sitemap pages, with the records’ own descriptions', () => {
	assert.match(txt, /^- \[All safaris\]\(https:\/\/www\.key2africasafaris\.com\/tours\)$/m);
	assert.match(txt, /^- \[Safari 1\]\(https:\/\/www\.key2africasafaris\.com\/tours\/safari-1\): Three days in the Serengeti & Ngorongoro, number 1\.$/m);
	assert.equal(txt.match(/\/tours\/safari-1\)/g)?.length, 1, 'a tour listed twice by the API appears once');
	// A style, length or place needs three safaris, as in the sitemap.
	assert.match(txt, /^- \[Migration safaris\]\(https:\/\/www\.key2africasafaris\.com\/safaris\/migration\): Follow the herds\. 3 safaris, from US\$1,890 per person$/m);
	assert.doesNotMatch(txt, /\/safaris\/beach/);
	assert.match(txt, /^- \[3-Day Safaris\]\(https:\/\/www\.key2africasafaris\.com\/safaris\/3-days\): 3 safaris, from US\$1,890 per person$/m);
	assert.doesNotMatch(txt, /\/safaris\/8-days/);
	assert.match(txt, /\(https:\/\/www\.key2africasafaris\.com\/destinations\/serengeti-national-park\/safaris\): 3 safaris/);
	assert.doesNotMatch(txt, /masai-mara\/safaris/);
	assert.match(txt, /^- \[Ngorongoro Crater\]\(https:\/\/www\.key2africasafaris\.com\/destinations\/ngorongoro-crater\)$/m);
	assert.match(txt, /^- \[Tanzania\]\(https:\/\/www\.key2africasafaris\.com\/destinations\/tanzania\): 2 destination guides$/m);
	assert.match(txt, /^- \[Kenya\]\(.*\/destinations\/kenya\): 1 destination guide$/m);
	// Hidden stays and topics without an article are not pages.
	assert.match(txt, /\/stays\/kubu-kubu\): A camp \[central\] in the park\./);
	assert.doesNotMatch(txt, /\/stays\/hidden|\/blog\/empty/);
	assert.match(txt, /^- \[Best time to visit\]\(https:\/\/www\.key2africasafaris\.com\/blog\/safari-planning\/best-time\): When the herds move\.$/m);
	assert.match(txt, /## Planning\n\n- \[Safari guide\]\(.*\/safari-guide\)\n- \[Plan my trip\]\(.*\/plan-my-trip\)\n- \[About us\]\(.*\/about\)\n- \[Contact\]\(.*\/contact\)\n$/);
	assert.doesNotMatch(txt, /<|&amp;|undefined|null/);
});

test('section order and featured safaris first', () => {
	const headings = txt.match(/^## .+$/gm);
	assert.deepEqual(headings, ['## Safaris', '## Safari styles', '## Safari lengths', '## Places', '## Countries', '## Stays', '## Travel journal', '## Planning']);
	assert.ok(txt.indexOf('/tours/safari-1)') < txt.indexOf('/tours/safari-2)'));
});

test('an empty catalogue still answers with the header and fixed pages', () => {
	const empty = buildLlmsTxt(ORIGIN, { tours: [], destinations: [], stays: [], categories: [], posts: [], styles: [] });
	assert.deepEqual(empty.match(/^## .+$/gm), ['## Safaris', '## Places', '## Stays', '## Travel journal', '## Planning']);
});

test('llms-full.txt: every safari with route, length, style and price; every destination', () => {
	assert.match(full, /### Safari 1\n\nURL: https:\/\/www\.key2africasafaris\.com\/tours\/safari-1\nLength: 3 days, 2 nights\nRoute: Serengeti National Park → Ngorongoro Crater\nStarts: Arusha\nEnds: Arusha\nCountry: Tanzania\nStyle: Migration safaris\nPrice: from US\$1,890 per person\n\nThree days in the Serengeti & Ngorongoro, number 1\.\n/);
	assert.match(full, /### Safari 2\n[\s\S]*?Price: from US\$2,450 per person/);
	// A euro price is never shown as dollars.
	assert.match(full, /### Safari 3\n[\s\S]*?Price: from EUR 2,100 per person/);
	assert.match(full, /### Safari 4\n[\s\S]*?Country: Kenya\nStyle: Beach\nPrice: Price on request/);
	assert.match(full, /### Serengeti National Park\n\nURL: .*\/destinations\/serengeti-national-park\nCountry: Tanzania\nRegion: Northern circuit\nSafaris: 3 \(https:\/\/www\.key2africasafaris\.com\/destinations\/serengeti-national-park\/safaris\)\n\nThe endless plains\./);
	assert.match(full, /### Masai Mara\n\nURL: .*\nCountry: Kenya\nSafaris: 1\n\nKenya’s reserve\./);
	assert.equal(full.match(/^### Safari 1$/gm)?.length, 1);
	assert.doesNotMatch(full, /<|&amp;|undefined|null/);
});

test('price text and short text', () => {
	assert.equal(priceText({ price_from: '950', currency: '' }), 'from US$950 per person');
	assert.equal(priceText({ price_from: 0, currency: 'USD' }), 'Price on request');
	assert.equal(priceText({ pricing_summary: { styles: [], from: null, currency: null }, price_from: 1200, currency: 'TZS' }), 'from TZS 1,200 per person');
	assert.equal(shortText('word '.repeat(100), 30), 'word word word word word word…');
	assert.equal(shortText('<p>Short.</p>'), 'Short.');
});

