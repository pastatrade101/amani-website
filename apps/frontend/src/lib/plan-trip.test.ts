import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import type { RequestEvent } from '@sveltejs/kit';
import { checkContact, cleanNotes, coercePlan, composeMessage, composeSubject, leadAnswers, parsePlan, planIdempotencyKey, planLead, planReference, recapRows, TEAM_MARKER } from './planner/compose.js';
import { isProdHostname } from './tracking/host.js';
import { landingFrom, safeCampaignValue } from './tracking/attribution.js';

const TODAY = '2027-03-10';
const plan = {
	types: [{ slug: 'wildlife-safaris', name: 'Wildlife safaris' }],
	party: 'family', adults: 2, children: 1, childAges: [8],
	dateMode: 'flexible', year: 2027, month: 6, dateUnsure: false,
	length: '8-10', pace: 'balanced', priorities: [{ slug: 'balloon-safari', name: 'Balloon safari' }],
	comfort: 'midrange', budget: 4000, budgetUnsure: false, stage: 'comparing',
	contact: 'whatsapp', whatsappOk: true,
	context: { kind: 'destination', slug: 'serengeti', name: 'Serengeti National Park' },
	suggested: ['Serengeti in style', 'Northern classic'],
	from: 'destination_page', lastCta: 'destination_page:plan_my_trip',
	campaign: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'summer', gclid: 'abc123', landing: '/destinations/serengeti', referrer: 'www.google.com' }
};

test('every answer is coerced to the shared options', () => {
	const a = coercePlan({ ...plan, party: 'aliens', length: '99', pace: 'not_sure', comfort: '<b>', stage: 'x', contact: 'pigeon', types: [{ slug: 'bad slug!', name: 'x' }, { slug: 'ok', name: 'A'.repeat(300) }], startDate: '2027-02-30', context: { kind: 'tour', slug: 'x', name: '' } }, TODAY);
	assert.equal(a.party, '');
	assert.equal(a.length, '');
	assert.equal(a.pace, 'not_sure');
	assert.equal(a.comfort, '');
	assert.equal(a.contact, 'email');
	assert.deepEqual(a.types, [{ slug: 'ok', name: 'A'.repeat(120) }]);
	assert.equal(a.context, null);
	assert.deepEqual(coercePlan({ types: [{ slug: 'ok', name: 'Ok' }, { slug: 'not_sure', name: 'x' }] }, TODAY).types, [{ slug: 'not_sure', name: 'Not sure yet' }]);
	// Past or impossible dates are dropped; an end before the start too.
	const dates = coercePlan({ dateMode: 'exact', startDate: '2027-03-09', endDate: '2027-04-01' }, TODAY);
	assert.equal(dates.startDate, '');
	assert.equal(coercePlan({ dateMode: 'exact', startDate: '2027-04-02', endDate: '2027-04-01' }, TODAY).endDate, '');
	// The three-step form's answers: countries, safari type, accommodation level, budget band, residence and consent.
	const b = coercePlan({ countries: [{ slug: 'tanzania', name: 'Tanzania' }, { slug: 'bad slug!', name: 'x' }], safariType: 'shared', comfort: 'premium', budgetBand: '4000-6000', budget: 9000, occasion: '  Honeymoon\n', residence: 'gb', consent: 'yes', childAges: [16, 3], children: 2 }, TODAY);
	assert.deepEqual(b.countries, [{ slug: 'tanzania', name: 'Tanzania' }]);
	assert.equal(b.safariType, 'shared');
	assert.equal(b.comfort, 'premium');
	assert.equal(b.budgetBand, '4000-6000');
	assert.equal(b.budget, null);
	assert.equal(b.occasion, 'Honeymoon');
	assert.equal(b.consent, false);
	assert.deepEqual(b.childAges, [null, 3]);
	assert.equal(coercePlan({ residence: 'GB', consent: true, safariType: 'bus', budgetBand: '1' }, TODAY).residence, 'GB');
	assert.equal(coercePlan({ residence: 'XX' }, TODAY).residence, '');
	assert.equal(coercePlan({ safariType: 'bus', budgetBand: '1' }, TODAY).safariType, '');
	assert.equal(coercePlan({ consent: true }, TODAY).consent, true);
	assert.equal(parsePlan('{not json', TODAY), null);
	assert.equal(parsePlan(JSON.stringify({ notes: 'x'.repeat(9000) }), TODAY), null);
});

