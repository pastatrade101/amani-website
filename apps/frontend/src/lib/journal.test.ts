import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleLayout, categoryHref, journalDate, journalTopics, postHref, readingMinutes, relatedPosts, type JournalPost } from './journal';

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
