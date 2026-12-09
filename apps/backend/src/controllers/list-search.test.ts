import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import type { Request, Response } from 'express';

/**
 * The searches the Makutano Sites phone app sends (leads, quotations, payments,
 * WhatsApp chats), the website's public tour search and the CMS lists all
 * reach a PostgREST or() filter. A bracket or a comma in what was typed must
 * not end that filter early: '+44 (0) 7…' and 'Smith (UK)' were a 500 on the
 * leads list, and 'Serengeti)' on the public GET /api/tours.
 *
 * Nothing here reaches a real database: these values are set before any module
 * loads (dotenv never overrides a variable already set), and the Supabase
 * client's `from` is replaced by a chain that records each or() and returns
 * no rows.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';

type Handler = (req: Request, res: Response, next: (error?: unknown) => void) => void;

const filters: string[] = [];

const chain = () => {
  const q: Record<string, unknown> = {};
  for (const method of ['select', 'update', 'is', 'eq', 'in', 'not', 'lt', 'gte', 'lte', 'order', 'limit', 'range']) {
    q[method] = () => q;
  }
  q.or = (filter: string) => (filters.push(filter), q);
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve);
  return q;
};

/** Runs a route handler to its response; a thrown error fails the call. */
const call = (handler: Handler, query: Record<string, string>) =>
  new Promise<unknown>((resolve, reject) => {
    const res = { status: () => res, json: (body: unknown) => (resolve(body), res) } as unknown as Response;
    handler({ query, headers: {}, params: {} } as unknown as Request, res, (error) => reject(error ?? new Error('next() without an error')));
  });

/** The conditions of an or() filter as PostgREST splits them: by comma, up to the closing bracket. */
const conditions = (filter: string) => {
  const inner = `${filter})`;
  const close = inner.search(/\)/);
  assert.equal(close, inner.length - 1, `the group closes early: ${filter}`);
  return inner.slice(0, close).split(',');
};

let routes: Record<string, [Handler, string[]]>;

before(async () => {
  const { supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } };
  mock.method(supabase, 'from', () => chain());
  const bookings = await import('./bookings.controller');
  const quotations = await import('./quotations.controller');
  const payments = await import('./payments.controller');
  const whatsapp = await import('./whatsapp.controller');
  const tours = await import('./tours.controller');
  const contact = await import('./contact.controller');
  const itineraries = await import('./itineraries.controller');
  const auditLogs = await import('./audit-logs.controller');
  const settings = await import('./settings.controller');
  routes = {
    leads: [bookings.listBookings as Handler, ['booking_code', 'full_name', 'email', 'phone', 'country', 'message']],
    quotations: [quotations.listQuotations as Handler, ['quote_code', 'customer_name', 'title']],
    payments: [payments.listPayments as Handler, ['transaction_reference', 'payment_provider', 'payment_method']],
    chats: [whatsapp.listConversations as Handler, ['visitor_name', 'visitor_phone']],
    tours: [tours.listTours as Handler, ['title', 'short_description', 'full_description']],
    'contact messages': [contact.listContactMessages as Handler, ['full_name', 'email', 'phone', 'subject', 'message']],
    itineraries: [itineraries.listItineraries as Handler, ['title', 'description', 'accommodation', 'meals', 'activities']],
    'audit logs': [auditLogs.listAuditLogs as Handler, ['action', 'entity_type', 'entity_id']],
    settings: [settings.listSettings as Handler, ['setting_key', 'description']]
  };
});

after(() => mock.restoreAll());

beforeEach(() => {
  filters.length = 0;
});

describe('list searches with brackets and commas', () => {
  const names = ['leads', 'quotations', 'payments', 'chats', 'tours', 'contact messages', 'itineraries', 'audit logs', 'settings'];
  for (const name of names) {
    it(`${name}: one condition per column, whatever was typed`, async () => {
      const [handler, columns] = routes[name]!;
      for (const search of ['+44 (0) 7700 900123', 'Smith (UK)', 'Smith, John', 'Serengeti)', 'K2A-2026-0042']) {
        filters.length = 0;
        await call(handler, { search });
        assert.equal(filters.length, 1, search);
        assert.deepEqual(
          conditions(filters[0]!).map((c) => c.split('.ilike.')[0]),
          columns,
          search
        );
      }
    });
  }

  it('keeps a plain search exactly as typed', async () => {
    await call(routes.leads![0], { search: 'amina.juma@example.test' });
    assert.ok(filters[0]!.startsWith('booking_code.ilike.%amina.juma@example.test%,'));
  });

  it('adds no filter for an empty search', async () => {
    await call(routes.leads![0], { search: '  ' });
    assert.equal(filters.length, 0);
  });
});
