import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleLayout, articlesMentioning, categoryHref, journalDate, journalTopics, postHref, postsOutsideTopics, readingMinutes, relatedPosts, topicNeighbours, type JournalPost } from './journal';

const cat = (id: string, sort_order: number) => ({ id, name: id, slug: id, sort_order });
const post = (id: string, category: string | null, published_at: string, photo?: string): JournalPost => ({
	id,
	title: id,
	slug: id,
	published_at,
	featured_image_url: photo ?? null,
	category_id: category,
	blog_categories: category ? { id: category, name: category, slug: category } : null
});

test('articles live under their topic', () => {
	assert.equal(postHref(post('a', 'safari-planning', '2026-01-01')), '/blog/safari-planning/a');
	assert.equal(postHref(post('a', null, '2026-01-01')), '/blog/a');
	assert.equal(categoryHref({ slug: 'kilimanjaro' }), '/blog/kilimanjaro');
});

test('topics keep the CMS order, borrow their newest photo and leave out empty ones', () => {
	const posts = [post('old', 'b', '2025-01-01', 'old.jpg'), post('new', 'b', '2026-01-01'), post('x', 'a', '2026-02-01', 'x.jpg')];
	const topics = journalTopics([cat('b', 1), cat('a', 0), cat('empty', 2)], posts);
	assert.deepEqual(topics.map((t) => [t.slug, t.count, t.photo]), [['a', 1, 'x.jpg'], ['b', 2, 'old.jpg']]);
	assert.deepEqual(topics[1].posts.map((p) => p.id), ['new', 'old']);
});

test('related reading prefers the same topic, then the newest elsewhere', () => {
	const posts = [post('me', 'a', '2026-01-01'), post('a1', 'a', '2025-01-01'), post('b1', 'b', '2026-03-01'), post('b2', 'b', '2026-02-01')];
	assert.deepEqual(relatedPosts(posts[0], posts).map((p) => p.id), ['a1', 'b1', 'b2']);
});

test('the journal index lists the articles outside every topic last, newest first', () => {
	const posts = [post('a1', 'a', '2026-01-01'), post('loose-old', null, '2025-01-01'), post('hidden', 'unpublished', '2026-03-01'), post('loose-new', null, '2026-02-01')];
	const topics = journalTopics([cat('a', 0)], posts);
	assert.deepEqual(postsOutsideTopics(topics, posts).map((p) => p.id), ['hidden', 'loose-new', 'loose-old']);
	assert.deepEqual(postsOutsideTopics(journalTopics([cat('a', 0)], [posts[0]]), [posts[0]]), []);
});

test('an article’s neighbours are the older and newer articles in its topic', () => {
	const posts = [post('mid', 'a', '2026-02-01'), post('old', 'a', '2026-01-01'), post('other', 'b', '2026-02-15'), post('new', 'a', '2026-03-01')];
	const ids = (n: ReturnType<typeof topicNeighbours>) => [n.older?.id ?? null, n.newer?.id ?? null];
	assert.deepEqual(ids(topicNeighbours(posts[0], posts)), ['old', 'new']);
	assert.deepEqual(ids(topicNeighbours(posts[1], posts)), [null, 'mid']);
	assert.deepEqual(ids(topicNeighbours(posts[3], posts)), ['mid', null]);
	assert.deepEqual(ids(topicNeighbours(posts[2], posts)), [null, null]);
	// Found by the joined topic when the card has no category id.
	assert.deepEqual(ids(topicNeighbours({ id: 'mid', category_id: null, blog_categories: { id: 'a', name: 'a', slug: 'a' } }, posts)), ['old', 'new']);
	assert.deepEqual(ids(topicNeighbours(post('loose', null, '2026-01-01'), posts)), [null, null]);
});

test('an article is split at its h2 headings, sanitised, with unique anchors', () => {
	const layout = articleLayout('<p>Lead <script>x</script></p><h2>When to go</h2><p>July.</p><h3>Calving</h3><p>Feb.</p><h2>When to go</h2><p>Again.</p><img src=x onerror=alert(1)>');
	assert.equal(layout.lead, '<p>Lead </p>');
	assert.deepEqual(layout.sections.map((s) => s.id), ['when-to-go', 'when-to-go-2']);
	assert.equal(layout.sections[0].html, '<p>July.</p><h3>Calving</h3><p>Feb.</p>');
	assert.ok(!JSON.stringify(layout).includes('onerror'));
	assert.deepEqual(articleLayout('<p>No headings</p>'), { lead: '<p>No headings</p>', sections: [] });
});

test('reading time and dates', () => {
	assert.equal(readingMinutes(`<p>${'word '.repeat(660)}</p>`), 3);
	assert.equal(readingMinutes(''), 1);
	assert.equal(journalDate('2026-10-25T17:49:28Z'), '25 October 2026');
	assert.equal(journalDate('nope'), '');
});

