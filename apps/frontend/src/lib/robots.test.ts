import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOSED_PATHS, CRAWLER_GROUPS, robotsTxt } from './robots.ts';

test('every group repeats the closed paths and the file ends with the sitemap', () => {
	const txt = robotsTxt('https://www.key2africasafaris.com/');
	const groups = txt.split('\n\n').filter((g) => g.includes('User-agent'));
	assert.equal(groups.length, CRAWLER_GROUPS.length + 1);
	for (const g of groups) for (const p of CLOSED_PATHS) assert.ok(g.includes(`Disallow: ${p}`), `${g}\nmissing ${p}`);
	assert.ok(txt.trimEnd().endsWith('Sitemap: https://www.key2africasafaris.com/sitemap.xml'));
	assert.match(txt, /User-agent: Googlebot\nUser-agent: Bingbot/);
	assert.doesNotMatch(txt, /Disallow: \/\n/);
	// Planner links all carry ?from=…; blocking them would hide their canonical.
	assert.doesNotMatch(txt, /plan-my-trip/);
});
