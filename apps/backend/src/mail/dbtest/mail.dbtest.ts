import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseRaw, type FakeMailbox } from '../fake-provider';
import { MAIL_PUSH_CAP, mailAudience } from '../push';
import { MailSendError } from '../provider';
import { NOW, startMailTest, type MailTestContext, type TestUser } from './harness';

/*
 * The business mailboxes end to end: the /api/mail router on a throwaway
 * PostgreSQL with the real migration, against the in-memory IMAP/SMTP server.
 * Connecting (password sealed, never shown), sync (no duplicates, UIDVALIDITY,
 * expunges, flags both ways), threading by headers only, actions written back,
 * sending (accepted before "sent", never twice), drafts, search, per-mailbox
 * access, links to booking enquiries, the phone's shape and new-mail pushes.
 * Ported from Zamunda's test/mail.test.ts and test/site-app-mail.test.ts.
 *
 * Run with: npm run test:mail
 */

const PASSWORD = 'app-password-Xy7!';
const ADDRESS = 'bookings@key2africa.test';
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY);
const guest = { name: 'Test Traveller', address: 'traveller@example.test' };
const me = { name: 'Bookings', address: ADDRESS };

const settings = {
  display_name: 'Bookings',
  email_address: ADDRESS,
  username: ADDRESS,
  imap_host: 'mail.fake-mail.test',
  imap_port: 993,
  imap_security: 'tls',
  smtp_host: 'mail.fake-mail.test',
  smtp_port: 465,
  smtp_security: 'tls',
};

const ids = { root: 'root-1@example.test', sent1: 'sent-1@key2africa.test', reply2: 'reply-2@example.test', other: 'other-1@example.test', old: 'old-1@example.test', archived: 'arch-1@example.test' };

let t: MailTestContext;
let box: FakeMailbox;
let owner: TestUser;
let sales: TestUser;
let support: TestUser;
let finance: TestUser;
let accountId: string;

const threads = async (query = 'box=inbox', who: TestUser = owner) =>
  (await t.api('GET', `/threads?${query}`, who)).json.data.threads as { id: string; subject: string; message_count: number; unread_count: number; flagged: boolean }[];
const messageId = async (key: string) => (await t.db<{ id: string }[]>`select id from mail_messages where message_key = ${key}`)[0]?.id;
const threadOf = async (key: string) => (await t.db<{ threadId: string }[]>`select thread_id from mail_messages where message_key = ${key}`)[0]?.threadId;
const uidOf = (path: string, key: string) => box.find(path, key)?.[0];
const flagsOf = (path: string, key: string) => [...(box.find(path, key)?.[1].flags ?? [])];
const mailPushes = () => t.pushes.filter((p) => p.push.topic === 'mail');
const snakeOnly = (o: Record<string, unknown>) => Object.keys(o).every((k) => !/[A-Z]/.test(k));

before(async () => {
  t = await startMailTest();
  box = t.fake.box(ADDRESS, PASSWORD);
  owner = await t.createUser('super_admin', 'Owner Person');
  sales = await t.createUser('booking_manager', 'Reservations Person');
  support = await t.createUser('guest_support', 'Support Person');
  finance = await t.createUser('finance_manager', 'Finance Person');

  box.deliver('INBOX', { messageId: ids.root, subject: 'Family safari in July', from: [guest], to: [me], date: at(3), internalDate: at(3), text: 'Two adults and two children, 7 days in July.' }, ['\\Seen']);
  box.deliver('Sent', { messageId: ids.sent1, inReplyTo: ids.root, references: [ids.root], subject: 'Re: Family safari in July', from: [me], to: [guest], date: at(2.5), internalDate: at(2.5), text: 'Which dates?' }, ['\\Seen']);
  box.deliver('INBOX', {
    messageId: ids.reply2,
    inReplyTo: ids.sent1,
    references: [ids.root, ids.sent1],
    subject: 'Re: Family safari in July',
    from: [guest],
    to: [me],
    date: at(1),
    internalDate: at(1),
    text: '10 to 17 July.',
    html: '<p onclick="steal()">From <b>10 to 17 July</b>.</p><img src="https://tracker.example.test/p.gif"><script>alert(1)</script>',
    attachments: [{ filename: 'passport-names.txt', contentType: 'text/plain', content: Buffer.from('Test Traveller\n') }],
  });
  // Same subject, no headers linking it: a separate conversation.
  box.deliver('INBOX', { messageId: ids.other, subject: 'Re: Family safari in July', from: [{ name: 'Someone Else', address: 'else@example.test' }], to: [me], date: at(0.5), internalDate: at(0.5), text: 'Unrelated.' });
  // Outside the 90-day window.
  box.deliver('INBOX', { messageId: ids.old, subject: 'Last year', from: [guest], to: [me], date: at(200), internalDate: at(200), text: 'Old.' }, ['\\Seen']);
  box.deliver('Archive', { messageId: ids.archived, subject: 'Archived', from: [guest], to: [me], date: at(10), internalDate: at(10), text: 'Archived.' }, ['\\Seen']);
});
after(async () => t?.close());

describe('the migration', () => {
  it('ran twice without error, locks the tables away from the public REST roles and seeds the permissions', async () => {
    assert.equal(await t.count(`select count(*) as n from pg_tables where schemaname = 'public' and tablename like 'mail\\_%' and rowsecurity`), 14);
    for (const role of ['anon', 'authenticated']) {
      assert.equal(await t.count(`select count(*) as n from pg_tables where schemaname = 'public' and tablename like 'mail\\_%' and has_table_privilege('${role}', 'public.' || tablename, 'select')`), 0, role);
    }
    assert.equal(await t.count(`select count(*) as n from pg_tables where schemaname = 'public' and tablename like 'mail\\_%' and has_table_privilege('service_role', 'public.' || tablename, 'select')`), 14);
    const grants = await t.db<{ role: string; permissionKey: string }[]>`select role, permission_key from role_permissions where permission_key like 'mail.%' order by role, permission_key`;
    assert.deepEqual(
      grants.map((g) => `${g.role}:${g.permissionKey}`),
      [
        'admin:mail.manage', 'admin:mail.send', 'admin:mail.view',
        'booking_manager:mail.send', 'booking_manager:mail.view',
        'guest_support:mail.send', 'guest_support:mail.view',
        'super_admin:mail.manage', 'super_admin:mail.send', 'super_admin:mail.view',
      ],
    );
  });
});

