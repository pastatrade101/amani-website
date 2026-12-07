import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

/**
 * Chats arriving through Makutano Connect.
 *
 * Nothing here reaches a real database or a real Connect: these values are set
 * before any module loads (dotenv never overrides a variable already set), the
 * Supabase client's `from` is replaced by an in-memory store, and `fetch` by a
 * stand-in for Connect's API.
 */
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
process.env.MAKUTANO_API_URL = 'https://connect.invalid';
process.env.MAKUTANO_API_KEY = 'test-only';
process.env.CONNECT_WEBHOOK_SECRET = 'whsec_test_only';

type Svc = typeof import('./connect-whatsapp-events.service');
type Ctl = typeof import('../controllers/connect-webhook.controller');
let svc: Svc;
let ctl: Ctl;
let supabase: { from: (table: string) => unknown };

// ── An in-memory stand-in for the few PostgREST calls these paths make ──────

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  unique: Record<string, string[]> = {
    whatsapp_webhook_events: ['event_key'],
    whatsapp_messages: ['wa_message_id'],
    whatsapp_contacts: ['wa_id']
  };
  seq = 0;
  failInsertInto = new Set<string>();
  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }
  from(table: string) {
    return new FakeQuery(this, table);
  }
}

const shape = (list: Row[], mode: 'many' | 'maybe' | 'single') => {
  if (mode === 'many') return { data: list, error: null };
  if (mode === 'maybe') return { data: list[0] ?? null, error: null };
  return list[0] ? { data: list[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
};

class FakeQuery {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private filters: Array<(row: Row) => boolean> = [];
  private payload: any;
  private max?: number;
  constructor(private db: FakeDb, private table: string) {}
  select() {
    return this;
  }
  insert(row: Row | Row[]) {
    this.op = 'insert';
    this.payload = row;
    return this;
  }
  update(patch: Row) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  not(column: string, _op: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) !== value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  ilike(column: string, value: string) {
    this.filters.push((row) => String(row[column] ?? '').toLowerCase() === value.toLowerCase());
    return this;
  }
  order() {
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  maybeSingle() {
    return this.run('maybe');
  }
  single() {
    return this.run('single');
  }
  then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
    return this.run('many').then(resolve, reject);
  }
  private async run(mode: 'many' | 'maybe' | 'single') {
    const rows = this.db.rows(this.table);
    if (this.op === 'insert') {
      if (this.db.failInsertInto.has(this.table)) return { data: null, error: { code: 'XX000', message: 'boom' } };
      const created: Row[] = [];
      for (const item of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        for (const column of this.db.unique[this.table] ?? []) {
          if (item[column] != null && rows.some((row) => row[column] === item[column])) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } };
          }
        }
        this.db.seq += 1;
        const row = { id: `${this.table}-${this.db.seq}`, created_at: new Date(Date.now() + this.db.seq).toISOString(), ...item };
        rows.push(row);
        created.push(row);
      }
      return shape(created, mode);
    }
    const matched = rows.filter((row) => this.filters.every((keep) => keep(row)));
    if (this.op === 'update') {
      for (const row of matched) Object.assign(row, this.payload);
      return shape(matched, mode);
    }
    if (this.op === 'delete') {
      this.db.tables[this.table] = rows.filter((row) => !matched.includes(row));
      return { data: null, error: null };
    }
    return shape(this.max ? matched.slice(0, this.max) : matched, mode);
  }
}

// ── A stand-in for Connect's API ────────────────────────────────────────────

type ConnectRoute = (url: string) => { status: number; body: unknown } | Error;
let connectRoute: ConnectRoute = () => new Error('Connect was not expected to be called.');
let connectCalls: string[] = [];

let db: FakeDb;

before(async () => {
  ({ supabase } = (await import('../config/supabase')) as unknown as { supabase: { from: (t: string) => unknown } });
  svc = await import('./connect-whatsapp-events.service');
  ctl = await import('../controllers/connect-webhook.controller');
});

beforeEach(() => {
  db = new FakeDb();
  connectCalls = [];
  connectRoute = () => new Error('Connect was not expected to be called.');
  mock.method(supabase, 'from', (table: string) => db.from(table));
  mock.method(globalThis, 'fetch', async (url: string) => {
    connectCalls.push(String(url));
    const answer = connectRoute(String(url));
    if (answer instanceof Error) throw answer;
    return { status: answer.status, json: async () => answer.body } as unknown as Response;
  });
});

