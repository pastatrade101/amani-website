import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

/**
 * Notifications on the team's Makutano Sites phones.
 *
 * Nothing here reaches a real database or a real Connect: these values are set
 * before any module loads (dotenv never overrides a variable already set), the
 * Supabase client's `from` is replaced by a tiny in-memory reader, and `fetch`
 * by a stand-in for Connect's API that records what it was asked.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
process.env.MAKUTANO_API_URL = 'https://connect.invalid';
process.env.MAKUTANO_API_KEY = 'test-only';

type Row = Record<string, unknown>;
type Svc = typeof import('./site-app-push.service');
type Connect = typeof import('./makutano-connect.service');

const tables: Record<string, Row[]> = {};

/** Just the select / eq / is / maybeSingle / await chain these paths use. */
const query = (table: string) => {
  const filters: [string, unknown][] = [];
  const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    is: (k: string, v: unknown) => (filters.push([k, v ?? null]), q),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve)
  };
  return q;
};

const calls: { method: string; path: string; body: any; key: string | null }[] = [];
let svc: Svc;
let connect: Connect;

before(async () => {
  const { supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } };
  mock.method(supabase, 'from', (table: string) => query(table));
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method: init.method ?? 'GET', path: String(url).replace('https://connect.invalid/api/v1', ''), body, key: headers['Idempotency-Key'] ?? null });
    const data = String(url).endsWith('/site-app/devices')
      ? init.method === 'DELETE' ? { removed: true } : { topics: body.topics }
      : { devices: 1, sent: 1, pruned: 0 };
    return new Response(JSON.stringify({ success: true, data }), { status: 200 });
  });
  svc = await import('./site-app-push.service');
  connect = await import('./makutano-connect.service');
});

after(() => mock.restoreAll());

beforeEach(() => {
  calls.length = 0;
  delete process.env.WHATSAPP_TRANSPORT;
  tables.admin_users = [
    { id: 'u-owner', role: 'super_admin', is_active: true, deleted_at: null },
    { id: 'u-sales', role: 'admin', is_active: true, deleted_at: null },
    { id: 'u-gone', role: 'admin', is_active: false, deleted_at: null },
    // Removed from the team: a delete only sets deleted_at, is_active stays true.
    { id: 'u-removed', role: 'admin', is_active: true, deleted_at: '2026-12-08T09:00:00.000Z' },
    // Rates & contracts: reads quotations, not bookings.
    { id: 'u-rates', role: 'rates_manager', is_active: true, deleted_at: null }
  ];
  tables.tours = [{ id: 't-1', title: 'Serengeti Migration Safari' }];
  tables.quotations = [
    { id: 'q-1', public_token: 'tok-'.padEnd(32, 'x'), deleted_at: null, customer_name: 'Amina Juma', title: '7-day Northern Circuit', quote_code: 'Q-0012', revision: 2 }
  ];
});

describe('what a phone may hear about', () => {
  it('follows the role, and asks for chats only while WhatsApp runs through Connect', () => {
    assert.deepEqual(svc.pushTopicsFor('super_admin'), ['enquiries', 'quotes', 'mail']);
    assert.deepEqual(svc.pushTopicsFor('viewer'), ['enquiries', 'quotes']); // no mail.view
    assert.deepEqual(svc.pushTopicsFor('rates_manager'), ['quotes']); // quotations.view without bookings.view
    process.env.WHATSAPP_TRANSPORT = 'makutano';
    assert.deepEqual(svc.pushTopicsFor('super_admin'), ['enquiries', 'quotes', 'chats', 'mail']);
  });

  it('reaches only active people whose role sees bookings', async () => {
    const audience = await svc.pushAudience('enquiries');
    assert.ok(audience.includes('u-owner'));
    assert.ok(!audience.includes('u-gone'));
  });

  it('never reaches someone removed from the team', async () => {
    assert.ok(!(await svc.pushAudience('enquiries')).includes('u-removed'));
    assert.ok(!(await svc.pushAudience('quotes')).includes('u-removed'));
  });

  it('follows bookings.view for enquiries and quotations.view for quotes', async () => {
    assert.deepEqual(await svc.pushAudience('enquiries'), ['u-owner', 'u-sales']);
    assert.deepEqual(await svc.pushAudience('quotes'), ['u-owner', 'u-sales', 'u-rates']);
  });
});

