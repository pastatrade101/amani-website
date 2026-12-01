import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesLinkedContent } from './cms-writes';

const id = '0b6f3c4e-8a1d-4f2b-9c7e-2d5a6b8c9e10';

test('the CMS saves that change safaris, their places and days, styles, places and the journal', () => {
	const writes: [string, string][] = [
		['POST', 'tours'],
		['PUT', `tours/${id}`],
		['PUT', `tours/${id}/content`],
		['DELETE', `tours/${id}`],
		['POST', 'tours/bulk-delete'],
		['POST', 'itinerary-import'],
		['POST', 'itineraries'],
		['PUT', `itineraries/${id}`],
		['DELETE', `itineraries/${id}`],
		['PUT', `pricing-options/seasons/${id}`],
		['POST', 'pricing-options'],
		['DELETE', `pricing-options/${id}`],
		['PUT', `tour-inclusions/${id}`],
		['POST', 'categories'],
		['PUT', `categories/${id}`],
		['DELETE', `categories/${id}`],
		['POST', 'destinations'],
		['PUT', `destinations/${id}`],
		['DELETE', `destinations/${id}`],
		['PUT', `trip-points/${id}`],
		['PUT', `specialists/${id}`],
		['POST', 'blog'],
		['PUT', `blog/${id}`],
		['DELETE', `blog/${id}`],
		['POST', 'blog-categories'],
		['PUT', `blog-categories/${id}`],
		['DELETE', `blog-categories/${id}`],
		['POST', 'import/destinations'],
		['POST', 'import/blog'],
		['POST', 'import/reset']
	];
	for (const [method, path] of writes) assert.equal(changesLinkedContent(method, path), true, `${method} ${path}`);
});

test('reads never empty the caches', () => {
	for (const method of ['GET', 'HEAD', 'OPTIONS']) {
		assert.equal(changesLinkedContent(method, 'tours?status=published&limit=100&page=1'), false, method);
		assert.equal(changesLinkedContent(method, `blog/${id}`), false, method);
	}
});

test('visitor writes on ordinary page views never empty the caches', () => {
	const writes: [string, string][] = [
		['POST', 'bookings'],
		['POST', 'contact'],
		['POST', 'analytics/events'],
		['POST', 'analytics/sessions'],
		['POST', 'ai/chat'],
		['POST', 'errors'],
		['POST', 'trip/session'],
		['POST', 'trip/message'],
		['POST', 'trip/request-access'],
		['POST', 'auth/login']
	];
	for (const [method, path] of writes) assert.equal(changesLinkedContent(method, path), false, `${method} ${path}`);
});

test('CMS saves that leave safaris and the journal alone keep the caches', () => {
	const writes: [string, string][] = [
		['PUT', `lodges/${id}`],
		['PUT', 'settings/journal'],
		['PUT', 'homepage'],
		['PUT', `quotations/${id}`],
		['PATCH', `quotations/${id}/status`],
		['PUT', `bookings/${id}/status`],
		['POST', 'upload/image'],
		['PUT', `translations/tour/${id}/fr`],
		['PUT', `users/${id}`],
		['POST', 'ai/assist']
	];
	for (const [method, path] of writes) assert.equal(changesLinkedContent(method, path), false, `${method} ${path}`);
});

test('the route is matched whole, in any case, with or without a leading slash', () => {
	assert.equal(changesLinkedContent('put', `/Tours/${id}`), true);
	assert.equal(changesLinkedContent('POST', 'blog?x=1'), true);
	assert.equal(changesLinkedContent('POST', 'tours-archive'), false);
	assert.equal(changesLinkedContent('POST', 'blogs'), false);
	assert.equal(changesLinkedContent('POST', 'importer'), false);
	assert.equal(changesLinkedContent('POST', ''), false);
});
