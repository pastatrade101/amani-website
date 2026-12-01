import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLegacyRedirect, isSafeInternalPath, normaliseLegacyPath } from './legacy-redirects';
import { LEGACY_REDIRECTS } from './legacy-redirect-map';

const map = {
	'/serengeti-national-park/': '/destinations/serengeti-national-park',
	'/2025/11/🧭-the-heartbeat-of-africa-why-serengeti-is-so-special-copy/': '/blog/safari-planning/best-safaris-in-tanzania',
	'/sitemap_index.xml': '/sitemap.xml',
	'/cart/': null,
	'/evil/': '//attacker.example/x'
};

test('old paths normalise the way WordPress served them', () => {
	assert.equal(normaliseLegacyPath('/Serengeti-National-Park'), '/serengeti-national-park/');
	assert.equal(normaliseLegacyPath('//serengeti-national-park//'), '/serengeti-national-park/');
	assert.equal(normaliseLegacyPath('/sitemap_index.xml'), '/sitemap_index.xml');
	assert.equal(normaliseLegacyPath('/2025/11/%F0%9F%A7%AD-the-heartbeat-of-africa-why-serengeti-is-so-special-copy/'), '/2025/11/🧭-the-heartbeat-of-africa-why-serengeti-is-so-special-copy/');
	assert.equal(normaliseLegacyPath('/bad%E0%A4%A'), '/bad%e0%a4%a/');
});

test('a hit is one 301 to the new page and keeps the query string', () => {
	assert.deepEqual(findLegacyRedirect('/serengeti-national-park/', '', map), { kind: 'redirect', location: '/destinations/serengeti-national-park' });
	assert.deepEqual(findLegacyRedirect('/serengeti-national-park', '?utm_source=x', map), { kind: 'redirect', location: '/destinations/serengeti-national-park?utm_source=x' });
	assert.deepEqual(findLegacyRedirect('/2025/11/%f0%9f%a7%ad-the-heartbeat-of-africa-why-serengeti-is-so-special-copy/', '', map), { kind: 'redirect', location: '/blog/safari-planning/best-safaris-in-tanzania' });
	assert.deepEqual(findLegacyRedirect('/sitemap_index.xml', '', map), { kind: 'redirect', location: '/sitemap.xml' });
});

test('WordPress endings (AMP, feed, paged comments) follow the page they belong to', () => {
	for (const ending of ['amp/', 'feed/', 'comment-page-2/', 'page/3/']) {
		assert.deepEqual(findLegacyRedirect(`/serengeti-national-park/${ending}`, '', map), { kind: 'redirect', location: '/destinations/serengeti-national-park' });
	}
});

test('retired pages answer gone; unknown and unsafe targets are left alone', () => {
	assert.deepEqual(findLegacyRedirect('/cart/', '', map), { kind: 'gone' });
	assert.equal(findLegacyRedirect('/tours', '', map), null);
	assert.equal(findLegacyRedirect('/', '', map), null);
	assert.equal(findLegacyRedirect('/evil/', '', map), null);
	assert.equal(isSafeInternalPath('/tours/x'), true);
	assert.equal(isSafeInternalPath('//evil.example'), false);
	assert.equal(isSafeInternalPath('https://evil.example'), false);
	assert.equal(isSafeInternalPath('/a\\b'), false);
});

test('the real map: normalised keys, safe values, no chains, no new-site paths shadowed', () => {
	const own = ['/', '/tours/', '/stays/', '/destinations/', '/blog/', '/about/', '/contact/', '/compare/', '/safari-guide/', '/plan-my-trip/', '/sitemap.xml', '/robots.txt'];
	for (const [key, target] of Object.entries(LEGACY_REDIRECTS)) {
		assert.equal(normaliseLegacyPath(key), key, `key not normalised: ${key}`);
		assert.ok(!own.includes(key), `key shadows a page of the new site: ${key}`);
		if (target === null) continue;
		assert.ok(isSafeInternalPath(target), `unsafe target for ${key}: ${target}`);
		assert.ok(!Object.hasOwn(LEGACY_REDIRECTS, normaliseLegacyPath(target)), `redirect chain: ${key} -> ${target}`);
	}
});

test('pages the old site had already dropped, from Search Console 404s, now redirect', () => {
	assert.deepEqual(findLegacyRedirect('/product/7-days-kenya-and-tanzania-combo-safari/'), { kind: 'redirect', location: '/tours/7-day-kenya-tanzania-safari' });
	assert.deepEqual(findLegacyRedirect('/Tanzania-Balloon-Safari'), { kind: 'redirect', location: '/tours' });
	assert.deepEqual(findLegacyRedirect('/tag/materuni-waterfalls/amp/'), { kind: 'redirect', location: '/destinations/materuni-waterfalls' });
	assert.deepEqual(findLegacyRedirect('/my-account/lost-password/'), { kind: 'gone' });
});