test('articles mentioning a place: whole words, case for case, newest first, at their own address', () => {
	const card = (id: string, title: string, excerpt: string | null, published_at: string, topic: string | null = 'guides'): JournalPost => ({
		...post(id, topic, published_at, `${id}.jpg`),
		title,
		excerpt
	});
	const index = {
		categories: [cat('guides', 0), cat('orphan-topic', 1)],
		posts: [
			card('old', 'When to visit the Serengeti', null, '2025-01-01'),
			card('new', 'Packing list', '<p>What to bring to the Serengeti&nbsp;in June.</p>', '2026-03-01'),
			card('lower', 'A serengeti sunrise', 'lower case is another word', '2026-04-01'),
			card('plural', 'The Serengetis of Africa', null, '2026-05-01'),
			card('loose', 'No topic here', 'Serengeti National Park, plainly', '2026-02-01', null),
			card('mid', 'Northern Serengeti in August', null, '2026-02-15')
		]
	};
	// The names a park's page searches with (placeNames): its full name, then the short form.
	const park = ['Serengeti National Park', 'Serengeti'];
	const found = articlesMentioning(index, park);
	assert.deepEqual(found.map((item) => item.href), ['/blog/guides/new', '/blog/guides/mid', '/blog/loose']);
	assert.deepEqual(found[0], { title: 'Packing list', href: '/blog/guides/new', excerpt: 'What to bring to the Serengeti in June.', image: 'new.jpg' });
	assert.deepEqual(articlesMentioning(index, park, 10).map((item) => item.href), ['/blog/guides/new', '/blog/guides/mid', '/blog/loose', '/blog/guides/old']);
	// Any of several names, the longest tried first.
	assert.deepEqual(articlesMentioning(index, ['Packing', 'Serengeti National Park']).map((item) => item.href), ['/blog/guides/new', '/blog/loose']);
	assert.deepEqual(articlesMentioning(index, []), []);
	assert.deepEqual(articlesMentioning(index, ['  ']), []);
	assert.deepEqual(articlesMentioning(index, ['Serengeti'], 0), []);
	// A card without its topic joined still goes under its topic.
	const unjoined = { ...card('bare', 'Serengeti notes', null, '2026-01-01'), blog_categories: null, category_id: 'orphan-topic' };
	assert.equal(articlesMentioning({ categories: index.categories, posts: [unjoined] }, ['Serengeti'])[0].href, '/blog/orphan-topic/bare');
	assert.equal(articlesMentioning({ categories: index.categories, posts: [{ ...unjoined, featured_image_url: null }] }, ['Serengeti'])[0].image, null);
});

test('articles mentioning a place: only where the name stands for that place', () => {
	const card = (id: string, title: string, excerpt: string | null = null): JournalPost => ({ ...post(id, 'guides', '2026-01-01'), title, excerpt });
	const hrefs = (posts: JournalPost[], names: string[], others: string[] = []) =>
		articlesMentioning({ categories: [cat('guides', 0)], posts }, names, 10, others).map((item) => item.href);

	// Nyerere National Park is not the airport named after Julius Nyerere.
	const airport = card('airport', 'Getting to the south', 'Your flight into Julius Nyerere International Airport lands mid-morning.');
	const nyerere = card('nyerere', 'Boat safaris in Nyerere', 'Nyerere National Park from the river.');
	assert.deepEqual(hrefs([airport, nyerere], ['Nyerere National Park', 'Nyerere']), ['/blog/guides/nyerere']);

	// Mount Kilimanjaro is not Kilimanjaro International Airport, nor the Kilimanjaro region.
	const kia = card('kia', 'Arriving at Kilimanjaro International Airport');
	const region = card('region', 'Coffee farms of the Kilimanjaro region');
	const climb = card('climb', 'Which route up Kilimanjaro?');
	assert.deepEqual(hrefs([kia, region], ['Mount Kilimanjaro', 'Kilimanjaro']), []);
	assert.deepEqual(hrefs([kia, region, climb], ['Mount Kilimanjaro', 'Kilimanjaro']), ['/blog/guides/climb']);
	// One mention that stands for the place is enough, even after one that does not.
	const both = card('both', 'Kilimanjaro International Airport to the foot of Kilimanjaro');
	assert.deepEqual(hrefs([both], ['Mount Kilimanjaro', 'Kilimanjaro']), ['/blog/guides/both']);
	// The look-ahead stays in the sentence.
	const sentence = card('sentence', 'Kilimanjaro at dawn. The airport is close.');
	assert.deepEqual(hrefs([sentence], ['Mount Kilimanjaro', 'Kilimanjaro']), ['/blog/guides/sentence']);

	// On the town's page, another place's protected area is not the town.
	const parkGuide = card('park', 'A day in Arusha National Park');
	const lowerPark = card('lower', 'Walking in Arusha national park');
	const marine = card('marine', 'Snorkelling Mafia Island Marine Park');
	const town = card('town', 'Where to stay in Arusha');
	assert.deepEqual(hrefs([parkGuide, lowerPark, town], ['Arusha']), ['/blog/guides/town']);
	assert.deepEqual(hrefs([marine], ['Mafia Island']), []);
	// The park's own full name is read whole, so its page still finds it, in any case of the suffix.
	assert.deepEqual(hrefs([parkGuide, lowerPark], ['Arusha National Park', 'Arusha']), ['/blog/guides/park', '/blog/guides/lower']);
	assert.deepEqual(hrefs([card('serengeti', 'Serengeti National Park in June')], ['Serengeti National Park', 'Serengeti']), ['/blog/guides/serengeti']);

	// The short form "Arusha" is the town's own name when the town is published, so the park's page leaves it out.
	assert.deepEqual(hrefs([parkGuide, town], ['Arusha National Park', 'Arusha'], ['Arusha', 'Serengeti National Park']), ['/blog/guides/park']);
	// Without that list the short form still counts, and a place's own full name is never dropped.
	assert.deepEqual(hrefs([parkGuide, town], ['Arusha National Park', 'Arusha']), ['/blog/guides/park', '/blog/guides/town']);
	assert.deepEqual(hrefs([town], ['Arusha'], ['Arusha']), ['/blog/guides/town']);
});