describe('connecting a mailbox', () => {
  it('tests the settings and says plainly when the password is wrong', async () => {
    const bad = await t.api('POST', '/accounts/test', owner, { ...settings, password: 'wrong' });
    assert.equal(bad.status, 200);
    assert.equal(bad.json.data.incoming.ok, false);
    assert.match(bad.json.data.incoming.message, /refused the username or password/);
    assert.equal(bad.json.data.outgoing.ok, false);
    const good = await t.api('POST', '/accounts/test', owner, { ...settings, password: PASSWORD });
    assert.equal(good.json.data.incoming.ok, true);
    assert.equal(good.json.data.incoming.folders, 6);
    assert.equal(good.json.data.outgoing.ok, true);
    assert.ok(!good.text.includes(PASSWORD));
  });

  it('refuses IP addresses and internal names for the servers', async () => {
    const ip = await t.api('POST', '/accounts/test', owner, { ...settings, imap_host: '10.0.0.5', password: PASSWORD });
    assert.ok(ip.status >= 400 && ip.status < 500);
    assert.match(ip.text, /not as an IP address/);
    assert.equal(ip.json.errors[0].code, 'invalid_server');
    const local = await t.api('POST', '/accounts', owner, { ...settings, smtp_host: 'relay.internal', password: PASSWORD });
    assert.ok(local.status >= 400 && local.status < 500);
    assert.equal(await t.count('select count(*) as n from mail_accounts'), 0);
  });

  it('validates fields by their snake_case names', async () => {
    const r = await t.api('POST', '/accounts', owner, { ...settings, imap_port: 'x', password: PASSWORD });
    assert.equal(r.status, 422);
    assert.ok(r.json.errors.some((e: { field: string }) => e.field === 'imap_port'));
  });

  it('adds the mailbox with the password sealed, never returned and never in the audit log', async () => {
    const res = await t.api('POST', '/accounts', owner, { ...settings, password: PASSWORD, sync_window: '90d' });
    assert.equal(res.status, 201, res.text);
    assert.ok(!res.text.includes(PASSWORD));
    const account = res.json.data.account;
    accountId = account.id;
    assert.equal(account.email_address, ADDRESS);
    assert.equal(account.is_default, true);
    assert.equal(account.sync_window, '90d');
    assert.equal(account.imap_host, 'mail.fake-mail.test');
    assert.ok(!('secret' in account) && !('password' in account));

    const [row] = await t.db<{ secret: string }[]>`select secret from mail_accounts where id = ${accountId}`;
    assert.match(row!.secret, /^v1\./);
    assert.ok(!row!.secret.includes(PASSWORD));
    const audit = await t.db<{ d: string; adminUserId: string | null }[]>`select coalesce(new_data::text, '') as d, admin_user_id from audit_logs where action like 'mail.%'`;
    assert.ok(audit.length > 0);
    for (const a of audit) assert.ok(!a.d.includes(PASSWORD) && !a.d.includes(row!.secret));
    assert.ok(audit.some((a) => a.adminUserId === owner.id));

    const overview = await t.api('GET', '/overview', owner);
    assert.ok(!overview.text.includes(PASSWORD));
    assert.ok(!overview.text.includes('"secret"'));
  });

  it('refuses the same address twice', async () => {
    const r = await t.api('POST', '/accounts', owner, { ...settings, password: PASSWORD });
    assert.equal(r.status, 409);
    assert.equal(r.json.errors[0].code, 'mailbox_exists');
  });
});

