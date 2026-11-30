import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { LANGUAGES, languageAlternates, languageOf, languagePath, stripLanguage } from './languages';

test('the old site\'s sixteen languages, English first', () => {
	assert.equal(LANGUAGES.length, 16);
	assert.equal(LANGUAGES[0].code, 'en');
	assert.deepEqual(
		LANGUAGES.map((language) => language.code).slice(1),
		['zh-CN', 'zh-TW', 'hr', 'cs', 'da', 'nl', 'fr', 'de', 'it', 'ja', 'lb', 'no', 'pt', 'es', 'sv']
	);
});

test('every language has its flag on disk', () => {
	for (const language of LANGUAGES) {
		assert.ok(existsSync(new URL(`../../static/flags/${language.flag}.svg`, import.meta.url)), language.code);
	}
	assert.equal(LANGUAGES[0].flag, 'gb');
});

test('the language of an address is its first segment, or English', () => {
	assert.equal(languageOf('/fr/tours'), 'fr');
	assert.equal(languageOf('/fr/'), 'fr');
	assert.equal(languageOf('/zh-CN/tours/7-day-safari'), 'zh-CN');
	assert.equal(languageOf('/tours'), 'en');
	assert.equal(languageOf('/'), 'en');
	// Pages that only start with a language's letters stay English.
	assert.equal(languageOf('/frontier'), 'en');
	assert.equal(languageOf('/destinations/no-such-place'), 'en');
	// Codes are matched as written in the addresses Google knows.
	assert.equal(languageOf('/zh-cn/tours'), 'en');
	assert.equal(languageOf('/en/tours'), 'en');
});

test('switching language keeps the page', () => {
	assert.equal(stripLanguage('/fr/tours'), '/tours');
	assert.equal(stripLanguage('/fr/'), '/');
	assert.equal(stripLanguage('/zh-TW/blog/safari-planning'), '/blog/safari-planning');
	assert.equal(stripLanguage('/stays'), '/stays');
	assert.equal(languagePath('de', '/tours'), '/de/tours');
	assert.equal(languagePath('de', '/'), '/de/');
	assert.equal(languagePath('en', '/tours'), '/tours');
	assert.equal(languagePath('xx', '/tours'), '/tours');
	assert.equal(languagePath('es', stripLanguage('/fr/blog')), '/es/blog');
});

test('alternates name every language and x-default, the same from any version', () => {
	const fromEnglish = languageAlternates('https://www.key2africasafaris.com', '/tours');
	assert.equal(fromEnglish.length, 17);
	assert.deepEqual(fromEnglish[0], { hreflang: 'en', href: 'https://www.key2africasafaris.com/tours' });
	assert.ok(fromEnglish.some((link) => link.hreflang === 'fr' && link.href === 'https://www.key2africasafaris.com/fr/tours'));
	assert.deepEqual(fromEnglish.at(-1), { hreflang: 'x-default', href: 'https://www.key2africasafaris.com/tours' });
	assert.deepEqual(languageAlternates('https://www.key2africasafaris.com', '/fr/tours'), fromEnglish);
	assert.ok(languageAlternates('https://www.key2africasafaris.com', '/').some((link) => link.href === 'https://www.key2africasafaris.com/ja/'));
});