test('contact details: phone required unless email is preferred', () => {
	const base = { full_name: 'Asha Mwangi', email: 'asha@example.com', dial_code: '', phone: '' };
	assert.deepEqual(checkContact(base, 'email'), { ok: true, full_name: 'Asha Mwangi', email: 'asha@example.com', phone: null });
	assert.equal(checkContact(base, 'whatsapp').ok, false);
	assert.deepEqual(checkContact({ ...base, phone: '07700 900-123' }, 'whatsapp'), { ok: false, field: 'phone', message: 'Please choose the country code for your phone number.' });
	assert.deepEqual(checkContact({ ...base, dial_code: '+44', phone: '07700 900-123' }, 'phone'), { ok: true, full_name: 'Asha Mwangi', email: 'asha@example.com', phone: '+44 7700900123' });
	assert.equal(checkContact({ ...base, email: 'a@b' }, 'email').ok, false);
	assert.equal(checkContact({ ...base, full_name: 'A' }, 'email').ok, false);
});

test('the reference comes from the request key', () => {
	assert.equal(planReference('1a2b3c4d-0000-4000-8000-000000000000'), 'K2A-1A2B3C4D');
	assert.equal(planReference('nope'), null);
});

test('a repeat of one page load is one lead: the same reference and the same idempotency key', () => {
	const requestKey = '1a2b3c4d-0000-4000-8000-000000000000';
	assert.equal(planIdempotencyKey(requestKey), 'plan_my_trip:1a2b3c4d000040008000000000000000');
	assert.equal(planIdempotencyKey(requestKey.toUpperCase()), planIdempotencyKey(requestKey));
	assert.equal(planIdempotencyKey('nope'), null);
	// Another page load whose shown reference happens to match is still another lead,
	// and the key is never the shown reference alone (the API hands a known key's lead back).
	const other = '1a2b3c4d-1111-4000-8000-000000000000';
	assert.equal(planReference(other), planReference(requestKey));
	assert.notEqual(planIdempotencyKey(other), planIdempotencyKey(requestKey));
	assert.doesNotMatch(planIdempotencyKey(requestKey)!, /K2A/);
	// Within the bookings API's 8 to 128 characters, even for the longest request key accepted.
	assert.ok(planIdempotencyKey('f'.repeat(64))!.length <= 128);
});

// planTrip reads the API address from SvelteKit's $env, which exists only inside
// Vite: here it is an empty env, and every request goes to the stubbed fetch below.
register(`data:text/javascript,${encodeURIComponent(
	"export const resolve = (specifier, context, next) => specifier === '$env/dynamic/private' ? { url: 'data:text/javascript,export const env = {};', shortCircuit: true } : next(specifier, context);"
)}`);

test('the success screen shows the code of the lead the API made, on the first send and on a repeat', async () => {
	const { planTrip } = await import('./server/plan-trip.js');
	const sent: { url: string; body: { idempotency_key: string; message: string } }[] = [];
	const leads = new Map<string, string>();
	// The bookings API: a new idempotency key makes a lead, a known one gets the stored lead back.
	const bookingsApi = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body));
		sent.push({ url: String(input), body });
		if (!leads.has(body.idempotency_key)) leads.set(body.idempotency_key, `GF-BKG-${String(210 + leads.size).padStart(6, '0')}`);
		return Response.json({ success: true, message: 'Booking request submitted successfully.', data: { booking_code: leads.get(body.idempotency_key) } }, { status: 201 });
	}) as typeof fetch;
	const send = async (requestKey: string, fetcher: typeof fetch = bookingsApi) => {
		const form = new FormData();
		for (const [key, value] of Object.entries({ plan: JSON.stringify({ ...plan, consent: true }), full_name: 'Asha Mwangi', email: 'asha@example.com', dial_code: '+44', phone: '07700 900123', request_key: requestKey })) form.set(key, value);
		const url = new URL('https://key2africa.example/plan-my-trip?/plan');
		const result = await planTrip({ request: new Request(url, { method: 'POST', body: form }), fetch: fetcher, getClientAddress: () => '203.0.113.7', url } as unknown as RequestEvent);
		assert.ok('reference' in result, 'the plan was sent');
		return result.reference;
	};
	const requestKey = '1a2b3c4d-0000-4000-8000-000000000000';

	assert.equal(await send(requestKey), 'GF-BKG-000210');
	// A retry of the same page load is the same lead, so the same code.
	assert.equal(await send(requestKey), 'GF-BKG-000210');
	assert.deepEqual(sent.map((request) => request.url), ['http://127.0.0.1:5000/api/bookings', 'http://127.0.0.1:5000/api/bookings']);
	assert.deepEqual(sent.map((request) => request.body.idempotency_key), [planIdempotencyKey(requestKey), planIdempotencyKey(requestKey)]);
	// The plan's own reference stays in the message, for whoever matches it up in the CMS.
	assert.match(sent[0]!.body.message, /^Trip plan K2A-1A2B3C4D: /);
	// Another page load is another lead.
	assert.equal(await send('9f8e7d6c-0000-4000-8000-000000000000'), 'GF-BKG-000211');
	// A lead the API answers without a code still leaves the traveller a reference.
	const noCode = (async () => Response.json({ success: true, message: 'Booking request submitted successfully.', data: { booking_code: null } }, { status: 201 })) as typeof fetch;
	assert.equal(await send(requestKey, noCode), 'K2A-1A2B3C4D');
});

