import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autolinkHtml, autolinkTargets, createPageLinker, placeAliases, styleAliases, type AutolinkSource } from './autolink';
import type { CatalogueCounts } from './safari-collections';
import { sanitizeRichText } from './tour-html';

const place = (name: string, slug: string) => ({ id: slug, name, slug });
const counts = (styles: Record<string, number>): CatalogueCounts => ({ styles, lengths: [], places: {} });

const source: AutolinkSource = {
	destinations: [
		place('Serengeti National Park', 'serengeti'),
		place('Northern Serengeti (Kogatende)', 'northern-serengeti'),
		place('Ngorongoro Crater', 'ngorongoro-crater'),
		place('Arusha', 'arusha'),
		place('Mount Kilimanjaro', 'kilimanjaro'),
		place('Maasai Mara National Reserve', 'maasai-mara'),
		place('Lake Manyara National Park', 'lake-manyara'),
		place('Zanzibar', 'zanzibar')
	],
	categories: [
		{ id: 'family', name: 'Family Safaris', slug: 'family-safaris' },
		{ id: 'honeymoon', name: 'Honeymoon Safaris', slug: 'honeymoon-safaris' },
		{ id: 'luxury', name: 'Luxury', slug: 'luxury' },
		{ id: 'draft', name: 'Walking Safaris', slug: null }
	],
	counts: counts({ family: 3, honeymoon: 2, luxury: 9, draft: 5 }),
	selfPath: '/tours/some-safari'
};
const targets = autolinkTargets(source);
const link = (html: string, used = new Set<string>(), selfPath = '/tours/some-safari') => autolinkHtml(html, targets, used, selfPath);

test('place names: suffixes, halves, Mount and the Masai spelling; towns stay whole', () => {
	assert.deepEqual(placeAliases('Serengeti National Park'), ['Serengeti National Park', 'Serengeti']);
	assert.deepEqual(placeAliases('Northern Serengeti (Kogatende)'), ['Northern Serengeti (Kogatende)', 'Northern Serengeti', 'Kogatende']);
	assert.deepEqual(placeAliases('Mount Kilimanjaro'), ['Mount Kilimanjaro', 'Mt Kilimanjaro', 'Mt. Kilimanjaro', 'Kilimanjaro']);
	assert.deepEqual(placeAliases('Mount Meru'), ['Mount Meru', 'Mt Meru', 'Mt. Meru']);
	assert.deepEqual(placeAliases('Maasai Mara National Reserve'), ['Maasai Mara National Reserve', 'Maasai Mara', 'Masai Mara National Reserve', 'Masai Mara']);
	assert.deepEqual(placeAliases('Ngorongoro Conservation Area'), ['Ngorongoro Conservation Area', 'Ngorongoro']);
	assert.deepEqual(placeAliases('Selous Game Reserve'), ['Selous Game Reserve', 'Selous']);
	// Too short once shortened, so only the full name.
	assert.deepEqual(placeAliases('Gol National Park'), ['Gol National Park']);
	for (const town of ['Arusha', 'Karatu', 'Nairobi', 'Ngorongoro Crater', 'Stone Town']) assert.deepEqual(placeAliases(town), [town]);
	assert.deepEqual(placeAliases('  '), []);
});

test('style names: the phrase, singular or plural; never one word', () => {
	assert.deepEqual(styleAliases('Family Safaris'), ['Family Safaris', 'Family Safari']);
	assert.deepEqual(styleAliases('Beach Holiday'), ['Beach Holiday', 'Beach Holidays']);
	assert.deepEqual(styleAliases('Primate Journeys'), ['Primate Journeys', 'Primate Journey']);
	assert.deepEqual(styleAliases('Cultural Activities'), ['Cultural Activities', 'Cultural Activity']);
	assert.deepEqual(styleAliases('Bush Lunch'), ['Bush Lunch', 'Bush Lunches']);
	assert.deepEqual(styleAliases('Luxury'), []);
	assert.deepEqual(styleAliases(''), []);
});

