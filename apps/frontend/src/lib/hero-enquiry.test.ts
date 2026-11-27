import test from 'node:test';
import assert from 'node:assert/strict';
import type { RequestEvent } from '@sveltejs/kit';
import { createHeroEnquiry } from './server/hero-enquiry';
import { countryName, travellersLabel, validateHeroEnquiry, type HeroEnquiryValues } from './hero-enquiry';
import { upcomingMonths } from './forms/travel-months';

function event(fields: Record<string, string | string[]>) {
	const body = new FormData();
	for (const [key, value] of Object.entries(fields)) for (const item of [value].flat()) body.append(key, item);
	return { request: new Request('http://localhost/?/heroEnquire', { method: 'POST', body }), url: new URL('http://localhost/?/heroEnquire') } as RequestEvent;
}
const month = upcomingMonths(3)[2];
const valid = { destination: ['tanzania', 'kenya'], travel_month: month.value, adults: '2', children: '1', full_name: ' Test Traveller ', email: ' traveller@example.com ', dial_code: '+44', phone: '7700 900123', idempotency_key: 'hero-test-123' };
const values = (patch: Partial<HeroEnquiryValues> = {}): HeroEnquiryValues => ({ destinations: ['tanzania'], travel_month: month.value, adults: '2', children: '0', full_name: 'Traveller', email: 'guest@example.com', dial_code: '', phone: '', ...patch });

test('the hero form sends where, when and who, with the month in the message and not as a date', async () => {
	let captured: Record<string, unknown> = {};
	const result = await createHeroEnquiry(async (payload) => { captured = payload; })(event(valid));
	assert.ok('success' in result && result.success);
	assert.equal(captured.full_name, 'Test Traveller');
	assert.equal(captured.email, 'traveller@example.com');
	assert.equal(captured.phone, '+44 7700900123');
	assert.equal(captured.number_of_adults, 2);
	assert.equal(captured.number_of_children, 1);
	assert.equal(captured.travel_date, undefined);
	assert.equal(captured.source, 'homepage_trip_planner');
	assert.equal(captured.idempotency_key, 'hero-test-123');
	assert.equal(captured.message, `Safari ideas request: Tanzania, Kenya · ${month.label} · 2 adults, 1 child`);
	const context = captured.lead_context as { form_variant: string; answers: Record<string, unknown> };
	assert.equal(context.form_variant, 'hero');
	assert.deepEqual(context.answers, { destinations: ['tanzania', 'kenya'], travel_month: month.value, adults: 2, children: 1 });
});

test('“Not sure yet” is sent as undecided, and a blank phone is left out', async () => {
	let captured: Record<string, unknown> = {};
	await createHeroEnquiry(async (payload) => { captured = payload; })(event({ ...valid, destination: 'not_sure', travel_month: 'not_sure', phone: '', dial_code: '' }));
	assert.equal(captured.message, 'Safari ideas request: Destination not decided yet · Travel month not decided yet · 2 adults, 1 child');
	assert.equal('phone' in captured, false);
});

test('an invalid hero form never reaches the bookings API and keeps the answers', async () => {
	let calls = 0;
	const result = await createHeroEnquiry(async () => { calls++; })(event({ ...valid, destination: [], full_name: 'x', email: 'invalid', travel_month: '1999-01' }));
	assert.ok('status' in result);
	assert.equal(result.status, 400);
	assert.equal(calls, 0);
	assert.deepEqual(Object.keys(result.data.errors).sort(), ['destinations', 'email', 'full_name', 'travel_month']);
	assert.equal(result.data.values?.full_name, 'x');
});

test('the honeypot rejects even an otherwise valid form', async () => {
	let called = false;
	const result = await createHeroEnquiry(async () => { called = true; })(event({ ...valid, website: 'spam.example' }));
	assert.ok('status' in result && result.status === 400);
	assert.equal(called, false);
});

test('API failures keep the visitor’s details and tell rate limits apart', async () => {
	for (const [thrown, status] of [[429, 429], [428, 429], [503, 503]]) {
		const result = await createHeroEnquiry(async () => { throw { status: thrown }; })(event(valid));
		assert.ok('status' in result);
		assert.equal(result.status, status);
		assert.equal(result.data.success, false);
		assert.deepEqual(result.data.values?.destinations, ['tanzania', 'kenya']);
	}
});

test('hero validation: destinations, month, party, name, email and phone', () => {
	assert.deepEqual(validateHeroEnquiry(values()), {});
	assert.deepEqual(validateHeroEnquiry(values({ destinations: ['not_sure'], travel_month: 'not_sure' })), {});
	assert.ok(validateHeroEnquiry(values({ destinations: [] })).destinations);
	assert.ok(validateHeroEnquiry(values({ destinations: ['not_sure', 'kenya'] })).destinations);
	assert.ok(validateHeroEnquiry(values({ destinations: ['Kenya!'] })).destinations);
	assert.ok(validateHeroEnquiry(values({ destinations: Array.from({ length: 11 }, (_, i) => `place-${i}`) })).destinations);
	assert.ok(validateHeroEnquiry(values({ travel_month: '' })).travel_month);
	assert.ok(validateHeroEnquiry(values({ travel_month: '2020-01' })).travel_month);
	assert.ok(validateHeroEnquiry(values({ adults: '0' })).adults);
	assert.ok(validateHeroEnquiry(values({ adults: '1.5' })).adults);
	assert.ok(validateHeroEnquiry(values({ children: '21' })).children);
	assert.ok(validateHeroEnquiry(values({ full_name: ' a ' })).full_name);
	assert.ok(validateHeroEnquiry(values({ email: 'guest@' })).email);
	assert.ok(validateHeroEnquiry(values({ phone: '0712 345 678' })).phone, 'a number needs its country code');
	assert.ok(validateHeroEnquiry(values({ dial_code: '+255', phone: '12' })).phone);
	assert.equal(validateHeroEnquiry(values({ dial_code: '+255', phone: '0712 345 678' })).phone, undefined);
});

test('hero labels read naturally', () => {
	assert.equal(countryName('south-africa'), 'South Africa');
	assert.equal(travellersLabel(2, 0), '2 adults, 0 children');
	assert.equal(travellersLabel(1, 1), '1 adult, 1 child');
});