describe('sync', () => {
  it('reads the folders and the mail inside the window, threaded by headers only', async () => {
    await t.sync();
    const overview = (await t.api('GET', '/overview', owner)).json.data;
    assert.equal(overview.accounts[0].status, 'connected');
    assert.deepEqual(overview.folders.map((f: { special_use: string | null }) => f.special_use).sort(), ['archive', 'drafts', 'inbox', 'junk', 'sent', 'trash']);

    // root + sent reply + reply, the unrelated one, the archived one; not the one from 200 days ago.
    assert.equal(await t.count('select count(*) as n from mail_messages'), 5);
    assert.equal(await messageId(ids.old), undefined);

    const inbox = await threads();
    assert.equal(inbox.length, 2);
    const family = inbox.find((th) => th.subject === 'Family safari in July')!;
    assert.equal(family.message_count, 3);
    assert.equal(family.unread_count, 1);
    assert.equal(await threadOf(ids.sent1), family.id);
    // Same subject, different conversation: never joined by subject.
    assert.notEqual(await threadOf(ids.other), family.id);
    // Connecting a mailbox pushes nothing: its first read is history, unread or not.
    assert.deepEqual(mailPushes(), []);
  });

  it('shows a thread with safe HTML, remote pictures held back, and the attachment from the server', async () => {
    const family = (await threads()).find((th) => th.subject === 'Family safari in July')!;
    const res = await t.api('GET', `/threads/${family.id}`, owner);
    assert.equal(res.status, 200);
    const msgs = res.json.data.thread.messages as { id: string; rfc_message_id: string; html: string | null; remote_images: number; attachments: { id: string; filename: string; content_type: string }[] }[];
    assert.deepEqual(msgs.map((m) => m.rfc_message_id), [ids.root, ids.sent1, ids.reply2]);
    const reply = msgs[2]!;
    assert.ok(reply.html!.includes('<b>10 to 17 July</b>'));
    assert.doesNotMatch(reply.html!, /script|onclick|\ssrc="https:/);
    assert.equal(reply.remote_images, 1);
    assert.deepEqual(reply.attachments.map((a) => a.filename), ['passport-names.txt']);

    const shown = (await t.api('GET', `/threads/${family.id}?images=${reply.id}`, owner)).json.data.thread.messages[2];
    assert.equal(shown.images_shown, true);
    assert.ok(shown.html.includes('src="https://tracker.example.test/p.gif"'));

    const file = await t.raw('GET', `/attachments/${reply.attachments[0]!.id}`, owner, {});
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-type') ?? '', /application\/octet-stream/);
    assert.equal(file.headers.get('x-content-type'), 'text/plain');
    assert.match(file.headers.get('content-disposition') ?? '', /^attachment;.*passport-names\.txt/);
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.match(file.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(file.text, 'Test Traveller\n');
  });

  it('stores nothing twice: a second sync, and one message in two folders', async () => {
    await t.sync();
    assert.equal(await t.count('select count(*) as n from mail_messages'), 5);
    const [uid, m] = box.find('INBOX', ids.reply2)!;
    assert.ok(uid > 0);
    const archive = box.folder('Archive');
    archive.messages.set(archive.uidNext++, { ...m, flags: new Set(m.flags), modseq: ++box.modseq });
    await t.sync();
    assert.equal(await t.count('select count(*) as n from mail_messages'), 5);
    assert.equal(await t.count(`select count(*) as n from mail_locations l join mail_messages m on m.id = l.message_id where m.message_key = '${ids.reply2}'`), 2);
  });

  it('threads a reply that arrives before its parent, joins siblings, and merges when the link appears', async () => {
    box.deliver('INBOX', { messageId: 'child-1@example.test', inReplyTo: 'parent@example.test', references: ['parent@example.test'], subject: 'Re: Zanzibar', from: [guest], to: [me], date: at(0.3), internalDate: at(0.3), text: 'First reply.' });
    box.deliver('INBOX', { messageId: 'child-2@example.test', inReplyTo: 'parent@example.test', references: ['parent@example.test'], subject: 'Re: Zanzibar', from: [guest], to: [me], date: at(0.2), internalDate: at(0.2), text: 'Second reply.' });
    // Two conversations that a later message turns out to join.
    box.deliver('INBOX', { messageId: 'd1@example.test', inReplyTo: 'q@example.test', references: ['q@example.test'], subject: 'Re: Q', from: [guest], to: [me], date: at(0.2), internalDate: at(0.2), text: 'D1.' });
    box.deliver('INBOX', { messageId: 'd2@example.test', inReplyTo: 'e@example.test', references: ['e@example.test'], subject: 'Re: E', from: [guest], to: [me], date: at(0.2), internalDate: at(0.2), text: 'D2.' });
    await t.sync();
    assert.equal(await threadOf('child-1@example.test'), await threadOf('child-2@example.test'));
    assert.notEqual(await threadOf('d1@example.test'), await threadOf('d2@example.test'));

    box.deliver('INBOX', { messageId: 'parent@example.test', subject: 'Zanzibar', from: [me], to: [guest], date: at(0.4), internalDate: at(0.4), text: 'Parent.' }, ['\\Seen']);
    box.deliver('INBOX', { messageId: 'e@example.test', inReplyTo: 'q@example.test', references: ['q@example.test'], subject: 'E', from: [guest], to: [me], date: at(0.25), internalDate: at(0.25), text: 'E.' });
    await t.sync();
    assert.equal(await threadOf('parent@example.test'), await threadOf('child-1@example.test'));
    const joined = await threadOf('e@example.test');
    assert.equal(await threadOf('d1@example.test'), joined);
    assert.equal(await threadOf('d2@example.test'), joined);
    assert.equal(await t.count(`select count(*) as n from mail_threads where id = '${joined}'`), 1);
    assert.equal(await t.count(`select message_count as n from mail_threads where id = '${joined}'`), 3);
  });

  it('re-reads a folder whose UIDVALIDITY changed, without duplicates', async () => {
    const beforeCount = await t.count('select count(*) as n from mail_messages');
    box.renumber('INBOX');
    await t.sync();
    assert.equal(await t.count('select count(*) as n from mail_messages'), beforeCount);
    const [row] = await t.db<{ uid: number }[]>`
      select l.uid from mail_locations l join mail_folders f on f.id = l.folder_id join mail_messages m on m.id = l.message_id
      where f.path = 'INBOX' and m.message_key = ${ids.reply2}`;
    assert.equal(row!.uid, uidOf('INBOX', ids.reply2));
  });
});

describe('actions, both ways', () => {
  it('marks read in the CMS, then on the server; a flag set on the server comes back', async () => {
    const family = (await threads()).find((th) => th.subject === 'Family safari in July')!;
    const res = await t.api('POST', '/actions', owner, { action: 'read', thread_ids: [family.id] });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.data.thread_ids, [family.id]);
    assert.equal((await threads()).find((th) => th.id === family.id)!.unread_count, 0);
    await t.sync();
    assert.ok(flagsOf('INBOX', ids.reply2).includes('\\Seen'));
    assert.equal((await threads()).find((th) => th.id === family.id)!.unread_count, 0);

    box.setFlags('INBOX', uidOf('INBOX', ids.other)!, ['\\Flagged']);
    await t.sync();
    assert.ok((await threads('box=flagged')).map((th) => th.id).includes((await threadOf(ids.other))!));
  });

  it('keeps a change made in the CMS while the server still shows the old state, until it is written', async () => {
    const family = (await threads()).find((th) => th.subject === 'Family safari in July')!;
    await t.api('POST', '/actions', owner, { action: 'unread', message_ids: [await messageId(ids.reply2)] });
    await t.sync();
    assert.ok(!flagsOf('INBOX', ids.reply2).includes('\\Seen'));
    assert.equal((await threads()).find((th) => th.id === family.id)!.unread_count, 1);
  });

  it('archives on the server, and a message deleted on the server leaves the CMS', async () => {
    const other = (await threadOf(ids.other))!;
    assert.equal((await t.api('POST', '/actions', owner, { action: 'archive', thread_ids: [other] })).status, 200);
    assert.ok(!(await threads()).map((th) => th.id).includes(other));
    await t.sync();
    assert.equal(uidOf('INBOX', ids.other), undefined);
    assert.notEqual(uidOf('Archive', ids.other), undefined);
    assert.ok((await threads('box=archive')).map((th) => th.id).includes(other));

    box.folder('Archive').messages.delete(uidOf('Archive', ids.archived)!);
    await t.sync();
    assert.equal(await messageId(ids.archived), undefined);
  });

  it('deletes for good only from Trash', async () => {
    const zanzibar = (await threadOf('parent@example.test'))!;
    const early = await t.api('POST', '/actions', owner, { action: 'delete', thread_ids: [zanzibar] });
    assert.equal(early.status, 422);
    assert.equal(early.json.errors[0].code, 'not_in_trash');
    assert.equal((await t.api('POST', '/actions', owner, { action: 'trash', thread_ids: [zanzibar] })).status, 200);
    await t.sync();
    assert.notEqual(uidOf('Trash', 'child-1@example.test'), undefined);
    assert.equal((await t.api('POST', '/actions', owner, { action: 'delete', thread_ids: [zanzibar] })).status, 200);
    await t.sync();
    assert.equal(box.folder('Trash').messages.size, 0);
    assert.equal(await messageId('child-1@example.test'), undefined);
  });

  it('refuses a target folder from a mailbox the caller cannot open', async () => {
    const family = (await threadOf(ids.root))!;
    const r = await t.api('POST', '/actions', owner, { action: 'move', thread_ids: [family], target_folder_id: '00000000-0000-4000-8000-000000000000' });
    assert.equal(r.status, 404);
  });
});

describe('sending', () => {
  let rfc: string;

  it('queues a reply and calls it sent only once the server has accepted it', async () => {
    let release!: () => void;
    box.holdSend = new Promise((r) => (release = r));
    const replyTo = (await messageId(ids.reply2))!;
    const body = {
      account_id: accountId,
      idempotency_key: 'reply-family-0001',
      mode: 'reply',
      reply_to_message_id: replyTo,
      to: [guest],
      bcc: [{ name: '', address: 'records@example.test' }],
      subject: 'Re: Family safari in July',
      body_text: 'Dear Test Traveller,\n\n10 to 17 July works.',
    };
    const res = await t.api('POST', '/send', owner, body);
    assert.equal(res.status, 202, res.text);
    assert.equal(res.json.data.status, 'queued');
    const id = res.json.data.id as string;
    await new Promise((r) => setTimeout(r, 50));
    const waiting = await t.db<{ status: string }[]>`select status from mail_outbox where id = ${id}`;
    assert.ok(['queued', 'sending'].includes(waiting[0]!.status));
    assert.equal(box.sent.length, 0);

    // The same request again (a double tap, a retry) is the same message.
    const again = await t.api('POST', '/send', owner, body);
    assert.equal(again.status, 200);
    assert.equal(again.json.data.id, id);

    release();
    box.holdSend = null;
    await t.worker.idle();
    await t.sync();
    const [row] = await t.db<{ status: string; rfcMessageId: string; smtpResponse: string }[]>`select status, rfc_message_id, smtp_response from mail_outbox where id = ${id}`;
    assert.equal(row!.status, 'sent');
    assert.match(row!.smtpResponse, /^250/);
    rfc = row!.rfcMessageId;
    assert.match(rfc, /@key2africa\.test$/);
    assert.equal(box.sent.length, 1);
    assert.deepEqual(box.sent[0]!.envelope.to.sort(), ['records@example.test', 'traveller@example.test']);
  });

  it('writes correct reply headers, keeps Bcc out of them, saves a copy in Sent and marks the original answered', async () => {
    const raw = box.sent[0]!.raw.toString('utf8');
    const head = raw.slice(0, raw.indexOf('\r\n\r\n'));
    assert.doesNotMatch(head, /^Bcc:/im);
    assert.match(head, /^X-Mailer: Key2africa CMS/im);
    const p = parseRaw(box.sent[0]!.raw);
    assert.equal(p.messageId, rfc);
    assert.equal(p.inReplyTo, ids.reply2);
    assert.deepEqual(p.references, [ids.root, ids.sent1, ids.reply2]);
    assert.deepEqual(p.from, [{ name: 'Bookings', address: ADDRESS }]);

    assert.notEqual(uidOf('Sent', rfc), undefined);
    assert.ok(flagsOf('Sent', rfc).includes('\\Seen'));
    assert.ok(flagsOf('INBOX', ids.reply2).includes('\\Answered'));
    // The copy in Sent is the same message, not a second one.
    assert.equal(await t.count(`select count(*) as n from mail_messages where message_key = '${rfc}'`), 1);
    assert.equal(await threadOf(rfc), await threadOf(ids.root));
  });

  it('tries again after a refusal, and never resends by itself a message cut off part-way', async () => {
    const sentBefore = box.sent.length;
    box.failSend = new MailSendError('451 4.3.0 Try again later', true, true);
    const first = await t.api('POST', '/send', owner, { account_id: accountId, idempotency_key: 'new-0002-abcdef', to: [guest], subject: 'Quote (test)', body_text: 'Hello' });
    await t.worker.idle();
    const [q] = await t.db<{ status: string; error: string }[]>`select status, error from mail_outbox where id = ${first.json.data.id}`;
    assert.equal(q!.status, 'queued');
    assert.match(q!.error, /451/);
    assert.equal(box.sent.length, sentBefore);
    await t.db`update mail_outbox set next_attempt_at = now() where id = ${first.json.data.id}`;
    await t.sync();
    assert.equal((await t.db<{ status: string }[]>`select status from mail_outbox where id = ${first.json.data.id}`)[0]!.status, 'sent');
    assert.equal(box.sent.length, sentBefore + 1);

    box.failSend = new MailSendError('Connection closed after DATA', false, false);
    const cut = await t.api('POST', '/send', owner, { account_id: accountId, idempotency_key: 'new-0003-abcdef', to: [guest], subject: 'Quote 2 (test)', body_text: 'Hello' });
    const cutId = cut.json.data.id as string;
    await t.worker.idle();
    await t.sync();
    const [f] = await t.db<{ status: string; error: string }[]>`select status, error from mail_outbox where id = ${cutId}`;
    assert.equal(f!.status, 'failed');
    assert.match(f!.error, /may or may not/);
    assert.equal(box.sent.length, sentBefore + 1);

    const refused = await t.api('POST', `/outbox/${cutId}/retry`, owner, {});
    assert.equal(refused.status, 409);
    assert.equal(refused.json.errors[0].code, 'maybe_sent');
    assert.equal((await t.api('POST', `/outbox/${cutId}/retry`, owner, { confirm_maybe_sent: true })).status, 200);
    await t.worker.idle();
    await t.sync();
    assert.equal((await t.db<{ status: string }[]>`select status from mail_outbox where id = ${cutId}`)[0]!.status, 'sent');
    assert.equal(box.sent.length, sentBefore + 2);
  });

  it('attaches a file as raw bytes (the phone) or a form (the CMS), refuses programs, and sends it', async () => {
    const up = await t.raw('POST', '/uploads?filename=itinerary.txt&type=text/plain', owner, { body: Buffer.from('Day 1: Arusha\n'), headers: { 'content-type': 'application/octet-stream' } });
    assert.equal(up.status, 201, up.text);
    assert.deepEqual({ ...up.json.data, id: undefined }, { id: undefined, filename: 'itinerary.txt', size_bytes: 14, content_type: 'text/plain' });

    const form = new FormData();
    form.append('file', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), 'quote.pdf');
    const cms = await t.raw('POST', '/uploads', owner, { body: form });
    assert.equal(cms.status, 201, cms.text);
    assert.equal(cms.json.data.filename, 'quote.pdf');
    assert.equal(cms.json.data.content_type, 'application/pdf');

    const exe = await t.raw('POST', '/uploads?filename=setup.exe', owner, { body: Buffer.from('MZ'), headers: { 'content-type': 'application/octet-stream' } });
    assert.equal(exe.status, 422);
    assert.equal(exe.json.errors[0].code, 'blocked_file');
    const empty = await t.raw('POST', '/uploads?filename=a.txt', owner, { body: Buffer.alloc(0), headers: { 'content-type': 'application/octet-stream' } });
    assert.equal(empty.status, 400);
    assert.equal(empty.json.errors[0].code, 'no_file');

    const sentBefore = box.sent.length;
    const res = await t.api('POST', '/send', owner, {
      account_id: accountId, idempotency_key: 'with-files-0001', to: [guest], subject: 'Itinerary (test)', body_text: 'Attached.', upload_ids: [up.json.data.id, cms.json.data.id],
    });
    assert.equal(res.status, 202);
    const outbox = (await t.api('GET', '/outbox', owner)).json.data.items.find((i: { id: string }) => i.id === res.json.data.id);
    assert.deepEqual(outbox.uploads.map((u: { filename: string }) => u.filename).sort(), ['itinerary.txt', 'quote.pdf']);
    assert.ok(snakeOnly(outbox));
    await t.worker.idle();
    await t.sync();
    assert.equal(box.sent.length, sentBefore + 1);
    assert.match(box.sent.at(-1)!.raw.toString(), /itinerary\.txt[\s\S]*quote\.pdf/);
  });
});