test('targets: every published place with a slug; styles only with a slug and three or more safaris', () => {
	assert.deepEqual(
		targets.map((target) => target.href),
		['/destinations/serengeti', '/destinations/northern-serengeti', '/destinations/ngorongoro-crater', '/destinations/arusha', '/destinations/kilimanjaro', '/destinations/maasai-mara', '/destinations/lake-manyara', '/destinations/zanzibar', '/safaris/family-safaris']
	);
	// Without counts (the API is down) no style is linked.
	assert.ok(autolinkTargets({ ...source, counts: null }).every((target) => target.kind === 'place'));
	assert.deepEqual(autolinkTargets({ ...source, destinations: [{ name: 'No slug', slug: '' }], counts: null }), []);
});

test('links the first mention of a place, as a plain link with no rel', () => {
	assert.equal(link('<p>Days in the Serengeti and more Serengeti.</p>'), '<p>Days in the <a href="/destinations/serengeti">Serengeti</a> and more Serengeti.</p>');
	assert.equal(link('<p>Serengeti National Park in June</p>'), '<p><a href="/destinations/serengeti">Serengeti National Park</a> in June</p>');
});

test('place names match case for case and as whole words only', () => {
	assert.equal(link('<p>serengeti and Serengetis and preSerengeti</p>'), '<p>serengeti and Serengetis and preSerengeti</p>');
	assert.equal(link('<p>Zanzibar’s beaches</p>'), '<p><a href="/destinations/zanzibar">Zanzibar</a>’s beaches</p>');
	assert.equal(link('<p>Ngorongoro-Crater</p>'), '<p>Ngorongoro-Crater</p>');
});

test('style names match in any case, singular or plural', () => {
	assert.equal(link('<p>Our family safari runs all year.</p>'), '<p>Our <a href="/safaris/family-safaris">family safari</a> runs all year.</p>');
	assert.equal(link('<p>FAMILY SAFARIS for everyone</p>'), '<p><a href="/safaris/family-safaris">FAMILY SAFARIS</a> for everyone</p>');
	// Below three safaris, without a slug, or a single word: never linked.
	assert.equal(link('<p>Honeymoon safaris, walking safaris and luxury lodges</p>'), '<p>Honeymoon safaris, walking safaris and luxury lodges</p>');
});

test('the longest name wins: Northern Serengeti (Kogatende) links its own page before the park', () => {
	assert.equal(
		link('<p>From the Northern Serengeti we drive south through the Serengeti.</p>'),
		'<p>From the <a href="/destinations/northern-serengeti">Northern Serengeti</a> we drive south through the <a href="/destinations/serengeti">Serengeti</a>.</p>'
	);
	assert.equal(link('<p>Northern Serengeti (Kogatende) in August</p>'), '<p><a href="/destinations/northern-serengeti">Northern Serengeti (Kogatende)</a> in August</p>');
	assert.equal(link('<p>Lake Manyara National Park, then Lake Manyara</p>'), '<p><a href="/destinations/lake-manyara">Lake Manyara National Park</a>, then Lake Manyara</p>');
	// A name passed over (already linked) is passed over whole: its "Serengeti" is not the park.
	const used = new Set(['/destinations/northern-serengeti']);
	assert.equal(link('<p>Northern Serengeti, then Serengeti</p>', used), '<p>Northern Serengeti, then <a href="/destinations/serengeti">Serengeti</a></p>');
});

test('Mount, Mt and the bare mountain name; the Masai spelling', () => {
	assert.equal(link('<p>Climb Mt. Kilimanjaro</p>'), '<p>Climb <a href="/destinations/kilimanjaro">Mt. Kilimanjaro</a></p>');
	assert.equal(link('<p>Views of Kilimanjaro at dawn</p>'), '<p>Views of <a href="/destinations/kilimanjaro">Kilimanjaro</a> at dawn</p>');
	assert.equal(link('<p>The Masai Mara in Kenya</p>'), '<p>The <a href="/destinations/maasai-mara">Masai Mara</a> in Kenya</p>');
});

