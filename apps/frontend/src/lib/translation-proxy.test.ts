import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rewriteLocation, rewriteTranslatedHtml, translationRoute } from './translation-proxy';

const SITE = 'www.key2africasafaris.com';

test('translated addresses go to GTranslate; a bare code gets its slash; others are not translations', () => {
	assert.deepEqual(translationRoute('/fr/tours/7-day-kenya-tanzania-safari'), { code: 'fr', path: '/tours/7-day-kenya-tanzania-safari' });
	assert.deepEqual(translationRoute('/zh-CN/'), { code: 'zh-CN', path: '/' });
	assert.deepEqual(translationRoute('/de'), { redirect: '/de/' });
	for (const path of ['/', '/tours', '/en/tours', '/zh-cn/tours', '/FR/', '/french/', '/admin', '/frx/a']) assert.equal(translationRoute(path), null, path);
});

test('a second language code goes to the inner address, and the path never names another host', () => {
	assert.deepEqual(translationRoute('/fr/fr/fr/tours'), { redirect: '/fr/tours' });
	assert.deepEqual(translationRoute('/fr/de'), { redirect: '/de/' });
	assert.deepEqual(translationRoute('/fr/de/tours'), { redirect: '/de/tours' });
	assert.deepEqual(translationRoute('/fr//evil.example/x'), { code: 'fr', path: '/evil.example/x' });
	assert.deepEqual(translationRoute('/fr///de/tours'), { redirect: '/de/tours' });
});

test('the language host becomes the sub-directory: canonical, og:url and page data (as GTranslate sends them)', () => {
	const html = [
		'<link rel="canonical" href="https://fr.key2africasafaris.com/tours/7-day-kenya-tanzania-safari">',
		'<meta property="og:url" content="https://fr.key2africasafaris.com/tours/7-day-kenya-tanzania-safari">',
		'data:{siteOrigin:"https://fr.key2africasafaris.com"}',
		'{"url":"https:\\/\\/fr.key2africasafaris.com\\/"}'
	].join('\n');
	const out = rewriteTranslatedHtml(html, 'fr', SITE);
	assert.match(out, /<link rel="canonical" href="https:\/\/www\.key2africasafaris\.com\/fr\/tours\/7-day-kenya-tanzania-safari">/);
	assert.match(out, /<meta property="og:url" content="https:\/\/www\.key2africasafaris\.com\/fr\/tours\/7-day-kenya-tanzania-safari">/);
	assert.match(out, /siteOrigin:"https:\/\/www\.key2africasafaris\.com\/fr"/);
	assert.match(out, /"url":"https:\\\/\\\/www\.key2africasafaris\.com\/fr\\\/"/);
	assert.doesNotMatch(out, /fr\.key2africasafaris/);
});

test('every language host is fixed, spelled as the language list spells it; other hosts are left alone', () => {
	const out = rewriteTranslatedHtml('a https://zh-cn.key2africasafaris.com/x b https://DE.key2africasafaris.com/ c piano.key2africasafaris.com d https://www.key2africasafaris.com/de/tours e no.key2africasafaris.company', 'fr', SITE);
	assert.equal(out, 'a https://www.key2africasafaris.com/zh-CN/x b https://www.key2africasafaris.com/de/ c piano.key2africasafaris.com d https://www.key2africasafaris.com/de/tours e no.key2africasafaris.company');
});

test('links and form targets to the site’s pages stay in the language; files, the CMS, other sites and translated links do not change', () => {
	const html = [
		'<a href="/tours">', '<a class="x" href=\'/stays?country=kenya#list\'>', '<a href="/">', '<a href="/#faq">',
		'<link rel="stylesheet" href="/_app/immutable/assets/0.css">', '<link rel="icon" href="/favicon.svg">',
		'<a href="/admin">', '<a href="/api/tours">', '<a href="/de/tours">', '<a href="//cdn.example.com/a">',
		'<a href="https://www.instagram.com/x">', '<a href="mailto:a@b.co">', '<link rel="alternate" hreflang="de" href="https://www.key2africasafaris.com/de/tours">',
		'<form class="search" method="GET" action="/tours">', '<form method="GET" action="/stays#stay-results">', '<form method="POST" action="?/enquire">'
	].join('');
	assert.equal(
		rewriteTranslatedHtml(html, 'fr', SITE),
		[
			'<a href="/fr/tours">', '<a class="x" href=\'/fr/stays?country=kenya#list\'>', '<a href="/fr/">', '<a href="/fr/#faq">',
			'<link rel="stylesheet" href="/_app/immutable/assets/0.css">', '<link rel="icon" href="/favicon.svg">',
			'<a href="/admin">', '<a href="/api/tours">', '<a href="/de/tours">', '<a href="//cdn.example.com/a">',
			'<a href="https://www.instagram.com/x">', '<a href="mailto:a@b.co">', '<link rel="alternate" hreflang="de" href="https://www.key2africasafaris.com/de/tours">',
			'<form class="search" method="GET" action="/fr/tours">', '<form method="GET" action="/fr/stays#stay-results">', '<form method="POST" action="?/enquire">'
		].join('')
	);
});

test('redirects stay under the language, as the Caddy rules kept them', () => {
	assert.equal(rewriteLocation('https://fr.key2africasafaris.com/tours/new', 'fr'), '/fr/tours/new');
	assert.equal(rewriteLocation('https://fr.key2africasafaris.com', 'fr'), '/fr/');
	assert.equal(rewriteLocation('/tours/new', 'de'), '/de/tours/new');
	assert.equal(rewriteLocation('/de/tours/new', 'de'), '/de/tours/new');
	assert.equal(rewriteLocation('https://www.key2africasafaris.com/tours', 'fr'), 'https://www.key2africasafaris.com/tours');
	// Never off the site through a protocol-relative address.
	assert.equal(rewriteLocation('//evil.example/a', 'fr'), '/fr/evil.example/a');
	assert.equal(rewriteLocation('https://fr.key2africasafaris.com//evil.example/', 'fr'), '/fr/evil.example/');
});
