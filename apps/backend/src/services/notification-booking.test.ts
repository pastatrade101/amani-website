import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

/**
 * The two emails a new lead sends: the team's alert and the traveller's
 * acknowledgement. A Plan my trip lead carries the whole plan in its message,
 * ending in a staff-only block of campaign and click ids that the team reads
 * and the traveller must never be sent.
 *
 * Nothing here reaches a real database or a real mail provider: these values
 * are set before any module loads (dotenv never overrides a variable already
 * set), the Supabase client's `from` answers every read with nothing, and
 * `fetch` stands in for Resend and records each email.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
process.env.RESEND_API_KEY = 'test-only';
process.env.SPECIALIST_EMAIL = 'team@key2africa.test';
process.env.EMAIL_ENABLED = 'true';

type Svc = typeof import('./notification.service');

const chain = () => {
  const q: Record<string, unknown> = {};
  for (const method of ['select', 'in', 'eq', 'is', 'order', 'limit']) q[method] = () => q;
  q.maybeSingle = async () => ({ data: null, error: null });
  q.single = async () => ({ data: null, error: null });
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve);
  return q;
};

const sent: { to: string; subject: string; text: string; html: string }[] = [];
let svc: Svc;

before(async () => {
  const { supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } };
  mock.method(supabase, 'from', () => chain());
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    assert.equal(url, 'https://api.resend.com/emails', 'only the mail provider is called');
    const body = JSON.parse(String(init.body));
    sent.push({ to: body.to[0], subject: body.subject, text: body.text, html: body.html });
    return new Response(JSON.stringify({ id: 'test' }), { status: 200 });
  });
  svc = await import('./notification.service');
});

after(() => mock.restoreAll());

beforeEach(() => {
  sent.length = 0;
});

/** A lead as the planner stores it (frontend lib/planner/compose.ts planLead). */
const plan = {
  id: 'b-plan',
  booking_code: 'GF-BKG-000210',
  full_name: 'Asha Mwangi',
  email: 'asha@example.test',
  phone: '+44 7700900123',
  tour_id: null,
  travel_date: null,
  number_of_adults: 2,
  number_of_children: 1,
  source: 'plan_my_trip',
  message: [
    'Trip plan K2A-1A2B3C4D: Tanzania, Kenya · July 2027 · 2 adults, 1 child',
    '',
    'Their message:',
    'Celebrating 40 years!',
    '',
    '— Trip plan —',
    'Countries: Tanzania, Kenya',
    'When: Flexible · July 2027',
    'Safari type: Private',
    'Travellers: Family · 2 adults, 1 child (age 8)',
    'Lives in: United Kingdom',
    '',
    '— For our team —',
    'Came from: google / cpc · Campaign: summer · gclid: abc123',
    'Planner opened from: destination_page'
  ].join('\n'),
  lead_context: {
    v: 1,
    form_type: 'plan_my_trip',
    page: { url: 'https://key2africa.example/plan-my-trip', title: 'Plan my safari' },
    answers: { destination_interest: 'Tanzania, Kenya', travel_month: 'July 2027', traveller_type: 'Family' }
  }
};

describe('a Plan my trip lead', () => {
  it('reaches the team with the whole plan, campaign block included, under its form label', async () => {
    await svc.sendBookingNotification(plan);
    const staff = sent.find((mail) => mail.to === 'team@key2africa.test');
    assert.ok(staff, 'the team is emailed');
    assert.equal(staff.subject, 'Plan my trip — Tanzania, Kenya');
    for (const line of ['Trip: Tanzania, Kenya', 'Travel month: July 2027', 'Countries: Tanzania, Kenya', 'Safari type: Private', 'Lives in: United Kingdom', 'gclid: abc123', 'Planner opened from: destination_page']) {
      assert.ok(staff.text.includes(line), line);
    }
    assert.match(staff.text, /Notes: Trip plan K2A-1A2B3C4D: Tanzania, Kenya/);
  });

  it('acknowledges the traveller with their plan, never the staff-only block', async () => {
    await svc.sendBookingNotification(plan);
    const own = sent.find((mail) => mail.to === 'asha@example.test');
    assert.ok(own, 'the traveller is emailed');
    assert.match(own.text, /Countries: Tanzania, Kenya/);
    assert.match(own.text, /Celebrating 40 years!/);
    for (const text of [own.text, own.html]) assert.doesNotMatch(text, /For our team|gclid|abc123|google \/ cpc|destination_page/);
  });

  it('cuts only that block: a lead without one reads back whole', () => {
    const lead = svc.travellerLead({ ...plan, source: 'tour_enquiry', message: 'Two weeks in July.\n\nTravel month: July 2027' });
    assert.match(lead.summary, /Notes: Two weeks in July\.\n\nTravel month: July 2027/);
    assert.doesNotMatch(svc.travellerLead(plan).summary, /abc123/);
    assert.match(svc.buildLeadFromBooking(plan).summary, /abc123/);
  });
});