test('airports, regions, districts and longer proper names are not the place', () => {
	assert.equal(link('<p>Fly into Kilimanjaro International Airport.</p>'), '<p>Fly into Kilimanjaro International Airport.</p>');
	assert.equal(link('<p>Land at Kilimanjaro or Arusha airport.</p>'), '<p>Land at Kilimanjaro or Arusha airport.</p>');
	assert.equal(link('<p>The Arusha region is green.</p>'), '<p>The Arusha region is green.</p>');
	assert.equal(link('<p>Arusha National Park is small.</p>'), '<p>Arusha National Park is small.</p>');
	assert.equal(link('<p>Stay at Ngorongoro Crater Lodge.</p>'), '<p>Stay at Ngorongoro Crater Lodge.</p>');
	assert.equal(link('<p>Relax at Zanzibar Beach Resort.</p>'), '<p>Relax at Zanzibar Beach Resort.</p>');
	assert.equal(link('<p><strong>Arusha</strong> National Park</p>'), '<p><strong>Arusha</strong> National Park</p>');
	// The look-ahead stops at the sentence's end and at a block's end.
	assert.equal(link('<p>We meet in Arusha. The airport is an hour away.</p>'), '<p>We meet in <a href="/destinations/arusha">Arusha</a>. The airport is an hour away.</p>');
	assert.equal(link('<ul><li>Arusha</li><li>Zanzibar</li></ul>'), '<ul><li><a href="/destinations/arusha">Arusha</a></li><li><a href="/destinations/zanzibar">Zanzibar</a></li></ul>');
	// A skipped mention leaves the next one free to be linked.
	assert.equal(link('<p>Kilimanjaro International Airport, an hour from Kilimanjaro itself</p>'), '<p>Kilimanjaro International Airport, an hour from <a href="/destinations/kilimanjaro">Kilimanjaro</a> itself</p>');
});

test('Ngorongoro Crater is linked; Serengeti links to the park', () => {
	assert.equal(link('<p>Descend into the Ngorongoro Crater at dawn.</p>'), '<p>Descend into the <a href="/destinations/ngorongoro-crater">Ngorongoro Crater</a> at dawn.</p>');
	assert.equal(link('<p>The Serengeti, in the north</p>'), '<p>The <a href="/destinations/serengeti">Serengeti</a>, in the north</p>');
});

test('escaped text: entities, ampersands and non-breaking spaces', () => {
	assert.equal(link('<p>Tarangire &amp; Serengeti&nbsp;National Park</p>'), '<p>Tarangire &amp; <a href="/destinations/serengeti">Serengeti&nbsp;National Park</a></p>');
	assert.equal(link('<p>Zanzibar&#39;s old town</p>'), '<p><a href="/destinations/zanzibar">Zanzibar</a>&#39;s old town</p>');
	const ampersand = autolinkTargets({ destinations: [], categories: [{ id: 'b', name: 'Bush & Beach', slug: 'bush-beach' }], counts: counts({ b: 4 }), selfPath: '/' });
	assert.equal(autolinkHtml('<p>A bush &amp; beach trip</p>', ampersand, new Set(), '/'), '<p>A <a href="/safaris/bush-beach">bush &amp; beach</a> trip</p>');
});

test('text only: never inside links, headings or attributes; nested tags are fine', () => {
	assert.equal(link('<p><a href="https://example.com" rel="noopener">Serengeti</a> and Zanzibar</p>'), '<p><a href="https://example.com" rel="noopener">Serengeti</a> and <a href="/destinations/zanzibar">Zanzibar</a></p>');
	assert.equal(link('<h3>Serengeti</h3><p>The Serengeti</p>'), '<h3>Serengeti</h3><p>The <a href="/destinations/serengeti">Serengeti</a></p>');
	assert.equal(link('<h2>Arusha <em>first</em></h2>'), '<h2>Arusha <em>first</em></h2>');
	assert.equal(link('<a href="https://x.example" title="Serengeti">Read</a>'), '<a href="https://x.example" title="Serengeti">Read</a>');
	assert.equal(link('<p>Into <strong>the <em>Serengeti</em></strong> we go</p>'), '<p>Into <strong>the <em><a href="/destinations/serengeti">Serengeti</a></em></strong> we go</p>');
	assert.equal(link('<!-- Serengeti --><p>x</p>'), '<!-- Serengeti --><p>x</p>');
});

