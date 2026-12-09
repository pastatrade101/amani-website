import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import type { Request, Response } from 'express';

/**
 * Plan my trip makes a lead through the public POST /api/bookings, as the
 * enquiry form does. The planner sends one idempotency key per page load, and
 * a repeat of it (a double tap, a retry after a slow network) must read as a
 * success to the traveller without storing a second lead.
 *
 * Nothing here reaches a real database or network: these values are set
 * before any module loads (dotenv never overrides a variable already set), the
 * Supabase client's `from` reads and writes the rows below, and `fetch` fails.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';

type Row = Record<string, unknown>;
type Handler = (req: Request, res: Response, next: (error?: unknown) => void) => void;

const tables: Record<string, Row[]> = {};
const inserted: { table: string; row: Row }[] = [];

/** The select / eq / is / insert / single chains these paths use, over `tables`. */
const query = (table: string) => {
  const filters: [string, unknown][] = [];
  let insertedRow: Row | null = null;
  const rows = () => (insertedRow ? [insertedRow] : (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v)));
  const q: Record<string, unknown> = {};
  for (const method of ['select', 'order', 'limit', 'gte', 'ilike', 'in', 'update']) q[method] = () => q;
  q.eq = (k: string, v: unknown) => (filters.push([k, v]), q);
  q.is = (k: string, v: unknown) => (filters.push([k, v ?? null]), q);
  q.insert = (row: Row) => {
    inserted.push({ table, row });
    insertedRow = { id: `${table}-new`, ...row };
    return q;
  };
  q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  q.single = async () => ({ data: rows()[0] ?? null, error: null });
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null, count: 0 }).then(resolve);
  return q;
};

/** Runs a route handler to its response; a thrown error fails the call. */
const call = (handler: Handler, body: Row) =>
  new Promise<{ status: number; body: { success: boolean; data: Row } }>((resolve, reject) => {
    let status = 200;
    const res = {
      status: (code: number) => ((status = code), res),
      json: (json: { success: boolean; data: Row }) => (resolve({ status, body: json }), res)
    } as unknown as Response;
    handler({ body, headers: {}, params: {}, query: {} } as unknown as Request, res, (error) => reject(error ?? new Error('next() without an error')));
  });

let createBooking: Handler;
let bookingCreateSchema: typeof import('../schemas/bookings.schema').bookingCreateSchema;

before(async () => {
  const { supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } };
  mock.method(supabase, 'from', (table: string) => query(table));
  mock.method(globalThis, 'fetch', async () => {
    throw new Error('no network in tests');
  });
  createBooking = (await import('./bookings.controller')).createBooking as Handler;
  bookingCreateSchema = (await import('../schemas/bookings.schema')).bookingCreateSchema;
});

after(() => mock.restoreAll());

beforeEach(() => {
  inserted.length = 0;
  tables.booking_requests = [];
});

/** What the planner posts (frontend lib/planner/compose.ts planLead), as the route's validation passes it on. */
const planBody = () =>
  bookingCreateSchema.parse({
    tour_id: null,
    full_name: 'Asha Mwangi',
    email: 'asha@example.test',
    phone: '+44 7700900123',
    travel_date: '2027-07-14',
    number_of_adults: 2,
    number_of_children: 1,
    message: 'Trip plan K2A-1A2B3C4D: Tanzania · From 14 Jul 2027 · 2 adults, 1 child\n\n— Trip plan —\nCountries: Tanzania',
    source: 'plan_my_trip',
    idempotency_key: 'plan_my_trip:1a2b3c4d000040008000000000000000',
    lead_context: {
      v: 1,
      form_type: 'plan_my_trip',
      page: { url: 'https://key2africa.example/plan-my-trip', title: 'Plan my safari' },
      answers: { destination_interest: 'Tanzania', traveller_type: 'Family' }
    }
  }) as unknown as Row;

describe('a Plan my trip lead', () => {
  it('is stored as a public plan_my_trip lead with its idempotency key and answers', async () => {
    const { status, body } = await call(createBooking, planBody());
    assert.equal(status, 201);
    assert.equal(body.success, true);
    const lead = inserted.find((entry) => entry.table === 'booking_requests')?.row;
    assert.ok(lead, 'a lead is stored');
    assert.equal(lead.source, 'plan_my_trip', 'a public source, not downgraded to website_booking_form');
    assert.equal(lead.idempotency_key, 'plan_my_trip:1a2b3c4d000040008000000000000000');
    assert.equal(lead.travel_date, '2027-07-14');
    assert.deepEqual([lead.number_of_adults, lead.number_of_children], [2, 1]);
    const context = lead.lead_context as Row;
    assert.equal(context.form_type, 'plan_my_trip');
    assert.deepEqual(context.answers, { destination_interest: 'Tanzania', traveller_type: 'Family' });
  });

  it('answers a repeat of the same page load with the lead it already made, as a success', async () => {
    tables.booking_requests = [{ id: 'b-first', booking_code: 'GF-BKG-000210', idempotency_key: 'plan_my_trip:1a2b3c4d000040008000000000000000', deleted_at: null }];
    const { status, body } = await call(createBooking, planBody());
    assert.equal(status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.id, 'b-first');
    assert.equal(inserted.filter((entry) => entry.table === 'booking_requests').length, 0, 'no second lead');
  });
});
