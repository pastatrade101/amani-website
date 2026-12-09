import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';

/**
 * The traveller's own view of their booking (the trip link). A Plan my trip
 * lead's message ends in a staff-only block of campaign and click ids, which
 * this view must leave out like everything else internal.
 *
 * Nothing here reaches a real database: these values are set before any module
 * loads (dotenv never overrides a variable already set), and the Supabase
 * client's `from` reads from the rows below.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  booking_requests: [
    {
      id: 'b-plan',
      deleted_at: null,
      booking_code: 'GF-BKG-000210',
      full_name: 'Asha Mwangi',
      tours: null,
      message: 'Trip plan K2A-1A2B3C4D: Tanzania\n\n— Trip plan —\nCountries: Tanzania\n\n— For our team —\nCame from: google / cpc · gclid: abc123'
    },
    { id: 'b-plain', deleted_at: null, booking_code: 'GF-BKG-000211', full_name: 'Sara Lee', tours: null, message: 'Two weeks in July.' },
    { id: 'b-none', deleted_at: null, booking_code: 'GF-BKG-000212', full_name: 'John Smith', tours: null, message: null }
  ],
  booking_payments: []
};

const query = (table: string) => {
  const filters: [string, unknown][] = [];
  const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
  const q = {
    select: () => q,
    order: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    is: (k: string, v: unknown) => (filters.push([k, v ?? null]), q),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve)
  };
  return q;
};

let svc: typeof import('./trip-portal.service');

before(async () => {
  const { supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } };
  mock.method(supabase, 'from', (table: string) => query(table));
  svc = await import('./trip-portal.service');
});

after(() => mock.restoreAll());

describe('the trip view', () => {
  it('shows a trip plan without its staff-only block', async () => {
    const view = await svc.getTripView('b-plan');
    assert.equal(view?.message, 'Trip plan K2A-1A2B3C4D: Tanzania\n\n— Trip plan —\nCountries: Tanzania');
  });

  it('leaves any other message as it was', async () => {
    assert.equal((await svc.getTripView('b-plain'))?.message, 'Two weeks in July.');
    assert.equal((await svc.getTripView('b-none'))?.message, null);
  });
});
