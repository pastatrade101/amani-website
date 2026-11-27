import test from 'node:test';
import assert from 'node:assert/strict';
import { enquiryMessage, isTravelDate, travelLine, validateEnquiry, type EnquiryValues } from './enquiry-form';
import { upcomingMonths } from './forms/travel-months';

const now = new Date('2026-11-27T10:00:00Z');
const month = upcomingMonths(3, now)[2];
const values = (patch: Partial<EnquiryValues> = {}): EnquiryValues => ({ full_name: 'Traveller', email: 'guest@example.com', dial_code: '', phone: '', message: 'Two weeks in July with our children.', travel_date: '', travel_month: '', travelers: '', interest: '', optional_activity_ids: [], ...patch });

test('the enquiry block needs a name, an email and a short message; the rest is optional', () => {
	assert.deepEqual(validateEnquiry(values(), now), {});
	assert.ok(validateEnquiry(values({ full_name: 'x' }), now).full_name);
	assert.ok(validateEnquiry(values({ email: 'guest@' }), now).email);
	assert.ok(validateEnquiry(values({ message: 'Hi' }), now).message);
	assert.ok(validateEnquiry(values({ message: 'x'.repeat(5001) }), now).message);
	assert.ok(validateEnquiry(values({ phone: '0712 345 678' }), now).phone, 'a number needs its country code');
	assert.equal(validateEnquiry(values({ dial_code: '+255', phone: '0712 345 678' }), now).phone, undefined);
	assert.ok(validateEnquiry(values({ travelers: '0' }), now).travelers);
	assert.ok(validateEnquiry(values({ optional_activity_ids: ['not-a-uuid'] }), now).activities);
});

test('when: a date from today on, an upcoming month or “not sure”, never both', () => {
	assert.equal(validateEnquiry(values({ travel_date: '2027-07-14' }), now).travel, undefined);
	assert.equal(validateEnquiry(values({ travel_month: month.value }), now).travel, undefined);
	assert.equal(validateEnquiry(values({ travel_month: 'not_sure' }), now).travel, undefined);
	assert.ok(validateEnquiry(values({ travel_date: '2027-07-14', travel_month: month.value }), now).travel);
	assert.ok(validateEnquiry(values({ travel_date: '2025-01-01' }), now).travel);
	assert.ok(validateEnquiry(values({ travel_month: '2020-01' }), now).travel);
	assert.equal(isTravelDate('2027-02-30', now), false);
	assert.equal(isTravelDate('2026-11-26', now), true, 'a day of slack for time zones');
});

test('the booking message carries the visitor’s words, then what they chose', () => {
	assert.equal(travelLine({ travel_date: '2027-07-14', travel_month: '' }), 'Travel date: 14 July 2027');
	assert.equal(travelLine({ travel_date: '', travel_month: '2027-07' }), 'Travel month: July 2027');
	assert.equal(travelLine({ travel_date: '', travel_month: 'not_sure' }), 'Travel dates: not decided yet');
	assert.equal(enquiryMessage(values({ message: ' Two weeks in July. ', travel_month: '2027-07', interest: 'Great Migration safari' })), 'Two weeks in July.\n\nTravel month: July 2027\nInterest: Great Migration safari');
	assert.equal(enquiryMessage(values({ message: 'Hello there team', travelers: '4' })), 'Hello there team\n\nTravel dates: not decided yet\nTravelers: 4');
});