afterEach(() => mock.restoreAll());
after(() => mock.restoreAll());

const NOW = Date.parse('2026-12-07T10:00:00.000Z');
const recent = new Date(NOW - 5_000).toISOString();
const old = new Date(NOW - 10 * 60_000).toISOString();

const received = (overrides: Record<string, unknown> = {}) => ({
  messageId: '6f1c0000-0000-4000-8000-000000000001',
  conversationId: 'a93e0000-0000-4000-8000-000000000001',
  customerId: 'c0000000-0000-4000-8000-000000000001',
  from: '255712345678',
  type: 'text',
  text: 'Hello, is the 7-day migration safari available in July?',
  ...overrides
});

// ── Reading Connect's events ────────────────────────────────────────────────

describe('parseConnectMessageEvent', () => {
  it('reads a message.received event', () => {
    const parsed = svc.parseConnectMessageEvent('message.received', received({ from: '+255 712 345 678' }));
    assert.equal(parsed.kind, 'inbound');
    if (parsed.kind !== 'inbound') return;
    assert.equal(parsed.waId, '255712345678');
    assert.equal(parsed.type, 'text');
    assert.equal(parsed.contactName, null);
    assert.equal(parsed.waMessageId, null);
  });

  it('refuses a message without an id or a usable number', () => {
    assert.equal(svc.parseConnectMessageEvent('message.received', received({ messageId: '' })).kind, 'invalid');
    assert.equal(svc.parseConnectMessageEvent('message.received', received({ from: 'abc' })).kind, 'invalid');
    assert.equal(svc.parseConnectMessageEvent('message.received', received({ from: '12' })).kind, 'invalid');
  });

  it('reads the fields Connect may add later, when they are there', () => {
    const parsed = svc.parseConnectMessageEvent(
      'message.received',
      received({ contactName: 'Amina Hassan', buttonPayload: 'gf:payment_claim', waMessageId: 'wamid.ABC' })
    );
    assert.equal(parsed.kind === 'inbound' && parsed.contactName, 'Amina Hassan');
    assert.equal(parsed.kind === 'inbound' && parsed.buttonPayload, 'gf:payment_claim');
    assert.equal(parsed.kind === 'inbound' && parsed.waMessageId, 'wamid.ABC');
  });

  it('maps each status event, and keeps the error only on a failure', () => {
    for (const [event, status] of [
      ['message.sent', 'sent'],
      ['message.delivered', 'delivered'],
      ['message.read', 'read']
    ] as const) {
      const parsed = svc.parseConnectMessageEvent(event, { waMessageId: 'wamid.X', errorCode: '1', errorMessage: 'x' });
      assert.equal(parsed.kind === 'status' && parsed.status, status);
      assert.equal(parsed.kind === 'status' && parsed.errorCode, null);
    }
    const failed = svc.parseConnectMessageEvent('message.failed', {
      waMessageId: 'wamid.X',
      errorCode: '131047',
      errorMessage: 'Re-engagement message'
    });
    assert.equal(failed.kind === 'status' && failed.errorCode, '131047');
    assert.equal(failed.kind === 'status' && failed.errorMessage, 'Re-engagement message');
  });

  it('does not pretend to handle a message event it does not know', () => {
    assert.equal(svc.parseConnectMessageEvent('message.queued', {}).kind, 'invalid');
  });
});

describe('what the team reads', () => {
  it('shows the words, or says what kind of message it was', () => {
    assert.equal(svc.inboundContent('text', 'Hi'), 'Hi');
    assert.equal(svc.inboundContent('image', null), '[image message]');
    assert.equal(svc.outboundContent({ body: 'Karibu!', type: 'text' }), 'Karibu!');
    assert.equal(svc.outboundContent({ body: '  ', type: 'template' }), '[template]');
  });

  it('waits on a young event and never on an old or undated one', () => {
    assert.equal(svc.isWithinGrace(recent, NOW), true);
    assert.equal(svc.isWithinGrace(old, NOW), false);
    assert.equal(svc.isWithinGrace(undefined, NOW), false);
  });
});

// ── A traveller writes in ───────────────────────────────────────────────────

