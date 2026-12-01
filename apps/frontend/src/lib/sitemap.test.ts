import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSitemap, escapeXml, readAllPages, sitemapDate } from './sitemap';

test('sitemap lists absolute, escaped, de-duplicated URLs with dates', () => {
	const xml = buildSitemap('https://www.example.com/', [
		{ path: '/' },
		{ path: '/tours/a&b', lastmod: '2026-11-30T15:41:29.000Z' },
		{ path: '/tours/a&b' },
		{ path: '/stays/x', lastmod: 'not a date' }
	]);
	assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
	assert.match(xml, /<url><loc>https:\/\/www\.example\.com\/<\/loc><\/url>/);
	assert.match(xml, /<loc>https:\/\/www\.example\.com\/tours\/a&amp;b<\/loc><lastmod>2026-11-30<\/lastmod>/);
	assert.equal(xml.match(/tours\/a&amp;b/g)?.length, 1);
	assert.match(xml, /<url><loc>https:\/\/www\.example\.com\/stays\/x<\/loc><\/url>/);
});

test('escaping and dates', () => {
	assert.equal(escapeXml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;');
	assert.equal(sitemapDate(undefined), null);
});

test('every page of a list is read, and reading stops at the last page', async () => {
	const pages = [[1, 2], [3, 4], [5]];
	const asked: number[] = [];
	const items = await readAllPages(async (page) => {
		asked.push(page);
		return { items: pages[page - 1], pagination: { totalPages: 3 } };
	});
	assert.deepEqual(items, [1, 2, 3, 4, 5]);
	assert.deepEqual(asked, [1, 2, 3]);
	assert.deepEqual(await readAllPages(async () => ({ items: ['only'] })), ['only']);
});

test('child sitemaps carry photos, and listing pages take the newest date of what they list', async () => {
	const { sitemapGroups, buildSitemapIndex, isSitemapName } = await import('./sitemap');
	const groups = sitemapGroups([
		{ path: '/', title: 'Home', kind: 'Page' },
		{ path: '/tours', title: 'All safaris', kind: 'Page' },
		{ path: '/about', title: 'About', kind: 'Page' },
		{ path: '/tours/a', title: 'A', kind: 'Safari', lastmod: '2026-11-02T10:00:00Z', image: 'https://cdn.example/a.jpg' },
		{ path: '/tours/b', title: 'B', kind: 'Safari', lastmod: '2026-11-20T10:00:00Z' },
		{ path: '/stays/c', title: 'C', kind: 'Stay', lastmod: '2026-11-25T10:00:00Z', image: '/media/c.jpg' }
	]);
	assert.deepEqual(groups.pages.map((e) => [e.path, e.lastmod]), [['/', '2026-11-25'], ['/tours', '2026-11-20'], ['/about', null]]);
	assert.equal(groups.tours.length, 2);
	const xml = buildSitemap('https://www.example.com', groups.stays);
	assert.match(xml, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
	assert.match(xml, /<image:loc>https:\/\/www\.example\.com\/media\/c\.jpg<\/image:loc>/);
	assert.doesNotMatch(buildSitemap('https://www.example.com', groups.pages), /xmlns:image/);
	const index = buildSitemapIndex('https://www.example.com/', [{ path: '/sitemaps/tours.xml', lastmod: '2026-11-20' }]);
	assert.match(index, /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
	assert.match(index, /<sitemap><loc>https:\/\/www\.example\.com\/sitemaps\/tours\.xml<\/loc><lastmod>2026-11-20<\/lastmod><\/sitemap>/);
	assert.equal(isSitemapName('tours'), true);
	assert.equal(isSitemapName('constructor'), false);
});

test('safari collections go in the tours sitemap; /tours is still dated by the safaris it lists', async () => {
	const { sitemapGroups } = await import('./sitemap');
	const groups = sitemapGroups([
		{ path: '/tours', title: 'All safaris', kind: 'Page' },
		{ path: '/tours/a', title: 'A', kind: 'Safari', lastmod: '2026-11-02T10:00:00Z' },
		{ path: '/safaris/great-migration-safaris', title: 'Great Migration Safaris', kind: 'Safari collection', lastmod: '2026-11-28', image: 'https://cdn.example/a.jpg' },
		{ path: '/safaris/1-day', title: '1-day safaris', kind: 'Safari collection', lastmod: '2026-11-02' }
	]);
	assert.deepEqual(groups.tours.map((e) => e.path), ['/tours/a', '/safaris/great-migration-safaris', '/safaris/1-day']);
	assert.equal(groups.tours[1].image, 'https://cdn.example/a.jpg');
	assert.deepEqual(groups.pages, [{ path: '/tours', lastmod: '2026-11-02', image: null }]);
	assert.match(buildSitemap('https://www.example.com', groups.tours), /<loc>https:\/\/www\.example\.com\/safaris\/1-day<\/loc><lastmod>2026-11-02<\/lastmod>/);
});
