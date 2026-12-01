import assert from 'node:assert/strict';
import test from 'node:test';
import { pageSlug, pageType } from './page-type';

test('pageType names each kind of public page, in any language', () => {
	assert.equal(pageType('/'), 'home');
	assert.equal(pageType('/fr/'), 'home');
	assert.equal(pageType('/tours'), 'tours');
	assert.equal(pageType('/de/tours/serengeti-safari'), 'tour');
	assert.equal(pageType('/stays/some-lodge'), 'stay');
	assert.equal(pageType('/destinations/tanzania'), 'destination');
	assert.equal(pageType('/blog'), 'blog');
	assert.equal(pageType('/blog/guides/best-time'), 'article');
	assert.equal(pageType('/plan-my-trip'), 'planner');
	assert.equal(pageType('/contact'), 'contact');
});

test('pageSlug only names tour, stay and destination pages', () => {
	assert.equal(pageSlug('/fr/tours/serengeti-safari'), 'serengeti-safari');
	assert.equal(pageSlug('/stays/some-lodge/'), 'some-lodge');
	assert.equal(pageSlug('/blog/guides/best-time'), '');
	assert.equal(pageSlug('/tours'), '');
	assert.equal(pageSlug('/tours/Bad%20Slug'), '');
});