test('a paragraph in bold alone (a heading the tour allow-list flattened) is left alone', () => {
	assert.equal(link('<p><strong>Serengeti</strong></p><p>Into the Serengeti</p>'), '<p><strong>Serengeti</strong></p><p>Into the <a href="/destinations/serengeti">Serengeti</a></p>');
	assert.equal(link('<p> <strong>Day 2: <em>Serengeti</em></strong> </p>'), '<p> <strong>Day 2: <em>Serengeti</em></strong> </p>');
	assert.equal(link('<p>Into the <strong>Serengeti</strong> now</p>'), '<p>Into the <strong><a href="/destinations/serengeti">Serengeti</a></strong> now</p>');
	assert.equal(link('<p><strong>Day 2</strong> the Serengeti <strong>all day</strong></p>'), '<p><strong>Day 2</strong> the <a href="/destinations/serengeti">Serengeti</a> <strong>all day</strong></p>');
});

test('a place the text already links to is not linked again', () => {
	assert.equal(
		link('<p>Arusha, then <a href="/destinations/zanzibar">the island</a>; Zanzibar again</p>'),
		'<p><a href="/destinations/arusha">Arusha</a>, then <a href="/destinations/zanzibar">the island</a>; Zanzibar again</p>'
	);
});

test('first mention only across two calls sharing a set; never the page itself', () => {
	const used = new Set<string>();
	assert.equal(link('<p>Arusha first</p>', used), '<p><a href="/destinations/arusha">Arusha</a> first</p>');
	assert.equal(link('<p>Arusha again, Zanzibar first</p>', used), '<p>Arusha again, <a href="/destinations/zanzibar">Zanzibar</a> first</p>');
	assert.equal(link('<p>The Serengeti and Arusha</p>', new Set(), '/destinations/serengeti/'), '<p>The Serengeti and <a href="/destinations/arusha">Arusha</a></p>');
	assert.equal(link('<p>Family safaris</p>', new Set(), '/safaris/family-safaris'), '<p>Family safaris</p>');
});

test('nothing to link gives the html back unchanged', () => {
	assert.equal(autolinkHtml('<p>Serengeti</p>', [], new Set(), '/'), '<p>Serengeti</p>');
	assert.equal(link(''), '');
	assert.equal(link('Plain Serengeti text'), 'Plain <a href="/destinations/serengeti">Serengeti</a> text');
});

test('a short form two places share is not guessed, but a full name still wins', () => {
	const shared = autolinkTargets({
		destinations: [place('Ruaha National Park', 'ruaha'), place('Ruaha Game Reserve', 'ruaha-reserve')],
		categories: [],
		counts: null,
		selfPath: '/'
	});
	assert.equal(autolinkHtml('<p>Ruaha and Ruaha Game Reserve</p>', shared, new Set(), '/'), '<p>Ruaha and <a href="/destinations/ruaha-reserve">Ruaha Game Reserve</a></p>');
	const exact = autolinkTargets({ destinations: [place('Ruaha National Park', 'ruaha-np'), place('Ruaha Game Reserve', 'ruaha-gr'), place('Ruaha', 'ruaha')], categories: [], counts: null, selfPath: '/' });
	assert.equal(autolinkHtml('<p>Ruaha</p>', exact, new Set(), '/'), '<p><a href="/destinations/ruaha">Ruaha</a></p>');
});

test('a heading the tour allow-list flattened stays unlinked even with bold inside it', () => {
	// lib/tour-html turns each heading into <p><strong>; bold the editor put in
	// it arrives as a second strong inside. The heading must not use up the
	// page's first mention, so the body below gets the link.
	const shapes = [
		['<h3><strong>Day 1: Arrival in Arusha</strong></h3><p>We meet in Arusha.</p>', '<p>We meet in <a href="/destinations/arusha">Arusha</a>.</p>'],
		['<h3>Day 1: <strong>Arusha</strong></h3><p>Arusha town.</p>', '<p><a href="/destinations/arusha">Arusha</a> town.</p>'],
		['<h2><b>Day 2</b> Arusha to the Serengeti</h2><p>From Arusha to the Serengeti.</p>', '<p>From <a href="/destinations/arusha">Arusha</a> to the <a href="/destinations/serengeti">Serengeti</a>.</p>']
	];
	for (const [input, body] of shapes) {
		const clean = sanitizeRichText(input);
		const heading = clean.slice(0, clean.indexOf('</p>') + 4);
		assert.match(heading, /^<p><strong>/, `the allow-list flattens ${input}`);
		assert.equal(link(clean), heading + body, input);
	}
	// A paragraph that only starts in bold is text, and is linked.
	assert.equal(link(sanitizeRichText('<p><strong>Day 1:</strong> Arrival in Arusha</p>')), '<p><strong>Day 1:</strong> Arrival in <a href="/destinations/arusha">Arusha</a></p>');
	assert.equal(link('<p><strong>Day 1: <strong>Arusha</strong></strong> then Zanzibar</p>'), '<p><strong>Day 1: <strong><a href="/destinations/arusha">Arusha</a></strong></strong> then <a href="/destinations/zanzibar">Zanzibar</a></p>');
});