describe('message.received', () => {
  it('opens a WhatsApp thread under the name Connect holds', async () => {
    connectRoute = (url) =>
      url.endsWith('/api/v1/customers/c0000000-0000-4000-8000-000000000001')
        ? { status: 200, body: { success: true, data: { firstName: 'Amina', lastName: 'Hassan' } } }
        : new Error(`unexpected ${url}`);

    const result = await svc.handleConnectMessageEvent('message.received', received(), recent, NOW);
    assert.equal(result.outcome, 'applied');

    const [contact] = db.rows('whatsapp_contacts');
    assert.equal(contact.wa_id, '255712345678');
    assert.equal(contact.profile_name, 'Amina Hassan');
    assert.equal(contact.whatsapp_opt_in, true);
    assert.ok(contact.last_inbound_at, 'the 24-hour window opens');

    const [conversation] = db.rows('ai_conversations');
    assert.equal(conversation.channel, 'whatsapp');
    assert.equal(conversation.whatsapp_contact_id, contact.id);

    const [turn] = db.rows('ai_messages');
    assert.equal(turn.role, 'user');
    assert.equal(turn.content, 'Hello, is the 7-day migration safari available in July?');
    assert.equal(turn.metadata.connect_message_id, '6f1c0000-0000-4000-8000-000000000001');
    assert.equal(turn.metadata.channel, 'whatsapp');

    const [transport] = db.rows('whatsapp_messages');
    assert.equal(transport.direction, 'inbound');
    assert.equal(transport.wa_message_id, 'connect:6f1c0000-0000-4000-8000-000000000001');
    assert.equal(transport.ai_message_id, turn.id);
    assert.equal(JSON.stringify(transport.payload).includes('migration'), false, 'the words are not copied into the transport row');
  });

  it('records a redelivered event once', async () => {
    connectRoute = () => ({ status: 200, body: { success: true, data: { firstName: 'Amina', lastName: '' } } });
    await svc.handleConnectMessageEvent('message.received', received(), recent, NOW);
    const again = await svc.handleConnectMessageEvent('message.received', received(), recent, NOW);
    assert.equal(again.outcome, 'duplicate');
    assert.equal(db.rows('ai_messages').length, 1);
    assert.equal(db.rows('whatsapp_messages').length, 1);
  });

  it('does not ask Connect for a name it already has', async () => {
    db.rows('whatsapp_contacts').push({ id: 'contact-1', wa_id: '255712345678', profile_name: 'Amina H.', whatsapp_opt_in: true });
    const result = await svc.handleConnectMessageEvent('message.received', received(), recent, NOW);
    assert.equal(result.outcome, 'applied');
    assert.deepEqual(connectCalls, []);
    assert.equal(db.rows('whatsapp_contacts')[0].profile_name, 'Amina H.');
  });

  it('still records the message when the name lookup fails', async () => {
    connectRoute = () => new Error('Connect is down');
    const result = await svc.handleConnectMessageEvent('message.received', received(), recent, NOW);
    assert.equal(result.outcome, 'applied');
    assert.equal(db.rows('whatsapp_contacts')[0].profile_name, null);
  });

  it("shares the direct path's key when Connect passes Meta's id on", async () => {
    db.rows('whatsapp_webhook_events').push({ event_key: 'msg:wamid.SEEN' });
    const result = await svc.handleConnectMessageEvent(
      'message.received',
      received({ waMessageId: 'wamid.SEEN', contactName: 'Amina' }),
      recent,
      NOW
    );
    assert.equal(result.outcome, 'duplicate');
    assert.equal(db.rows('ai_messages').length, 0);
  });

  it('asks for a redelivery when the message could not be kept, and takes it next time', async () => {
    db.failInsertInto.add('ai_messages');
    const first = await svc.handleConnectMessageEvent('message.received', received({ contactName: 'Amina' }), recent, NOW);
    assert.equal(first.outcome, 'retry');
    assert.equal(db.rows('whatsapp_webhook_events').length, 0, 'the claim is given back');

    db.failInsertInto.clear();
    const second = await svc.handleConnectMessageEvent('message.received', received({ contactName: 'Amina' }), recent, NOW);
    assert.equal(second.outcome, 'applied');
    assert.equal(db.rows('ai_messages').length, 1);
  });

  it('notes a tapped "I have paid", and not the same words typed', async () => {
    db.rows('whatsapp_contacts').push({ id: 'contact-1', wa_id: '255712345678', profile_name: 'Amina', whatsapp_opt_in: true });
    await svc.handleConnectMessageEvent(
      'message.received',
      received({ messageId: 'm-typed', type: 'text', text: 'I have paid' }),
      recent,
      NOW
    );
    assert.equal(db.rows('conversation_notes').length, 0);

    await svc.handleConnectMessageEvent(
      'message.received',
      received({ messageId: 'm-tapped', type: 'button', text: 'I have paid' }),
      recent,
      NOW
    );
    assert.equal(db.rows('conversation_notes').length, 1);
    assert.match(db.rows('conversation_notes')[0].body, /says they have paid/);
  });
});