describe('drafts and search', () => {
  it('keeps one server copy of a draft as it is saved again, and removes it when the draft is sent', async () => {
    const replyTo = (await messageId(ids.reply2))!;
    const draft = { account_id: accountId, idempotency_key: 'draft-0001-abcdef', mode: 'reply', reply_to_message_id: replyTo, to: [guest], subject: 'Re: Family safari in July', body_text: 'Draft one' };
    const saved = await t.api('POST', '/drafts', owner, draft);
    assert.equal(saved.status, 200);
    const id = saved.json.data.id as string;
    // Saved twice before the worker runs: still one copy on the server, the latest.
    assert.equal((await t.api('POST', '/drafts', owner, { ...draft, draft_id: id, body_text: 'Draft two' })).status, 200);
    await t.sync();
    await t.sync();
    const drafts = [...box.folder('Drafts').messages.values()];
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0]!.flags.has('\\Draft'), true);
    assert.ok(drafts[0]!.bodies.get('1')!.toString().includes('Draft two'));

    const family = (await threadOf(ids.root))!;
    const view = (await t.api('GET', `/threads/${family}`, owner)).json.data.thread.messages as { draft: boolean; outbox_draft_id: string | null }[];
    assert.deepEqual(view.filter((m) => m.draft).map((m) => m.outbox_draft_id), [id]);

    const sent = await t.api('POST', '/send', owner, { ...draft, draft_id: id, idempotency_key: 'draft-send-0001', body_text: 'Final words' });
    assert.equal(sent.status, 202);
    assert.equal(sent.json.data.id, id);
    await t.worker.idle();
    await t.sync();
    assert.equal(box.folder('Drafts').messages.size, 0);
    assert.equal((await t.db<{ status: string }[]>`select status from mail_outbox where id = ${id}`)[0]!.status, 'sent');
    const afterSend = (await t.api('GET', `/threads/${family}`, owner)).json.data.thread.messages as { draft: boolean; body_text: string }[];
    assert.equal(afterSend.some((m) => m.draft), false);
    assert.ok(afterSend.at(-1)!.body_text.includes('Final words'));
  });

  it('discards a draft', async () => {
    const draft = await t.api('POST', '/drafts', owner, { account_id: accountId, idempotency_key: 'draft-0002-abcdef', to: [guest], subject: 'Draft (test)', body_text: 'Not yet' });
    const id = draft.json.data.id;
    assert.ok((await t.api('GET', '/outbox', owner)).json.data.items.some((i: { id: string; status: string }) => i.id === id && i.status === 'draft'));
    assert.equal((await t.api('DELETE', `/drafts/${id}`, owner)).status, 200);
  });

  it('searches by words, sender, attachment name, attachments and state', async () => {
    const family = await threadOf(ids.root);
    const other = await threadOf(ids.other);
    const find = async (q: string) => (await threads(`box=all&${q}`)).map((th) => th.id);
    assert.deepEqual(await find('q=Unrelated'), [other]);
    assert.deepEqual(await find('from=else%40example'), [other]);
    assert.deepEqual(await find('attachment=passport'), [family]);
    assert.ok((await find('has_attachments=true')).includes(family!));
    assert.deepEqual(await find('subject=zzz-nothing'), []);
    assert.deepEqual(await find('flagged=true'), [other]);
  });

  it('pages with a cursor and names a bad query field in snake_case', async () => {
    const r = await t.api('GET', `/threads?box=all&account_id=${accountId}&limit=1`, owner);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.threads.length, 1);
    assert.ok(snakeOnly(r.json.data.threads[0]));
    assert.equal(typeof r.json.data.threads[0].last_message_at, 'string');
    assert.equal(typeof r.json.data.next_cursor, 'string');
    const next = await t.api('GET', `/threads?box=all&account_id=${accountId}&limit=1&cursor=${encodeURIComponent(r.json.data.next_cursor)}`, owner);
    assert.notEqual(next.json.data.threads[0].id, r.json.data.threads[0].id);
    const bad = await t.api('GET', '/threads?limit=500', owner);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.errors[0].field, 'limit');
  });
});