test('bold-line detection gives up in linear time on unclosed bold', () => {
	const started = Date.now();
	for (const filler of ['<strong>xx', 'a<em>', '<strong>x</strong>', ' <strong>']) {
		assert.match(link(`<p><strong>${filler.repeat(20_000)}<p>Arusha</p>`), /<a href="\/destinations\/arusha">Arusha<\/a>/);
	}
	assert.ok(Date.now() - started < 2000, 'no catastrophic backtracking');
});

test('the page linker: one answer per block, first mention across blocks, fresh on a new page', () => {
	const linker = createPageLinker();
	const a = {};
	const first = linker.link('<p>Arusha</p>', source, a);
	assert.equal(first, '<p><a href="/destinations/arusha">Arusha</a></p>');
	assert.equal(linker.link('<p>Arusha</p>', source, a), first, 'a re-render keeps its links');
	assert.equal(linker.link('<p>From Arusha</p>', source, {}), '<p>From Arusha</p>', 'a later text does not link it again');
	// A getter that builds equal lists on every read keeps the page's state.
	assert.equal(linker.link('<p>From Arusha</p>', { ...source, destinations: [...source.destinations] }, {}), '<p>From Arusha</p>');
	assert.equal(linker.link('<p>Arusha</p>', { ...source, destinations: [...source.destinations] }, a), first);
	// Another page starts afresh.
	assert.equal(linker.link('<p>From Arusha</p>', { ...source, selfPath: '/tours/another' }, {}), '<p>From <a href="/destinations/arusha">Arusha</a></p>');
	assert.equal(linker.link('', source, {}), '');
});

test('the page linker: two blocks with the same words link the place once', () => {
	const day = '<p>Full day game drive in the Serengeti.</p>';
	const render = () => {
		const linker = createPageLinker();
		const [one, two] = [{}, {}];
		const out = [linker.link(day, source, one), linker.link(day, source, two)];
		// Re-rendering either block (a $derived re-run) gives it its own answer again.
		assert.deepEqual([linker.link(day, source, two), linker.link(day, source, one)], [out[1], out[0]]);
		return out;
	};
	const server = render();
	assert.deepEqual(server, ['<p>Full day game drive in the <a href="/destinations/serengeti">Serengeti</a>.</p>', day]);
	// The browser renders the blocks in the same order, so it gives the same html.
	assert.deepEqual(render(), server);
	// One component showing several texts tells them apart by part.
	const linker = createPageLinker();
	const article = {};
	assert.equal(linker.link(day, source, article, 0), server[0]);
	assert.equal(linker.link(day, source, article, 1), day);
	assert.equal(linker.link(day, source, article, 0), server[0]);
});

test('the page linker: a block that goes away hands its links to the next block showing its text', () => {
	const linker = createPageLinker();
	const answer = '<p>Arusha is the gateway.</p>';
	const open = {};
	const linked = linker.link(answer, source, open);
	assert.equal(linked, '<p><a href="/destinations/arusha">Arusha</a> is the gateway.</p>');
	// An accordion answer closed and opened again is a new block with the same text.
	linker.release(open);
	assert.equal(linker.link(answer, source, {}), linked);
	// Handed over once only: a further block with those words stays plain.
	assert.equal(linker.link(answer, source, {}), answer);
	// Releasing a block the linker never saw changes nothing.
	linker.release({});
	assert.equal(linker.link('<p>From Arusha</p>', source, {}), '<p>From Arusha</p>');
});
