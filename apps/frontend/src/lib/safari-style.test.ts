import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authoredDaySpan, fitnessLabel, monthRanges, styleFacts, styleGuide, type CategoryRecord } from './safari-style';
import { summarize } from './safari-collections';
import { usd } from './tour-filter';

const record: CategoryRecord & { landing_page_content: unknown } = {
	id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
	name: ' Great Migration  Safaris ',
	slug: 'great-migration-safaris',
	status: 'published',
	short_description: '<p>Follow the herds &amp; the calving.</p>',
	description: '<p>The year-round journey.</p>',
	who_its_for: '<p></p>',
	highlights: ['<p>River crossings</p>', '<p> </p>', '', 7, '<p>Calving season</p>'],
	planning_notes: { costs: '<p>Season and camp standard.</p>', route: null },
	best_months: [10, 1, 2, 3, 2, 13, 0, 'x', 6.5],
	min_days: 5,
	max_days: 10,
	fitness_level: 'easy',
	meta_title: 'Great Migration Safaris in Tanzania | Key2africa',
	meta_description: null,
	landing_page_content: { overview: { imageUrl: 'https://old.example/image.jpg' } }
};

test('a style guide keeps only what the editor wrote, emptied fields as blanks', () => {
	const guide = styleGuide(record);
	assert.equal(guide.name, 'Great Migration Safaris');
	assert.equal(guide.shortDescription, 'Follow the herds & the calving.');
	assert.equal(guide.description, '<p>The year-round journey.</p>');
	// Markup with no words is not a section.
	assert.equal(guide.whoItsFor, '');
	assert.deepEqual(guide.highlights, ['<p>River crossings</p>', '<p>Calving season</p>']);
	assert.equal(guide.costs, '<p>Season and camp standard.</p>');
	assert.equal(guide.route, '');
	assert.deepEqual(guide.bestMonths, [1, 2, 3, 10]);
	assert.equal(guide.metaDescription, '');
	// The machine-written landing copy never reaches the page.
	assert.equal(JSON.stringify(guide).includes('landing'), false);
	assert.equal(JSON.stringify(guide).includes('old.example'), false);
	assert.equal('landing_page_content' in guide, false);
});

test('a style guide copes with missing and odd fields', () => {
	const guide = styleGuide({ id: 'x', name: 'Short Safaris', slug: 'short-safaris', highlights: 'not a list', planning_notes: null, best_months: null, min_days: 0, max_days: null });
	assert.deepEqual(guide.highlights, []);
	assert.equal(guide.costs, '');
	assert.deepEqual(guide.bestMonths, []);
	assert.equal(guide.minDays, null);
	assert.equal(guide.fitness, '');
});

test('best months read as compact ranges', () => {
	assert.equal(monthRanges([1, 2, 3, 6, 7, 8, 9, 10]), 'January to March, June to October');
	assert.equal(monthRanges([6, 7, 8, 9, 10, 11, 12]), 'June to December');
	assert.equal(monthRanges([7]), 'July');
	assert.equal(monthRanges([3, 1, 2, 2]), 'January to March');
	assert.equal(monthRanges([1, 3, 5]), 'January, March, May');
	// A run through December carries on into January.
	assert.equal(monthRanges([1, 2, 12]), 'December to February');
	assert.equal(monthRanges([1, 2, 6, 7, 11, 12]), 'June to July, November to February');
	assert.equal(monthRanges([12, 1]), 'December to January');
	assert.equal(monthRanges([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'All year');
	assert.equal(monthRanges([]), '');
	assert.equal(monthRanges([0, 13, 2.5, 'May', null]), '');
});

test('fitness and the authored length read plainly', () => {
	assert.equal(fitnessLabel('easy'), 'Easy');
	assert.equal(fitnessLabel('STRENUOUS'), 'Strenuous');
	assert.equal(fitnessLabel(' very_challenging '), 'Very challenging');
	assert.equal(fitnessLabel(null), '');
	assert.equal(authoredDaySpan(5, 10), '5–10 days');
	assert.equal(authoredDaySpan(5, 5), '5 days');
	assert.equal(authoredDaySpan(1, null), 'From 1 day');
	assert.equal(authoredDaySpan(null, 9), 'Up to 9 days');
	assert.equal(authoredDaySpan(null, null), '');
	assert.equal(authoredDaySpan(10, 5), 'From 10 days');
});

test('a style facts row: the safaris first, then the editor, and nothing empty', () => {
	const guide = styleGuide(record);
	const summary = { count: 6, days: { min: 3, max: 10 }, fromUsd: 1850, places: [], countries: [] };
	assert.deepEqual(styleFacts(guide, summary, usd), [
		{ label: 'Safaris', value: '6' },
		{ label: 'Length', value: '3–10 days' },
		{ label: 'From', value: '$1,850 per person' },
		{ label: 'Fitness', value: 'Easy' },
		{ label: 'Best months', value: 'January to March, October' }
	]);
	// No safaris yet: no count and no price, the authored length stands in.
	assert.deepEqual(styleFacts(guide, summarize([]), usd), [
		{ label: 'Length', value: '5–10 days' },
		{ label: 'Fitness', value: 'Easy' },
		{ label: 'Best months', value: 'January to March, October' }
	]);
});
