import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewCount, reviewRating } from './review-summary';

test('the CMS rating reads as one decimal out of 5, or not at all', () => {
	assert.equal(reviewRating('5'), '5.0');
	assert.equal(reviewRating('4,9'), '4.9');
	assert.equal(reviewRating(''), '');
	assert.equal(reviewRating('6'), '');
	assert.equal(reviewRating('great'), '');
});

test('the CMS review count is a number, optionally with a plus', () => {
	assert.equal(reviewCount('100+'), '100+');
	assert.equal(reviewCount('1,240'), '1,240');
	assert.equal(reviewCount('0'), '');
	assert.equal(reviewCount('lots'), '');
});