describe('pushes', () => {
  it('tells the team about a new enquiry, naming the trip', async () => {
    await svc.pushNewEnquiry({ id: 'b-1', full_name: 'Amina Juma', email: 'amina@example.test', tour_id: 't-1', source: 'website_booking_form' });
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.equal(call!.path, '/site-app/push');
    assert.equal(call!.key, 'k2a-push-enquiry-b-1');
    assert.deepEqual(
      { ...call!.body, siteUserIds: undefined },
      {
        topic: 'enquiries',
        title: 'New enquiry',
        body: 'Amina Juma · Serengeti Migration Safari',
        target: { type: 'lead', id: 'b-1' },
        tag: 'lead-b-1',
        siteUserIds: undefined
      }
    );
    assert.deepEqual(call!.body.siteUserIds, ['u-owner', 'u-sales']);
  });

  it('names the travel advisor, and never shows its placeholder email', async () => {
    await svc.pushNewEnquiry({ id: 'b-2', full_name: '', email: 'pending@key2africa.local', source: 'ai_travel_advisor' });
    assert.equal(calls[0]!.body.title, 'New enquiry from the travel advisor');
    assert.equal(calls[0]!.body.body, 'A website visitor · General enquiry');
  });

  it('says what a trip plan is about: where, when and who, as no tour names it', async () => {
    const plan = { full_name: 'Asha Mwangi', email: 'asha@example.test', tour_id: null, source: 'plan_my_trip', number_of_adults: 2, number_of_children: 1 };
    await svc.pushNewEnquiry({ ...plan, id: 'b-4', lead_context: { v: 1, form_type: 'plan_my_trip', answers: { destination_interest: 'Tanzania, Kenya', travel_month: 'July 2027' } } });
    await svc.pushNewEnquiry({ ...plan, id: 'b-5', travel_date: '2027-07-14', number_of_children: 0, lead_context: { answers: {} } });
    await svc.pushNewEnquiry({ ...plan, id: 'b-6', number_of_adults: 0, number_of_children: 0, lead_context: {} });
    assert.deepEqual(
      calls.map((c) => [c.body.title, c.body.body, c.key]),
      [
        ['New trip plan', 'Asha Mwangi · Tanzania, Kenya · July 2027 · 2 adults, 1 child', 'k2a-push-enquiry-b-4'],
        ['New trip plan', 'Asha Mwangi · 14 Jul 2027 · 2 adults', 'k2a-push-enquiry-b-5'],
        ['New trip plan', 'Asha Mwangi · Trip plan', 'k2a-push-enquiry-b-6']
      ]
    );
    // A plan is a lead like any other: it reaches whoever sees bookings.
    assert.deepEqual(calls[0]!.body.siteUserIds, ['u-owner', 'u-sales']);
  });

  it('keys quote pushes by revision and event, so a retry never buzzes twice', async () => {
    await svc.pushQuoteViewed('tok-'.padEnd(32, 'x'));
    await svc.pushQuoteEvent(tables.quotations![0]!, 'changes_requested', '2026-12-07T10:00:00.000Z');
    assert.deepEqual(
      calls.map((c) => [c.body.title, c.body.body, c.body.target.id, c.key]),
      [
        ['Quote opened', 'Amina Juma · 7-day Northern Circuit', 'q-1', 'k2a-push-quote-q-1-r2-viewed'],
        ['Changes requested on a quote', 'Amina Juma · 7-day Northern Circuit', 'q-1', 'k2a-push-quote-q-1-r2-changes_requested-2026-12-07T10:00:00.000Z']
      ]
    );
    // A quote push reaches whoever may open the quote, not whoever sees bookings.
    assert.deepEqual(calls[0]!.body.siteUserIds, ['u-owner', 'u-sales', 'u-rates']);
  });

  it('stays quiet without a Connect key, and for a link it cannot find', async () => {
    await svc.pushQuoteViewed('unknown-token-unknown-token-xx');
    const key = process.env.MAKUTANO_API_KEY;
    process.env.MAKUTANO_API_KEY = '';
    try {
      await svc.pushNewEnquiry({ id: 'b-3', full_name: 'Amina Juma' });
    } finally {
      process.env.MAKUTANO_API_KEY = key;
    }
    assert.equal(calls.length, 0);
  });
});

describe('the device calls to Connect', () => {
  it('registers with the topics given, and forgets by token with a JSON body', async () => {
    const r = await connect.registerSiteAppDevice({ token: 't'.repeat(40), platform: 'android', siteUserId: 'u-owner', topics: ['enquiries', 'quotes'] });
    assert.deepEqual(r, { topics: ['enquiries', 'quotes'] });
    assert.equal(await connect.removeSiteAppDevice('t'.repeat(40)), true);
    assert.deepEqual(
      calls.map((c) => [c.method, c.path, c.body.token]),
      [
        ['POST', '/site-app/devices', 't'.repeat(40)],
        ['DELETE', '/site-app/devices', 't'.repeat(40)]
      ]
    );
  });
});
