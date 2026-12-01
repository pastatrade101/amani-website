import assert from 'node:assert/strict';
import test from 'node:test';
import { keepPageFresh } from './page-cache';

test('a page that says nothing about caching is never stored', () => {
	const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
	keepPageFresh(headers);
	assert.equal(headers.get('cache-control'), 'no-store');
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
