import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayGroups } from './safari-page.js';
import { placeHref } from './tour-itinerary.js';
import type { ItineraryDay } from './types/api.js';

const day = (day_number: number, destination: ItineraryDay['destination']): ItineraryDay => ({ id: `d${day_number}`, day_number, title: `Day ${day_number}`, destination });

test('day groups join consecutive days at one place and keep its record for the guide link', () => {
	const groups = dayGroups([
		day(2, { id: 's', name: 'Serengeti National Park', slug: 'serengeti' }),
		day(1, { id: 'a', name: ' Arusha ', slug: 'arusha' }),
		day(3, { id: 's', name: 'Serengeti National Park', slug: 'serengeti' })
	]);
	assert.deepEqual(groups, [
		{ label: 'Day 1', place: 'Arusha', id: 'a', slug: 'arusha' },
		{ label: 'Days 2–3', place: 'Serengeti National Park', id: 's', slug: 'serengeti' }
	]);
	assert.equal(placeHref(groups[1], [{ id: 's', slug: 'serengeti' }]), '/destinations/serengeti');
	// A day without a place leaves the strip out altogether.
	assert.deepEqual(dayGroups([day(1, null), day(2, { id: 'a', name: 'Arusha', slug: 'arusha' })]), []);
});