// ── What happened to a message ──────────────────────────────────────────────

describe('message status events', () => {
  const seedSent = () =>
    db.rows('whatsapp_messages').push({ id: 'wm-1', wa_message_id: 'wamid.SITE', direction: 'outbound', status: 'accepted' });

  it("moves this site's own message forward and never back", async () => {
    seedSent();
    assert.equal((await svc.handleConnectMessageEvent('message.delivered', { waMessageId: 'wamid.SITE' }, recent, NOW)).outcome, 'applied');
    assert.equal(db.rows('whatsapp_messages')[0].status, 'delivered');
    await svc.handleConnectMessageEvent('message.read', { waMessageId: 'wamid.SITE' }, recent, NOW);
    await svc.handleConnectMessageEvent('message.sent', { waMessageId: 'wamid.SITE' }, recent, NOW);
    assert.equal(db.rows('whatsapp_messages')[0].status, 'read');
    assert.ok(db.rows('whatsapp_messages')[0].read_at);
  });

  it('records a failure with its reason', async () => {
    seedSent();
    await svc.handleConnectMessageEvent(
      'message.failed',
      { waMessageId: 'wamid.SITE', errorCode: '131047', errorMessage: 'Re-engagement message' },
      recent,
      NOW
    );
    const [row] = db.rows('whatsapp_messages');
    assert.equal(row.status, 'failed');
    assert.equal(row.error_code, '131047');
    assert.equal(row.error_message, 'Re-engagement message');
  });

  it('applies each report once', async () => {
    seedSent();
    await svc.handleConnectMessageEvent('message.delivered', { waMessageId: 'wamid.SITE' }, recent, NOW);
    const again = await svc.handleConnectMessageEvent('message.delivered', { waMessageId: 'wamid.SITE' }, recent, NOW);
    assert.equal(again.outcome, 'duplicate');
  });

  it('waits for a send that may still be finishing, and gives the claim back', async () => {
    const result = await svc.handleConnectMessageEvent(
      'message.sent',
      { waMessageId: 'wamid.LATE', messageId: 'm-late', conversationId: 'conv-1' },
      recent,
      NOW
    );
    assert.equal(result.outcome, 'retry');
    assert.equal(db.rows('whatsapp_webhook_events').length, 0);
    assert.deepEqual(connectCalls, [], 'Connect is not asked while the site may still be writing the row');
  });

  it('ignores a report with no WhatsApp id', async () => {
    const result = await svc.handleConnectMessageEvent('message.failed', { messageId: 'm-1', errorCode: 'send_failed' }, old, NOW);
    assert.equal(result.outcome, 'ignored');
  });
});