describe('who sees which mailbox', () => {
  it('keeps mail away from roles without mail access, and from people not signed in', async () => {
    assert.equal((await t.api('GET', '/overview', finance)).status, 403);
    assert.equal((await t.api('GET', '/threads', finance)).status, 403);
    assert.equal((await t.api('GET', '/overview', finance)).json.success, false);
    assert.equal((await t.api('GET', '/overview', null)).status, 401);
  });

  it('shows a mailbox only to its members, and sending only to members who may send', async () => {
    const family = (await threadOf(ids.root))!;
    assert.deepEqual((await t.api('GET', '/overview', sales)).json.data.accounts, []);
    assert.deepEqual(await threads('box=inbox', sales), []);
    assert.equal((await t.api('GET', `/threads/${family}`, sales)).status, 404);
    const compose = { account_id: accountId, idempotency_key: 'sales-0001-abcdef', to: [guest], subject: 'Hello (test)', body_text: 'Hi' };
    assert.equal((await t.api('POST', '/send', sales, compose)).status, 404);

    const put = await t.api('PUT', `/accounts/${accountId}/members`, owner, { members: [{ user_id: sales.id, can_send: false }] });
    assert.equal(put.status, 200);
    assert.deepEqual(put.json.data.members.map((m: { user_id: string; can_send: boolean }) => [m.user_id, m.can_send]), [[sales.id, false]]);
    // Candidates are people whose role can read mail: never the finance user.
    const candidates = put.json.data.candidates.map((c: { user_id: string }) => c.user_id);
    assert.ok(candidates.includes(sales.id) && candidates.includes(support.id) && !candidates.includes(finance.id));

    const overview = await t.api('GET', '/overview', sales);
    assert.equal(overview.json.data.accounts.length, 1);
    assert.equal(overview.json.data.accounts[0].can_send, false);
    assert.equal(overview.json.data.can_manage, false);
    assert.ok(!overview.text.includes('"secret"'));
    assert.equal((await t.api('GET', `/threads/${family}`, sales)).json.data.can_send, false);
    assert.equal((await t.api('POST', '/send', sales, compose)).status, 403);

    await t.api('PUT', `/accounts/${accountId}/members`, owner, { members: [{ user_id: sales.id, can_send: true }] });
    assert.equal((await t.api('POST', '/send', sales, compose)).status, 202);
    await t.worker.idle();
  });

  it('leaves mailbox settings to managers, and never shows server settings to anyone else', async () => {
    assert.equal((await t.api('POST', '/accounts', sales, { ...settings, email_address: 'x@key2africa.test', username: 'x@key2africa.test', password: 'p' })).status, 403);
    assert.equal((await t.api('GET', `/accounts/${accountId}/members`, sales)).status, 403);
    assert.equal((await t.api('PATCH', `/accounts/${accountId}`, sales, { display_name: 'Mine' })).status, 403);
    assert.equal((await t.api('GET', '/accounts', sales)).status, 403);
    assert.equal((await t.api('GET', '/accounts/setup', sales)).status, 403);
    assert.equal((await t.api('POST', '/templates', sales, { name: 'X', body_text: 'x' })).status, 403);
    const mine = await t.api('GET', `/accounts/${accountId}`, sales);
    assert.equal(mine.status, 200);
    assert.equal(mine.json.data.account.imap_host, undefined);
    assert.equal(mine.json.data.account.username, undefined);
    const full = await t.api('GET', `/accounts/${accountId}`, owner);
    assert.equal(full.json.data.account.imap_host, 'mail.fake-mail.test');
  });

  it('lets a manager rename, pause, resume and make default; the password box can stay empty', async () => {
    const patched = await t.api('PATCH', `/accounts/${accountId}`, owner, { display_name: 'Bookings desk' });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.data.account.display_name, 'Bookings desk');
    assert.equal((await t.api('POST', `/accounts/${accountId}/state`, owner, { paused: true })).json.data.account.status, 'paused');
    assert.equal((await t.api('POST', `/accounts/${accountId}/state`, owner, { paused: false })).json.data.account.status, 'pending');
    assert.equal((await t.api('POST', `/accounts/${accountId}/default`, owner, {})).status, 200);
    const setup = (await t.api('GET', '/accounts/setup', owner)).json.data;
    assert.equal(setup.configured, true);
    assert.deepEqual(setup.site_mailboxes, [{ kind: 'contact', address: 'info@key2africa.test' }]);
    assert.equal(setup.presets[0].imap_host, 'imap.dreamhost.com');
    assert.equal((await t.api('POST', `/accounts/${accountId}/sync`, sales, {})).status, 202);
    await t.sync();
    assert.equal((await t.api('GET', '/overview', owner)).json.data.accounts[0].status, 'connected');
  });
});