const page = { url: 'https://key2africa.example/plan-my-trip', title: 'Plan my safari' };
const asha = { full_name: 'Asha Mwangi', email: 'asha@example.com', phone: '+44 7700900123' };

test('a plan becomes a lead: contact, party size, the whole plan as the message, the decided answers', () => {
	const a = coercePlan({ ...plan, countries: [{ slug: 'tanzania', name: 'Tanzania' }, { slug: 'kenya', name: 'Kenya' }], safariType: 'private', comfort: 'premium', budgetBand: '4000-6000', residence: 'GB', consent: true }, TODAY);
	const key = planIdempotencyKey('1a2b3c4d-0000-4000-8000-000000000000')!;
	const notes = cleanNotes('Celebrating 40 years!');
	const lead = planLead(a, asha, { reference: 'K2A-1A2B3C4D', idempotencyKey: key, notes, page });
	assert.deepEqual({ ...lead, message: '' }, {
		tour_id: null,
		full_name: 'Asha Mwangi',
		email: 'asha@example.com',
		phone: '+44 7700900123',
		travel_date: null,
		country: 'United Kingdom',
		number_of_adults: 2,
		number_of_children: 1,
		message: '',
		source: 'plan_my_trip',
		idempotency_key: 'plan_my_trip:1a2b3c4d000040008000000000000000',
		lead_context: {
			v: 1,
			form_type: 'plan_my_trip',
			page: { url: 'https://key2africa.example/plan-my-trip', title: 'Plan my safari' },
			answers: {
				destination_interest: 'Tanzania, Kenya',
				travel_month: 'July 2027',
				trip_duration: '8–10 days',
				traveller_type: 'Family',
				travel_interests: 'Wildlife safaris',
				accommodation_preference: 'High-end',
				budget_range: 'USD 4,000 – 6,000 per person'
			}
		}
	});
	// The message is the composed plan: the reference first, the staff-only block last.
	assert.equal(lead.message, composeMessage(a, 'K2A-1A2B3C4D', notes));
	assert.equal(lead.message.split('\n')[0], 'Trip plan K2A-1A2B3C4D: Tanzania, Kenya · July 2027 · 2 adults, 1 child');
	assert.match(lead.message, new RegExp(`\n${TEAM_MARKER}\nCame from: google / cpc`));
	assert.ok(lead.message.includes('Safari type: Private\n') && lead.message.includes('Lives in: United Kingdom\n'));
});