describe('a reply sent from Connect itself', () => {
  const event = { waMessageId: 'wamid.CONNECT', messageId: 'm-connect', conversationId: 'conv-connect', to: '255712345678' };
  const listing = (sentByUserId: string | null) => () => ({
    status: 200,
    body: {
      success: true,
      data: [
        { id: 'm-earlier', direction: 'INBOUND', body: 'Hello', type: 'text', toAddress: null, waMessageId: 'wamid.IN', sentByUserId: null, createdAt: old },
        {
          id: 'm-connect',
          direction: 'OUTBOUND',
          body: 'Karibu! Yes, July has space on the 7-day safari.',
          type: 'text',
          toAddress: '255712345678',
          waMessageId: 'wamid.CONNECT',
          sentByUserId,
          createdAt: old
        }
      ]
    }
  });

  it('joins the thread as the agent who typed it, with its delivery state', async () => {
    connectRoute = listing('user-7');
    const result = await svc.handleConnectMessageEvent('message.delivered', event, old, NOW);
    assert.equal(result.outcome, 'applied');
    assert.ok(connectCalls[0].endsWith('/api/v1/conversations/conv-connect/messages?limit=50'));

    const [turn] = db.rows('ai_messages');
    assert.equal(turn.role, 'agent');
    assert.equal(turn.content, 'Karibu! Yes, July has space on the 7-day safari.');
    const [row] = db.rows('whatsapp_messages');
    assert.equal(row.direction, 'outbound');
    assert.equal(row.wa_message_id, 'wamid.CONNECT');
    assert.equal(row.status, 'delivered');
    assert.equal(db.rows('whatsapp_contacts')[0].whatsapp_opt_in, false, 'a reply is not the traveller opting in');

    // Later reports land on the row it created.
    await svc.handleConnectMessageEvent('message.read', event, old, NOW);
    assert.equal(db.rows('whatsapp_messages')[0].status, 'read');
    assert.equal(db.rows('ai_messages').length, 1);
  });

  it("shows an automated send as the assistant's", async () => {
    connectRoute = listing(null);
    await svc.handleConnectMessageEvent('message.sent', event, old, NOW);
    assert.equal(db.rows('ai_messages')[0].role, 'assistant');
  });

  it('asks again later when Connect cannot say what it said', async () => {
    connectRoute = () => new Error('Connect is down');
    const result = await svc.handleConnectMessageEvent('message.sent', event, old, NOW);
    assert.equal(result.outcome, 'retry');
    assert.equal(db.rows('whatsapp_webhook_events').length, 0, 'both claims are given back');
    assert.equal(db.rows('ai_messages').length, 0);
  });

  it('leaves alone a message Connect no longer lists', async () => {
    connectRoute = () => ({ status: 200, body: { success: true, data: [] } });
    const result = await svc.handleConnectMessageEvent('message.sent', event, old, NOW);
    assert.equal(result.outcome, 'ignored');
  });
});

// ── The endpoint Connect calls ──────────────────────────────────────────────

/** Connect's own signing (webhooks/deliver.ts rawSignature): HMAC-SHA256 over "<t>.<body>". */
const signed = (payload: unknown, secret = 'whsec_test_only', t = Math.floor(Date.now() / 1000)) => {
  const raw = JSON.stringify(payload);
  const mac = createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex');
  return { raw, headers: { 'x-connect-timestamp': String(t), 'x-connect-signature': `sha256=${mac}` } };
};

const call = (raw: string, headers: Record<string, string>) =>
  new Promise<{ status: number; body: any }>((resolve, reject) => {
    let status = 200;
    const req = {
      body: JSON.parse(raw),
      rawBody: Buffer.from(raw),
      get: (name: string) => headers[name.toLowerCase()]
    };
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(body: unknown) {
        resolve({ status, body });
        return res;
      }
    };
    ctl.receiveConnectWebhook(req as never, res as never, reject as never);
  });

describe('POST /api/webhooks/connect with message events', () => {
  const envelope = (data: Record<string, unknown>, event = 'message.received') => ({
    id: 'evt_7d1c0000-0000-4000-8000-000000000001',
    event,
    tenantId: 'tenant',
    occurredAt: new Date().toISOString(),
    occurred_at: new Date().toISOString(),
    data
  });

  it('records a signed message', async () => {
    const { raw, headers } = signed(envelope(received({ contactName: 'Amina' })));
    const reply = await call(raw, headers);
    assert.equal(reply.status, 200);
    assert.equal(reply.body.data.outcome, 'applied');
    assert.equal(db.rows('ai_messages').length, 1);
    assert.equal(db.rows('connect_webhook_events').length, 0, 'chats are not copied into the payment event log');
  });

  it('refuses a delivery signed with another secret', async () => {
    const { raw, headers } = signed(envelope(received()), 'whsec_someone_else');
    const reply = await call(raw, headers);
    assert.equal(reply.status, 401);
    assert.equal(db.rows('ai_messages').length, 0);
  });

  it('answers 503 so Connect redelivers a status that came too early', async () => {
    const { raw, headers } = signed(
      envelope({ waMessageId: 'wamid.LATE', messageId: 'm-late', conversationId: 'conv-1' }, 'message.sent')
    );
    const reply = await call(raw, headers);
    assert.equal(reply.status, 503);
  });
});