describe('the phone shape', () => {
  it('gives the Mail tab only what the phone needs about a mailbox, in snake_case', async () => {
    const r = await t.api('GET', '/overview', owner);
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.deepEqual(
      Object.keys(r.json.data.accounts[0]).sort(),
      ['can_send', 'display_name', 'email_address', 'id', 'is_default', 'last_error', 'last_synced_at', 'signature_text', 'status', 'syncing', 'unread'].sort(),
    );
    const inbox = r.json.data.folders.find((f: { special_use: string }) => f.special_use === 'inbox');
    assert.equal(inbox.account_id, accountId);
    assert.equal(inbox.name, 'INBOX');
    assert.ok(snakeOnly(inbox));
    assert.equal(r.json.data.can_send, true);
  });

  it('suggests contacts from mail and enquiries by prefix', async () => {
    await t.db`insert into booking_requests (full_name, email) values ('Amina Juma', 'amina@example.test')`;
    const r = await t.api('GET', '/contacts?q=am', owner);
    assert.equal(r.status, 200);
    assert.ok(r.json.data.contacts.some((c: { address: string; source: string }) => c.address === 'amina@example.test' && c.source === 'customer'));
    const m = await t.api('GET', '/contacts?q=trav', owner);
    assert.ok(m.json.data.contacts.some((c: { address: string }) => c.address === guest.address));
  });

  it('keeps status, assignment and notes for the team', async () => {
    const thread = (await threadOf(ids.root))!;
    const people = (await t.api('GET', '/assignees', owner)).json.data.people as { user_id: string; full_name: string }[];
    assert.ok(people.some((p) => p.user_id === owner.id));
    assert.ok(!people.some((p) => p.user_id === finance.id));
    assert.equal((await t.api('PATCH', `/threads/${thread}`, owner, { assigned_user_id: finance.id })).json.errors[0].code, 'unknown_user');
    assert.equal((await t.api('PATCH', `/threads/${thread}`, owner, { status: 'pending', assigned_user_id: sales.id })).status, 200);
    const notes = await t.api('POST', `/threads/${thread}/notes`, owner, { body: 'Waiting for their dates (test)' });
    assert.equal(notes.status, 201);
    assert.equal(notes.json.data.notes[0].body, 'Waiting for their dates (test)');
    assert.equal(notes.json.data.notes[0].author_id, owner.id);
    assert.equal(notes.json.data.notes[0].author_name, 'Owner Person');
    const view = (await t.api('GET', `/threads/${thread}`, owner)).json.data.thread;
    assert.equal(view.status, 'pending');
    assert.equal(view.assigned_user_id, sales.id);
    assert.equal(view.assigned_name, 'Reservations Person');
  });
});

