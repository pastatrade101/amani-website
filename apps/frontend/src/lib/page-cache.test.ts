import assert from 'node:assert/strict';
import test from 'node:test';
import { keepPageFresh } from './page-cache';

test('a page that says nothing about caching is never stored', () => {
	const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
	keepPageFresh(headers);
	assert.equal(headers.get('cache-control'), 'no-store');
});

const visit = (headers: Record<string, string>) => new Request('https://www.key2africasafaris.com/tours', { headers });

test("a browser's own visit may be kept by that browser only, for Back and Forward", () => {
	const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
	keepPageFresh(headers, visit({ 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }));
	assert.equal(headers.get('cache-control'), 'private, no-cache');
	assert.match(headers.get('vary') ?? '', /Sec-Fetch-Mode/);
});

test('GTranslate, crawlers and scripts never get a copy to keep', () => {
	const cases: Record<string, string>[] = [{ 'sec-fetch-mode': 'navigate', 'x-gt-lang': 'fr' }, { 'user-agent': 'GTranslate' }, { 'sec-fetch-mode': 'cors' }, {}];
	for (const asked of cases) {
		const headers = new Headers({ 'content-type': 'text/html' });
		keepPageFresh(headers, visit(asked));
		assert.equal(headers.get('cache-control'), 'no-store', JSON.stringify(asked));
	}
});

test('a route that sets its own cache-control keeps it', () => {
	const headers = new Headers({ 'content-type': 'text/html', 'cache-control': 'public, max-age=86400' });
	keepPageFresh(headers);
	assert.equal(headers.get('cache-control'), 'public, max-age=86400');
});

test('data, feeds and files are left alone', () => {
	for (const type of ['application/json', 'application/xml; charset=utf-8', 'text/plain', 'image/webp']) {
		const headers = new Headers({ 'content-type': type });
		keepPageFresh(headers);
		assert.equal(headers.get('cache-control'), null, type);
	}
	const none = new Headers();
	keepPageFresh(none);
	assert.equal(none.get('cache-control'), null);
});
