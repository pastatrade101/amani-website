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