describe('links to booking enquiries', () => {
  let leadId: string;
  let reference: string;

  it('makes an enquiry from a conversation with only what the person entered, and shows the email on it', async () => {
    const family = (await threadOf(ids.root))!;
    const res = await t.api('POST', `/threads/${family}/lead`, owner, { full_name: 'Test Traveller', email: 'Traveller@Example.test', message: 'Family safari, 10 to 17 July.' });
    assert.equal(res.status, 201, res.text);
    reference = res.json.data.reference;
    leadId = res.json.data.lead_id;
    assert.match(reference, /^GF-BKG-\d{6}$/);
    const [row] = await t.db<{ fullName: string; email: string; message: string; status: string; paymentStatus: string; source: string; leadContext: { source: string; mail_thread_id: string } }[]>`
      select full_name, email, message, status::text as status, payment_status::text as payment_status, source, lead_context from booking_requests where id = ${leadId}`;
    assert.deepEqual(
      { ...row, leadContext: { source: row!.leadContext.source, mail_thread_id: row!.leadContext.mail_thread_id } },
      { fullName: 'Test Traveller', email: guest.address, message: 'Family safari, 10 to 17 July.', status: 'pending', paymentStatus: 'unpaid', source: 'admin_created', leadContext: { source: 'email', mail_thread_id: family } },
    );

    const links = (await t.api('GET', `/threads/${family}`, owner)).json.data.links as { entity_type: string; entity_id: string; label: string; lead_reference: string }[];
    assert.deepEqual(links.map((l) => [l.entity_type, l.entity_id, l.label, l.lead_reference]), [['booking', leadId, reference, reference]]);
    const linked = await t.api('GET', `/linked?lead_id=${leadId}`, owner);
    assert.equal(linked.json.data.can_read, true);
    assert.deepEqual(linked.json.data.threads.map((th: { thread_id: string }) => th.thread_id), [family]);
    // Bookings, but no mail: an empty answer, not an error.
    assert.deepEqual((await t.api('GET', `/linked?lead_id=${leadId}`, finance)).json.data, { threads: [], can_read: false });
  });

  it('suggests the open enquiry by exact address, refuses a second unless asked, and links by code', async () => {
    box.deliver('INBOX', { messageId: 'new-from-guest@example.test', subject: 'One more question', from: [guest], to: [me], date: at(0.1), internalDate: at(0.1), text: 'Do we need visas?' });
    await t.sync();
    const thread = (await threadOf('new-from-guest@example.test'))!;
    const view = (await t.api('GET', `/threads/${thread}`, owner)).json.data;
    assert.equal(view.suggestions.length, 1);
    assert.equal(view.suggestions[0].email, guest.address);
    assert.equal(view.suggestions[0].linked_customer, true);
    assert.deepEqual(view.suggestions[0].leads.map((l: { id: string; reference: string }) => [l.id, l.reference]), [[leadId, reference]]);

    const second = await t.api('POST', `/threads/${thread}/lead`, owner, { full_name: 'Test Traveller', email: guest.address, message: 'Visas' });
    assert.equal(second.status, 409);
    assert.deepEqual(second.json.errors[0], { code: 'open_lead_exists', reference, lead_id: leadId });

    // The phone links with entity_type "lead"; it is stored as a booking.
    const linked = await t.api('POST', `/threads/${thread}/links`, owner, { entity_type: 'lead', entity: reference.toLowerCase() });
    assert.equal(linked.status, 200);
    assert.deepEqual(linked.json.data.links.map((l: { entity_type: string; entity_id: string }) => [l.entity_type, l.entity_id]), [['booking', leadId]]);
    const after = (await t.api('GET', `/threads/${thread}`, owner)).json.data;
    assert.deepEqual(after.suggestions, []);

    const allowed = await t.api('POST', `/threads/${thread}/lead`, owner, { full_name: '', email: guest.address, allow_second: true });
    assert.equal(allowed.status, 201);
    assert.notEqual(allowed.json.data.reference, reference);
    const [row] = await t.db<{ fullName: string }[]>`select full_name from booking_requests where id = ${allowed.json.data.lead_id}`;
    assert.equal(row!.fullName, guest.address);
  });

  it('links a quotation by its code, unlinks, and refuses what does not exist', async () => {
    const thread = (await threadOf(ids.root))!;
    const [q] = await t.db<{ id: string }[]>`insert into quotations (quote_code, booking_request_id, customer_email, title, status) values ('Q-0042', ${leadId}, ${guest.address}, 'Northern circuit', 'sent') returning id`;
    const r = await t.api('POST', `/threads/${thread}/links`, owner, { entity_type: 'quotation', entity: 'q-0042' });
    assert.equal(r.status, 200);
    const link = r.json.data.links.find((l: { entity_type: string }) => l.entity_type === 'quotation');
    assert.deepEqual([link.entity_id, link.label, link.detail, link.lead_reference], [q!.id, 'Q-0042', 'sent', reference]);
    assert.equal((await t.api('POST', `/threads/${thread}/links`, owner, { entity_type: 'booking', entity: 'GF-BKG-999999' })).status, 404);
    assert.equal((await t.api('POST', `/threads/${thread}/links`, owner, { entity_type: 'customer', entity: guest.address })).status, 422);
    const off = await t.api('DELETE', `/threads/${thread}/links/${link.id}`, owner);
    assert.equal(off.status, 200);
    assert.ok(!off.json.data.links.some((l: { id: string }) => l.id === link.id));
    // Guest support may read bookings but not create them.
    assert.equal((await t.api('POST', `/threads/${thread}/lead`, support, { email: guest.address })).status, 403);
  });

  it('fills templates from records, and leaves what it cannot fill visible', async () => {
    const created = await t.api('POST', '/templates', owner, { name: 'Thanks (test)', subject: 'Thank you, {{lead_reference}}', body_text: 'Dear {{first_name}}, thank you. {{my_name}}, {{company_name}}. {{unknown}}' });
    assert.equal(created.status, 201);
    assert.equal((await t.api('POST', '/templates', owner, { name: 'Thanks (test)', body_text: 'again' })).json.errors[0].code, 'template_exists');
    const list = (await t.api('GET', '/templates', sales)).json.data;
    assert.ok(list.placeholders.includes('first_name'));
    const tpl = list.templates.find((x: { name: string }) => x.name === 'Thanks (test)');
    assert.ok(snakeOnly(tpl));
    const thread = (await threadOf(ids.root))!;
    const out = await t.api('POST', `/templates/${tpl.id}/render`, owner, { account_id: accountId, thread_id: thread });
    assert.equal(out.status, 200);
    assert.equal(out.json.data.subject, `Thank you, ${reference}`);
    assert.equal(out.json.data.body_text, 'Dear Test, thank you. Owner Person, Key2africa Tours and Safaris ltd. {{unknown}}');
    const bare = await t.api('POST', `/templates/${tpl.id}/render`, owner, { account_id: accountId });
    assert.deepEqual(bare.json.data.missing.sort(), ['customer_name', 'first_name', 'lead_reference'].filter((k) => bare.json.data.body_text.includes(`{{${k}}}`) || bare.json.data.subject.includes(`{{${k}}}`)).sort());
    assert.equal((await t.api('PUT', `/templates/${tpl.id}`, owner, { name: 'Thanks (test)', body_text: 'Changed' })).status, 200);
    assert.equal((await t.api('DELETE', `/templates/${tpl.id}`, owner)).status, 200);
  });
});

