import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLink, searchSitePages, sitePages, STATIC_PAGES } from './site-pages';

const pages = sitePages({
	tours: [{ slug: 'a b', title: '7 Days Migration Safari' }, { slug: '' }, { slug: null }, { slug: ' kogatende ', title: 'Kogatende', updated_at: '2026-01-02' }],
	destinations: [{ slug: 'serengeti-national-park', name: 'Serengeti National Park', country: 'Tanzania' }, { slug: 'masai-mara', name: 'Masai Mara', country: 'Kenya' }],
	stays: [{ slug: 'hidden', name: 'Hidden camp', indexable: false }, { slug: 'kubu-kubu', name: 'Kubu Kubu Tented Lodge' }],
	categories: [{ slug: 'safari-planning', name: 'Safari planning' }, { slug: 'empty', name: 'Empty topic' }],
	posts: [{ slug: 'best-time', title: 'Best time to visit', blog_categories: { slug: 'safari-planning' } }, { slug: 'loose', title: 'Loose note', blog_categories: null }]
});

test('every public page once, slugs encoded, blank slugs, hidden stays and empty topics left out', () => {
	const paths = pages.map((page) => page.path);
	assert.deepEqual(paths.slice(0, STATIC_PAGES.length), STATIC_PAGES.map((page) => page.path));
	assert.ok(paths.includes('/tours/a%20b'));
	assert.ok(paths.includes('/tours/kogatende'));
	assert.ok(paths.includes('/destinations/tanzania') && paths.includes('/destinations/kenya'));
	assert.ok(paths.includes('/blog/safari-planning') && paths.includes('/blog/safari-planning/best-time') && paths.includes('/blog/loose'));
	assert.ok(!paths.includes('/stays/hidden') && !paths.includes('/blog/empty'));
	assert.equal(new Set(paths).size, paths.length);
	assert.equal(pages.find((page) => page.path === '/tours/kogatende')?.lastmod, '2026-01-02');
});

test('search finds pages by every word, best match first', () => {
	assert.deepEqual(searchSitePages(pages, 'serengeti').map((page) => page.path), ['/destinations/serengeti-national-park']);
	assert.equal(searchSitePages(pages, 'migration safari')[0].path, '/tours/a%20b');
	assert.equal(searchSitePages(pages, 'article best')[0].path, '/blog/safari-planning/best-time');
});

test('links typed in the editor are stored as the page they mean', () => {
	assert.equal(checkLink('https://www.key2africasafaris.com/tours/kogatende?x=1#day-2', pages).href, '/tours/kogatende?x=1#day-2');
	assert.equal(checkLink('/tours/kogatende/', pages).page?.title, 'Kogatende');
	assert.equal(checkLink('https://www.key2africasafaris.com/serengeti-national-park/', pages).href, '/destinations/serengeti-national-park');
	assert.match(checkLink('/no-such-page', pages).note, /No page/);
	assert.equal(checkLink('https://maps.example/x', pages).href, 'https://maps.example/x');
	assert.equal(checkLink('mailto:info@example.com', pages).href, 'mailto:info@example.com');
	assert.equal(checkLink('example.org/a', pages).href, 'https://example.org/a');
	assert.equal(checkLink('http://localhost:5177/stays/kubu-kubu', pages, 'http://localhost:5177').href, '/stays/kubu-kubu');
});