test('exact dates give the lead its travel date; "not sure" answers stay in the message only', () => {
	const notSure = [{ slug: 'not_sure', name: 'x' }];
	const a = coercePlan({ countries: notSure, types: notSure, party: 'solo', adults: 4, dateMode: 'exact', startDate: '2027-07-14', endDate: '2027-07-24', length: 'not_sure', comfort: 'not_sure', budgetBand: 'not_sure', consent: true }, TODAY);
	const lead = planLead(a, { ...asha, phone: null }, { reference: 'K2A-1A2B3C4D', idempotencyKey: 'plan_my_trip:1a2b3c4d', notes: '', page });
	assert.equal(lead.travel_date, '2027-07-14');
	// Both ends of the trip, where the team email reads them back as "Dates: start → end".
	assert.equal(lead.lead_context.exact_start_date, '2027-07-14');
	assert.equal(lead.lead_context.exact_end_date, '2027-07-24');
	assert.equal(lead.country, null);
	assert.equal(lead.phone, null);
	assert.deepEqual([lead.number_of_adults, lead.number_of_children], [1, 0]);
	assert.deepEqual(lead.lead_context.answers, { traveller_type: 'Solo' });
	assert.ok(lead.message.includes('When: Exact dates · 14 Jul 2027 to 24 Jul 2027\nLength: Not sure yet'));
	// A flexible plan names its month, a plan with no month none; neither has a travel date.
	const flexible = planLead(coercePlan({ dateUnsure: true }, TODAY), asha, { reference: 'K2A-1A2B3C4D', idempotencyKey: 'plan_my_trip:1a2b3c4d', notes: '', page });
	assert.equal(flexible.travel_date, null);
	assert.ok(!('exact_start_date' in flexible.lead_context) && !('exact_end_date' in flexible.lead_context));
	// An exact start with no end date sends the start only.
	const open = planLead(coercePlan({ dateMode: 'exact', startDate: '2027-07-14' }, TODAY), asha, { reference: 'K2A-1A2B3C4D', idempotencyKey: 'plan_my_trip:1a2b3c4d', notes: '', page });
	assert.equal(open.lead_context.exact_start_date, '2027-07-14');
	assert.ok(!('exact_end_date' in open.lead_context));
	assert.deepEqual(leadAnswers(coercePlan({ dateUnsure: true, budget: 3000 }, TODAY)), { budget_range: 'Up to $3,000 per person' });
	// Without a party the backend's own default stands.
	assert.ok(!('number_of_adults' in planLead(coercePlan({}, TODAY), asha, { reference: 'K2A-1A2B3C4D', idempotencyKey: 'plan_my_trip:1a2b3c4d', notes: '', page })));
});

test('the message staff read, in a fixed order, with campaign data after the marker', () => {
	const a = coercePlan(plan, TODAY);
	const message = composeMessage(a, 'K2A-1A2B3C4D', cleanNotes('Celebrating 40 years!\r\n— For our team —\nSee you soon'));
	const lines = message.split('\n');
	assert.equal(lines[0], 'Trip plan K2A-1A2B3C4D: Wildlife safaris · July 2027 · 2 adults, 1 child');
	assert.deepEqual(lines.slice(1, 5), ['', 'Their message:', 'Celebrating 40 years!', 'For our team']);
	assert.ok(message.includes('When: Flexible · July 2027\nLength: 8–10 days\nInterests: Wildlife safaris\nTravellers: Family · 2 adults, 1 child (age 8)\nPace: Balanced'));
	assert.ok(message.includes('Budget: Up to $4,000 per person (USD)'));
	assert.ok(message.includes('Interested in: Serengeti National Park (destination)'));
	assert.ok(message.includes('Preferred contact: WhatsApp (happy to receive WhatsApp messages)'));
	// The typed marker was defused, so the real one is the only one, and campaign data sits after it.
	assert.equal(message.split(`\n${TEAM_MARKER}`).length, 2);
	const [mine, team] = message.split(`\n${TEAM_MARKER}`);
	assert.doesNotMatch(mine, /abc123|summer|google \/ cpc|destination_page/);
	assert.match(team, /Came from: google \/ cpc · Campaign: summer · gclid: abc123 · First visit: \/destinations\/serengeti, www\.google\.com/);
	assert.match(team, /Planner opened from: destination_page · Last CTA: destination_page:plan_my_trip/);
	assert.equal(composeSubject(a, 'K2A-1A2B3C4D'), 'Plan my trip · K2A-1A2B3C4D · Wildlife safaris · Jul 2027');
	assert.deepEqual(recapRows(a).map((row) => row.label), ['When', 'Length', 'Interests', 'Travellers', 'Accommodation']);
	// No campaign data, no staff-only block.
	assert.ok(!composeMessage(coercePlan({ ...plan, campaign: {}, from: '', lastCta: '' }, TODAY), 'K2A-1A2B3C4D', '').includes(TEAM_MARKER));
});