describe('notifications for new mail', () => {
  it('pushes a new inbox email once: the sender and the subject, never the text, to the right people', async () => {
    t.pushes.length = 0;
    box.deliver('INBOX', { messageId: 'new-1@example.test', subject: 'Zanzibar add-on?', from: [guest], to: [me], date: at(0), internalDate: at(0), text: 'PRIVATE BODY TEXT' });
    await t.sync();
    await t.sync();
    const got = mailPushes();
    assert.equal(got.length, 1);
    const { push, key } = got[0]!;
    const [row] = await t.db<{ id: string; threadId: string }[]>`select id, thread_id from mail_messages where message_key = 'new-1@example.test'`;
    assert.deepEqual({ ...push, siteUserIds: undefined }, { topic: 'mail', title: 'Test Traveller', body: 'Zanzibar add-on?', target: { type: 'mail_thread', id: row!.threadId }, tag: `mail-thread-${row!.threadId}`, siteUserIds: undefined });
    assert.equal(key, `amani-push-mail-${row!.id}`);
    assert.ok(!JSON.stringify(push).includes('PRIVATE BODY TEXT'));
    // The owner (manages mail) and the mailbox's member; nobody else.
    assert.deepEqual([...push.siteUserIds].sort(), [owner.id, sales.id].sort());
  });

  it('asks who hears at the moment of sending: never a member whose role lost mail, never someone deactivated', async () => {
    await t.db`insert into mail_account_members (account_id, user_id, can_send) values (${accountId}, ${finance.id}, false)`;
    assert.deepEqual((await mailAudience(t.db, accountId)).sort(), [owner.id, sales.id].sort());
    await t.db`update admin_users set is_active = false where id = ${sales.id}`;
    assert.deepEqual(await mailAudience(t.db, accountId), [owner.id]);
    await t.db`update admin_users set is_active = true where id = ${sales.id}`;
    await t.db`delete from mail_account_members where user_id = ${finance.id}`;
  });

  it('stays quiet for our own mail, automatic mail, junk and mail read elsewhere', async () => {
    t.pushes.length = 0;
    box.deliver('INBOX', { messageId: 'own-1@key2africa.test', subject: 'Copy to self', from: [me], to: [me], date: at(0), internalDate: at(0), text: 'x' });
    box.deliver('INBOX', { messageId: 'auto-1@example.test', subject: 'Out of office', from: [guest], to: [me], date: at(0), internalDate: at(0), text: 'x', autoGenerated: true });
    box.deliver('Junk', { messageId: 'junk-1@example.test', subject: 'Win a prize', from: [guest], to: [me], date: at(0), internalDate: at(0), text: 'x' });
    box.deliver('INBOX', { messageId: 'seen-1@example.test', subject: 'Already read', from: [guest], to: [me], date: at(0), internalDate: at(0), text: 'x' }, ['\\Seen']);
    await t.sync();
    assert.deepEqual(mailPushes(), []);
  });

  it(`sends one "N new emails" instead of more than ${MAIL_PUSH_CAP}`, async () => {
    t.pushes.length = 0;
    for (let i = 0; i < MAIL_PUSH_CAP + 2; i++) {
      box.deliver('INBOX', { messageId: `burst-${i}@example.test`, subject: `Burst ${i}`, from: [guest], to: [me], date: at(0), internalDate: at(0), text: 'x' });
    }
    await t.sync();
    const got = mailPushes();
    assert.equal(got.length, 1);
    assert.equal(got[0]!.push.title, `${MAIL_PUSH_CAP + 2} new emails`);
    assert.equal(got[0]!.push.body, ADDRESS);
    assert.deepEqual(got[0]!.push.target, { type: 'mail_inbox', id: accountId });
    assert.match(got[0]!.key, new RegExp(`^amani-push-mail-batch-[0-9a-f-]{36}-${MAIL_PUSH_CAP + 2}$`));
  });
});

describe('removing a mailbox', () => {
  it('deletes only the CMS copy, and is audited', async () => {
    const sentBefore = box.sent.length;
    const inboxBefore = box.folder('INBOX').messages.size;
    assert.equal((await t.api('DELETE', `/accounts/${accountId}`, sales)).status, 403);
    const r = await t.api('DELETE', `/accounts/${accountId}`, owner);
    assert.equal(r.status, 200);
    assert.equal(await t.count('select count(*) as n from mail_accounts'), 0);
    assert.equal(await t.count('select count(*) as n from mail_messages'), 0);
    assert.equal(box.folder('INBOX').messages.size, inboxBefore);
    assert.equal(box.sent.length, sentBefore);
    assert.equal(await t.count(`select count(*) as n from audit_logs where action = 'mail.account_removed'`), 1);
  });
});

describe('secrets', () => {
  it('never answered with a password, and never with server settings outside the manager screens', () => {
    const all = t.seen.join('\n');
    assert.ok(!all.includes(PASSWORD));
    assert.ok(!all.includes('"secret"'));
    assert.ok(!all.includes('"password"'));
  });
});
