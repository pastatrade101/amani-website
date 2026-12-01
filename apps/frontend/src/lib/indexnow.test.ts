import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changesIndexedPages, createIndexNowQueue, INDEXNOW_KEY, indexNowPaths, indexNowPayload, indexNowUrl, isIndexNowHost } from './indexnow';

test('the key is 32 hex characters and its file holds exactly the key', () => {
	assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
	assert.equal(readFileSync(new URL(`../../static/${INDEXNOW_KEY}.txt`, import.meta.url), 'utf8').trim(), INDEXNOW_KEY);
});

test('only the live host sends', () => {
	assert.ok(isIndexNowHost('www.key2africasafaris.com'));
	assert.ok(isIndexNowHost('WWW.Key2africaSafaris.com.'));
	for (const host of ['localhost', '127.0.0.1', 'key2africasafaris.com', 'amani.makutano.co.tz', 'www.key2africasafaris.com.evil.test', '']) assert.ok(!isIndexNowHost(host), host);
});

test('which writes are submitted', () => {
	assert.ok(changesIndexedPages('PUT', 'tours/abc'));
	assert.ok(changesIndexedPages('post', 'pricing-options'));
	assert.ok(changesIndexedPages('DELETE', 'lodges/abc'));
	assert.ok(changesIndexedPages('PUT', 'countries/abc'));
	assert.ok(!changesIndexedPages('GET', 'tours'));
	assert.ok(!changesIndexedPages('POST', 'contact'));
	assert.ok(!changesIndexedPages('POST', 'analytics/events'));
	assert.ok(!changesIndexedPages('POST', 'constructor'));
});

test('a saved, published record names its own page; otherwise the listing pages', () => {
	const answer = (data: unknown) => ({ success: true, data });
	assert.deepEqual(indexNowPaths('PUT', 'tours/1', answer({ slug: 'great migration', status: 'published' })), ['/tours/great%20migration', '/tours']);
	assert.deepEqual(indexNowPaths('POST', 'destinations', answer({ slug: 'serengeti', status: 'published' })), ['/destinations/serengeti', '/destinations']);
	assert.deepEqual(indexNowPaths('PUT', 'lodges/1', answer({ slug: 'kubu', status: 'published' })), ['/stays/kubu', '/stays']);
	assert.deepEqual(indexNowPaths('PUT', 'lodges/1', answer({ slug: 'kubu', status: 'published', indexable: false })), ['/stays']);
	assert.deepEqual(indexNowPaths('PUT', 'blog/1', answer({ slug: 'best-time', status: 'published', blog_categories: { slug: 'planning' } })), ['/blog/planning/best-time', '/blog']);
	assert.deepEqual(indexNowPaths('PUT', 'blog/1', answer({ slug: 'best-time', status: 'published', category_id: 'c1' })), ['/blog']);
	assert.deepEqual(indexNowPaths('PUT', 'blog/1', answer({ slug: 'loose', status: 'published', category_id: null })), ['/blog/loose', '/blog']);
	// Drafts, sub-resources, deletes and unreadable answers give the listing only.
	assert.deepEqual(indexNowPaths('PUT', 'tours/1', answer({ slug: 'x', status: 'draft' })), ['/tours']);
	assert.deepEqual(indexNowPaths('PUT', 'tours/1/content', answer({ slug: 'x', status: 'published' })), ['/tours']);
	assert.deepEqual(indexNowPaths('POST', 'tours/bulk-delete', answer({ slug: 'x', status: 'published' })), ['/tours']);
	assert.deepEqual(indexNowPaths('DELETE', 'tours/1', answer({ slug: 'x', status: 'published' })), ['/tours']);
	assert.deepEqual(indexNowPaths('PUT', 'tours/1', null), ['/tours']);
	assert.deepEqual(indexNowPaths('PUT', 'tours/1', answer([{ slug: 'x', status: 'published' }])), ['/tours']);
	assert.deepEqual(indexNowPaths('POST', 'import'), ['/tours', '/destinations', '/blog']);
	assert.deepEqual(indexNowPaths('POST', 'enquiries'), []);
});

test('the payload names the host, key and key file', () => {
	const urls = Array.from({ length: 150 }, (_, i) => indexNowUrl(`/tours/t${i}`));
	const payload = indexNowPayload(urls);
	assert.equal(payload.host, 'www.key2africasafaris.com');
	assert.equal(payload.keyLocation, `https://www.key2africasafaris.com/${INDEXNOW_KEY}.txt`);
	assert.equal(payload.urlList.length, 100);
	assert.equal(payload.urlList[0], 'https://www.key2africasafaris.com/tours/t0');
});

/** A queue on a fake clock: `tick(ms)` moves time and runs timers that are due. */
function fakeQueue(options: { failing?: boolean } = {}) {
	let time = 0;
	const timers: { at: number; run: () => void }[] = [];
	const sent: string[][] = [];
	const queue = createIndexNowQueue(
		(urls) => {
			sent.push(urls);
			if (options.failing) throw new Error('network down');
		},
		{ now: () => time, setTimer: (run, ms) => void timers.push({ at: time + ms, run }) }
	);
	const tick = (ms: number) => {
		const until = time + ms;
		for (;;) {
			timers.sort((a, b) => a.at - b.at);
			const next = timers[0];
			if (!next || next.at > until) break;
			timers.shift();
			time = next.at;
			next.run();
		}
		time = until;
	};
	return { queue, sent, tick, timers };
}

test('saves within a minute are sent together, de-duplicated', () => {
	const { queue, sent, tick } = fakeQueue();
	queue.add(['https://x/tours', 'https://x/tours/a']);
	tick(30_000);
	queue.add(['https://x/tours', 'https://x/blog']);
	assert.equal(sent.length, 0);
	tick(30_000);
	assert.deepEqual(sent, [['https://x/tours', 'https://x/tours/a', 'https://x/blog']]);
	assert.equal(queue.size, 0);
});

test('at most 100 addresses per send and one send a minute', () => {
	const { queue, sent, tick } = fakeQueue();
	queue.add(Array.from({ length: 250 }, (_, i) => `https://x/${i}`));
	tick(60_000);
	assert.equal(sent.length, 1);
	assert.equal(sent[0].length, 100);
	tick(59_999);
	assert.equal(sent.length, 1);
	tick(1);
	assert.equal(sent.length, 2);
	tick(60_000);
	assert.deepEqual(sent.map((batch) => batch.length), [100, 100, 50]);
	// A save just after a send waits out the minute.
	queue.add(['https://x/late']);
	tick(59_999);
	assert.equal(sent.length, 3);
	tick(60_000);
	assert.equal(sent.length, 4);
});

test('a failing send never throws and the queue carries on', () => {
	const { queue, sent, tick } = fakeQueue({ failing: true });
	queue.add(['https://x/a']);
	assert.doesNotThrow(() => tick(60_000));
	queue.add(['https://x/b']);
	assert.doesNotThrow(() => tick(60_000));
	assert.deepEqual(sent, [['https://x/a'], ['https://x/b']]);
});