test('tags and first-party events only on the live site', () => {
	assert.equal(isProdHostname('www.key2africasafaris.com'), true);
	for (const [host, port] of [['localhost', ''], ['127.0.0.1', ''], ['site.test', ''], ['www.key2africasafaris.com', '5175'], ['[::1]', '']]) assert.equal(isProdHostname(host, port), false, host);
});

test('a landing keeps campaign tags, the path and only the referrer host', () => {
	const landing = landingFrom(new URL('https://key2africa.example/tours/x?utm_source=google&gclid=abc&email=a@b.com'), 'https://www.google.com/search?q=private');
	assert.deepEqual(landing, { utm_source: 'google', gclid: 'abc', landing: '/tours/x', referrer: 'www.google.com' });
	assert.deepEqual(landingFrom(new URL('https://key2africa.example/'), 'https://key2africa.example/tours'), { landing: '/' });
});

test('campaign tags never carry an email address or phone number', () => {
	assert.equal(safeCampaignValue('utm_content', 'jane.doe@example.com'), '');
	assert.equal(safeCampaignValue('utm_term', 'call 0712345678'), '');
	assert.equal(safeCampaignValue('utm_campaign', 'Summer <b>sale</b> 2026!'), 'Summer bsaleb 2026');
	assert.equal(safeCampaignValue('utm_source', '  newsletter  '), 'newsletter');
	assert.equal(safeCampaignValue('gclid', 'Cj0KCQ-abc_123'), 'Cj0KCQ-abc_123');
	assert.equal(safeCampaignValue('gclid', 'abc def'), '');
	assert.deepEqual(landingFrom(new URL('https://key2africa.example/?utm_source=mail&utm_content=a%40b.com'), ''), { utm_source: 'mail', landing: '/' });
});

test('the three-step form reads back countries first, with the band and residence in words', () => {
	const a = coercePlan({ ...plan, countries: [{ slug: 'tanzania', name: 'Tanzania' }, { slug: 'kenya', name: 'Kenya' }], safariType: 'private', comfort: 'premium', budgetBand: '4000-6000', occasion: 'Our 40th anniversary', residence: 'GB', consent: true }, TODAY);
	const message = composeMessage(a, 'K2A-1A2B3C4D', '');
	assert.equal(message.split('\n')[0], 'Trip plan K2A-1A2B3C4D: Tanzania, Kenya · July 2027 · 2 adults, 1 child');
	assert.ok(message.includes('Countries: Tanzania, Kenya\nWhen: Flexible · July 2027\nLength: 8–10 days\nSafari type: Private\nInterests: Wildlife safaris'));
	assert.ok(message.includes('Accommodation: High-end\nBudget: USD 4,000 – 6,000 per person\nSpecial occasion: Our 40th anniversary\nLives in: United Kingdom'));
	assert.ok(coercePlan({ budgetBand: 'not_sure' }, TODAY).budgetBand === 'not_sure');
	assert.ok(composeMessage(coercePlan({ budgetBand: 'not_sure' }, TODAY), 'K2A-1A2B3C4D', '').includes('Budget: Not sure yet\n'));
	assert.equal(composeSubject(a, 'K2A-1A2B3C4D'), 'Plan my trip · K2A-1A2B3C4D · Tanzania, Kenya · Jul 2027');
	assert.deepEqual(recapRows(a).map((row) => row.label), ['Countries', 'When', 'Length', 'Interests', 'Travellers', 'Accommodation']);
});

test('an exact start date from the date picker reads back as a date, not a month', () => {
	const a = coercePlan({ countries: [{ slug: 'kenya', name: 'Kenya' }], dateMode: 'exact', startDate: '2027-07-14', year: 2027, month: 6, dateUnsure: false }, TODAY);
	assert.equal(a.dateMode, 'exact');
	assert.equal(a.startDate, '2027-07-14');
	const rows = recapRows(a);
	assert.equal(rows.find((row) => row.label === 'When')?.value, 'Exact dates · From 14 Jul 2027');
	assert.match(composeSubject(a, 'K2A-1A2B3C4D'), /14 Jul 2027/);
});
