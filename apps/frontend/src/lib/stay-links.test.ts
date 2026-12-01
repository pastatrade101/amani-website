import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shownNearbyStays, stayHref, stayIndexEntries, staysAtPlace } from './stay-links.js';
import type { Stay } from './types/api.js';

const stay = (id: string, name: string, slug: string, destination_id: string | null, extra: Partial<Stay & { status: string }> = {}) => ({ id, name, slug, destination_id, ...extra }) as Stay & { status?: string };

test('stayIndexEntries keeps only named, slugged, published stays, once each', () => {
	const entries = stayIndexEntries([
		stay('1', ' Ngorongoro Crater Lodge ', 'crater-lodge', 'ngo'),
		stay('2', '', 'no-name', 'ngo'),
		stay('3', 'No slug', '  ', 'ngo'),
		stay('4', 'Draft Camp', 'draft-camp', 'ngo', { status: 'draft' }),
		stay('1', 'Ngorongoro Crater Lodge', 'crater-lodge', 'ngo'),
		stay('5', 'Homeless Camp', 'homeless', null),
		stay('6', 'Listed Camp', 'listed', 'ser', { status: 'published' })
	]);
	assert.deepEqual(entries, [
		{ id: '1', name: 'Ngorongoro Crater Lodge', slug: 'crater-lodge', destination_id: 'ngo' },
		{ id: '5', name: 'Homeless Camp', slug: 'homeless', destination_id: null },
		{ id: '6', name: 'Listed Camp', slug: 'listed', destination_id: 'ser' }
	]);
});

test('staysAtPlace lists the place’s other stays A to Z, without the excluded ones', () => {
	const index = stayIndexEntries([
		stay('a', 'Zebra Plains Camp', 'zebra-plains', 'ser'),
		stay('b', 'acacia Camp', 'acacia', 'ser'),
		stay('c', 'Mara Lodge', 'mara-lodge', 'ser'),
		stay('d', 'Crater Lodge', 'crater', 'ngo'),
		stay('e', 'Camp 10', 'camp-10', 'ser'),
		stay('f', 'Camp 9', 'camp-9', 'ser')
	]);
	assert.deepEqual(staysAtPlace(index, 'ser', ['c']).map((link) => link.name), ['acacia Camp', 'Camp 9', 'Camp 10', 'Zebra Plains Camp']);
	assert.deepEqual(staysAtPlace(index, 'ngo'), [{ id: 'd', name: 'Crater Lodge', href: '/stays/crater' }]);
	assert.deepEqual(staysAtPlace(index, 'ngo', ['d']), []);
});

test('staysAtPlace is empty without a place or an index', () => {
	const index = stayIndexEntries([stay('a', 'Camp', 'camp', 'ser'), stay('b', 'Lost Camp', 'lost', null)]);
	assert.deepEqual(staysAtPlace(null, 'ser'), []);
	assert.deepEqual(staysAtPlace(index, null), []);
	assert.deepEqual(staysAtPlace(index, ''), []);
});

test('staysAtPlace links each slug once', () => {
	const index = [
		{ id: 'a', name: 'Camp', slug: 'camp', destination_id: 'ser' },
		{ id: 'b', name: 'Camp copy', slug: 'camp', destination_id: 'ser' }
	];
	assert.equal(staysAtPlace(index, 'ser').length, 1);
});

test('stayHref encodes the slug', () => {
	assert.equal(stayHref('a b/c'), '/stays/a%20b%2Fc');
});

test('shownNearbyStays drops the stay itself and keeps three', () => {
	const nearby = ['self', 'x', 'y', 'z', 'w'].map((id) => ({ id }));
	assert.deepEqual(shownNearbyStays({ id: 'self', nearby_stays: nearby }).map((other) => other.id), ['x', 'y', 'z']);
	assert.deepEqual(shownNearbyStays({ id: 'self' }), []);
});
