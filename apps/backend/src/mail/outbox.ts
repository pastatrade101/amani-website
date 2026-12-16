import { env } from '../config/env';
import { randomUUID } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer';
import { z } from 'zod';
import type { Sql } from './db';
import { maybeOne, one, tx } from './db';
import { audit, type AuditActor } from './audit';
import type { Clock } from './clock';
import { badRequest, conflict, notFound, unprocessable } from './errors';
import { connectionFor } from './accounts';
import { queue } from './actions';
import { ADDRESS, replyReferences, snippetOf } from './mime';
import { MailSendError, type MailProvider, type MailSession, type RemoteAddress } from './provider';
import { textToHtml } from './sanitize';
import { composeHtml, type SignatureCard } from './signature-card';
import type { MailKeys } from './secrets';

/** Where the signature card's icons are served: the public website (first FRONTEND_URL). */
export const signatureAssets = () => env.FRONTEND_URL.split(',')[0]!.trim();
import { refreshThreads, resolveThread } from './sync';

/*
 * The outbox (mail_outbox): drafts and messages on their way out.
 *
 *   queued   → waiting to be sent (also after a temporary refusal, with a gap)
 *   sending  → claimed by one process under a ten-minute lease
 *   sent     → the provider's SMTP server answered 250 to the message
 *   failed   → refused, or cut off part-way (then it may or may not have gone:
 *              never retried by itself, so it is never sent twice)
 *
 * The Message-ID is fixed when the message is queued, so the copy saved to
 * Sent and the reply threading always match what was sent. A double click,
 * a resubmitted form or a retried request carries the same idempotency key
 * and finds the row already there.
 */

export const Address = z.object({
  name: z.string().trim().max(200).default(''),
  address: z.string().trim().toLowerCase().max(320).regex(ADDRESS, 'That is not an email address'),
});

export const ComposeInput = z.object({
  accountId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(100),
  mode: z.enum(['new', 'reply', 'reply_all', 'forward']).default('new'),
  /** The message answered or forwarded. */
  replyToMessageId: z.string().uuid().optional(),
  to: z.array(Address).max(100).default([]),
  cc: z.array(Address).max(100).default([]),
  bcc: z.array(Address).max(100).default([]),
  subject: z.string().max(998).default(''),
  bodyText: z.string().max(500_000).default(''),
  uploadIds: z.array(z.string().uuid()).max(20).default([]),
  /** Attachments of the forwarded message to send on. */
  forwardAttachmentIds: z.array(z.string().uuid()).max(40).default([]),
  /** A saved draft this replaces. */
  draftId: z.string().uuid().optional(),
});
export type ComposeInput = z.infer<typeof ComposeInput>;

export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const SEND_RETRY_MINUTES = [1, 5, 20, 60] as const;
const LEASE = '10 minutes';

interface OutboxRow {
  id: string;
  accountId: string;
  createdBy: string | null;
  mode: 'new' | 'reply' | 'reply_all' | 'forward';
  replyToMessageId: string | null;
  threadId: string | null;
  toList: RemoteAddress[];
  ccList: RemoteAddress[];
  bccList: RemoteAddress[];
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  uploadIds: string[];
  forwardAttachmentIds: string[];
  inReplyTo: string | null;
  referencesIds: string[];
  rfcMessageId: string;
  status: 'draft' | 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  sentAt: Date | null;
  updatedAt: Date;
  draftFolderId: string | null;
  draftUid: number | null;
}

const domainOf = (address: string) => address.split('@')[1] ?? 'localhost';

interface Ctx {
  actor: AuditActor;
  userId: string;
  requestId?: string;
  ip?: string;
}

async function prepare(t: Sql, input: ComposeInput, userId: string) {
  const account = await maybeOne(t<{ id: string; emailAddress: string; signatureText: string; signatureCard: SignatureCard | null }[]>`
    select id, email_address, signature_text, signature_card from mail_accounts where id = ${input.accountId}`);
  if (!account) throw notFound('Mailbox');
  let parent: { id: string; threadId: string; rfcMessageId: string | null; referencesIds: string[]; inReplyTo: string | null } | undefined;
  if (input.replyToMessageId) {
    parent = await maybeOne(t<{ id: string; threadId: string; rfcMessageId: string | null; referencesIds: string[]; inReplyTo: string | null }[]>`
      select id, thread_id, rfc_message_id, references_ids, in_reply_to from mail_messages where id = ${input.replyToMessageId} and account_id = ${account.id}`);
    if (!parent) throw notFound('The message being answered');
  }
  if (input.mode !== 'new' && !parent) throw badRequest('reply_to_required', 'Say which message this answers or forwards');
  if (input.forwardAttachmentIds.length) {
    if (!parent) throw badRequest('forward_without_message', 'Attachments can only be forwarded with their message');
    const { n } = await one(t<{ n: number }[]>`select count(*)::int as n from mail_attachments where id = any(${input.forwardAttachmentIds}) and message_id = ${parent.id}`);
    if (n !== input.forwardAttachmentIds.length) throw badRequest('attachment_not_found', 'An attachment does not belong to the forwarded message');
  }
  if (input.uploadIds.length) {
    const { n, bytes } = await one(t<{ n: number; bytes: number }[]>`
      select count(*)::int as n, coalesce(sum(size_bytes), 0)::int as bytes from mail_uploads where id = any(${input.uploadIds}) and user_id = ${userId}`);
    if (n !== input.uploadIds.length) throw badRequest('upload_not_found', 'An attached file was not found; attach it again');
    const fwd = input.forwardAttachmentIds.length
      ? (await one(t<{ bytes: number }[]>`select coalesce(sum(size_bytes), 0)::int as bytes from mail_attachments where id = any(${input.forwardAttachmentIds})`)).bytes
      : 0;
    if (bytes + fwd > MAX_TOTAL_BYTES) throw unprocessable('too_large', `Attachments come to more than ${MAX_TOTAL_BYTES / 1024 / 1024} MB; send fewer or smaller files`);
  }
  return { account, parent };
}

/** Queues a message to send. Answers the same row for the same idempotency key. */
export async function queueSend(db: Sql, input: ComposeInput, ctx: Ctx): Promise<{ id: string; status: string; replay: boolean }> {
  const recipients = input.to.length + input.cc.length + input.bcc.length;
  if (!recipients) throw badRequest('no_recipients', 'Add at least one recipient', { field: 'to' });
  if (!input.subject.trim() && !input.bodyText.trim()) throw badRequest('empty_message', 'Write a subject or a message');
  const prior = await maybeOne(db<{ id: string; status: string }[]>`select id, status from mail_outbox where idempotency_key = ${input.idempotencyKey}`);
  if (prior && prior.status !== 'draft') return { ...prior, replay: true };
  return tx(db, async (t) => {
    const { account, parent } = await prepare(t, input, ctx.userId);
    const fields = {
      mode: input.mode,
      reply_to_message_id: parent?.id ?? null,
      thread_id: parent?.threadId ?? null,
      to_list: t.json(input.to as never),
      cc_list: t.json(input.cc as never),
      bcc_list: t.json(input.bcc as never),
      subject: input.subject,
      body_text: input.bodyText,
      body_html: composeHtml(input.bodyText, account.signatureText, account.signatureCard, signatureAssets()),
      upload_ids: input.uploadIds,
      forward_attachment_ids: input.forwardAttachmentIds,
      in_reply_to: input.mode === 'forward' ? null : (parent?.rfcMessageId ?? null),
      references_ids: parent ? replyReferences(parent) : [],
      status: 'queued',
      next_attempt_at: new Date(0),
      error: null,
    };
    let id: string;
    if (input.draftId) {
      const d = await maybeOne(t<{ id: string; status: string }[]>`
        select id, status from mail_outbox where id = ${input.draftId} and created_by = ${ctx.userId} and account_id = ${account.id} for update`);
      if (!d) throw notFound('Draft');
      if (d.status !== 'draft') return { id: d.id, status: d.status, replay: true };
      await t`update mail_outbox set ${t(fields as never)}, idempotency_key = ${input.idempotencyKey} where id = ${d.id}`;
      id = d.id;
    } else {
      const row = await maybeOne(t<{ id: string }[]>`
        insert into mail_outbox ${t({ ...fields, account_id: account.id, created_by: ctx.userId, idempotency_key: input.idempotencyKey, rfc_message_id: `${randomUUID()}@${domainOf(account.emailAddress)}` } as never)}
        on conflict (idempotency_key) do nothing returning id`);
      if (!row) {
        const again = await one(t<{ id: string; status: string }[]>`select id, status from mail_outbox where idempotency_key = ${input.idempotencyKey}`);
        return { ...again, replay: true };
      }
      id = row.id;
    }
    await audit(t, {
      actor: ctx.actor, action: 'mail.send_queued', entityType: 'mail_outbox', entityId: id,
      data: { account_id: account.id, mode: input.mode, recipients, attachments: input.uploadIds.length + input.forwardAttachmentIds.length },
      requestId: ctx.requestId, ip: ctx.ip,
    });
    return { id, status: 'queued', replay: false };
  });
}

/** Saves (or updates) a draft here and in the mailbox's Drafts folder. */
export async function saveDraft(db: Sql, input: ComposeInput, ctx: Ctx): Promise<{ id: string }> {
  return tx(db, async (t) => {
    const { account, parent } = await prepare(t, input, ctx.userId);
    const fields = {
      mode: input.mode,
      reply_to_message_id: parent?.id ?? null,
      thread_id: parent?.threadId ?? null,
      to_list: t.json(input.to as never),
      cc_list: t.json(input.cc as never),
      bcc_list: t.json(input.bcc as never),
      subject: input.subject,
      body_text: input.bodyText,
      body_html: composeHtml(input.bodyText, account.signatureText, account.signatureCard, signatureAssets()),
      upload_ids: input.uploadIds,
      forward_attachment_ids: input.forwardAttachmentIds,
      in_reply_to: input.mode === 'forward' ? null : (parent?.rfcMessageId ?? null),
      references_ids: parent ? replyReferences(parent) : [],
    };
    let row: { id: string; draftFolderId: string | null; draftUid: number | null };
    if (input.draftId) {
      const d = await maybeOne(t<{ id: string; status: string; draftFolderId: string | null; draftUid: number | null }[]>`
        select id, status, draft_folder_id, draft_uid from mail_outbox where id = ${input.draftId} and created_by = ${ctx.userId} for update`);
      if (!d) throw notFound('Draft');
      if (d.status !== 'draft') throw conflict('not_a_draft', 'This message has already been sent');
      await t`update mail_outbox set ${t(fields as never)} where id = ${d.id}`;
      row = d;
    } else {
      row = await one(t<{ id: string; draftFolderId: string | null; draftUid: number | null }[]>`
        insert into mail_outbox ${t({ ...fields, account_id: account.id, created_by: ctx.userId, idempotency_key: `draft-${randomUUID()}`, status: 'draft', rfc_message_id: `${randomUUID()}@${domainOf(account.emailAddress)}` } as never)}
        returning id, draft_folder_id, draft_uid`);
    }
    const drafts = await maybeOne(t<{ id: string }[]>`select id from mail_folders where account_id = ${account.id} and special_use = 'drafts' and removed_at is null limit 1`);
    if (drafts) {
      // The append replaces the copy saved before it (mail/actions.ts), whichever order the saves land in.
      await queue(t, account.id, 'append', { folderId: drafts.id, outboxId: row.id, as: 'draft', flags: ['\\Draft', '\\Seen'], draftMessageId: `draft-${randomUUID()}@${domainOf(account.emailAddress)}` }, ctx.userId);
    }
    return { id: row.id };
  });
}

export async function discardDraft(db: Sql, id: string, userId: string): Promise<void> {
  await tx(db, async (t) => {
    const d = await maybeOne(t<{ accountId: string; draftFolderId: string | null; draftUid: number | null }[]>`
      update mail_outbox set status = 'cancelled' where id = ${id} and created_by = ${userId} and status = 'draft'
      returning account_id, draft_folder_id, draft_uid`);
    if (!d) throw notFound('Draft');
    if (d.draftFolderId && d.draftUid) await queue(t, d.accountId, 'remove_draft', { folderId: d.draftFolderId, uid: d.draftUid }, userId);
  });
}

/** A failed message back in the queue. Refused when it may have gone out already, unless the person says to. */
export async function retrySend(db: Sql, id: string, userId: string, o: { confirmMaybeSent?: boolean } = {}): Promise<void> {
  const row = await maybeOne(db<{ status: string; error: string | null }[]>`select status, error from mail_outbox where id = ${id} and created_by = ${userId}`);
  if (!row) throw notFound('Message');
  if (row.status !== 'failed') throw conflict('not_failed', 'Only a message that failed can be sent again');
  if (row.error?.includes('may or may not') && !o.confirmMaybeSent) {
    throw conflict('maybe_sent', 'This message may already have been delivered. Check the Sent folder or ask the recipient before sending it again.');
  }
  await db`update mail_outbox set status = 'queued', attempts = 0, next_attempt_at = now(), error = null where id = ${id}`;
}

export async function cancelQueued(db: Sql, id: string, userId: string): Promise<void> {
  const r = await db`update mail_outbox set status = 'cancelled' where id = ${id} and created_by = ${userId} and status = 'queued' returning id`;
  if (!r.length) throw conflict('not_queued', 'Only a message still waiting in the queue can be cancelled');
}

// ---------------------------------------------------------------- building and sending

export interface OutboxDeps {
  db: Sql;
  keys: MailKeys;
  provider: MailProvider;
  clock: Clock;
  log?: { warn(obj: object, msg: string): void; info?(obj: object, msg: string): void };
}

const fmt = (a: RemoteAddress) => (a.name ? { name: a.name, address: a.address } : a.address);

async function attachmentsOf(deps: OutboxDeps, row: OutboxRow, session: () => Promise<MailSession>) {
  const out: { filename: string; content: Buffer; contentType: string }[] = [];
  if (row.uploadIds.length) {
    const ups = await deps.db<{ id: string; filename: string; contentType: string; data: Buffer }[]>`
      select id, filename, content_type, data from mail_uploads where id = any(${row.uploadIds})`;
    for (const id of row.uploadIds) {
      const u = ups.find((x) => x.id === id);
      if (!u) throw new MailSendError('An attached file is no longer available; attach it again', true, false);
      out.push({ filename: u.filename, content: u.data, contentType: u.contentType });
    }
  }
  if (row.forwardAttachmentIds.length) {
    const atts = await deps.db<{ id: string; part: string; filename: string; contentType: string; data: Buffer | null; path: string | null; uid: number | null }[]>`
      select a.id, a.part, a.filename, a.content_type, a.data,
             (select f.path from mail_locations l join mail_folders f on f.id = l.folder_id where l.message_id = a.message_id order by l.created_at limit 1) as path,
             (select l.uid from mail_locations l where l.message_id = a.message_id order by l.created_at limit 1) as uid
      from mail_attachments a where a.id = any(${row.forwardAttachmentIds})`;
    for (const a of atts) {
      let content = a.data;
      if (!content) {
        if (!a.path || !a.uid) throw new MailSendError(`The forwarded file ${a.filename} is no longer in the mailbox`, true, false);
        const d = await (await session()).download(a.path, a.uid, a.part, MAX_TOTAL_BYTES);
        if (!d || d.truncated) throw new MailSendError(`The forwarded file ${a.filename} could not be read from the mailbox`, true, true);
        content = d.content;
      }
      out.push({ filename: a.filename, content, contentType: a.contentType });
    }
  }
  return out;
}

async function build(row: OutboxRow, from: { name: string; address: string }, attachments: { filename: string; content: Buffer; contentType: string }[], o: { keepBcc: boolean; date: Date; messageId?: string }) {
  const composer = new MailComposer({
    from: { name: from.name, address: from.address },
    to: row.toList.map(fmt),
    cc: row.ccList.map(fmt),
    bcc: row.bccList.map(fmt),
    subject: row.subject,
    text: row.bodyText,
    html: row.bodyHtml ?? textToHtml(row.bodyText),
    messageId: `<${o.messageId ?? row.rfcMessageId}>`,
    date: o.date,
    ...(row.inReplyTo ? { inReplyTo: `<${row.inReplyTo}>` } : {}),
    ...(row.referencesIds.length ? { references: row.referencesIds.map((r) => `<${r}>`).join(' ') } : {}),
    attachments,
    headers: { 'X-Mailer': 'Key2africa CMS' },
  });
  const node = composer.compile();
  node.keepBcc = o.keepBcc;
  return node.build();
}

const ROW = (db: Sql) => db`
  id, account_id, created_by, mode, reply_to_message_id, thread_id, to_list, cc_list, bcc_list, subject, body_text, body_html,
  upload_ids, forward_attachment_ids, in_reply_to, references_ids, rfc_message_id, status, attempts, sent_at, updated_at, draft_folder_id, draft_uid`;

/** The bytes of an outbox row as saved to Sent or Drafts (Bcc kept, for the sender's own record). */
export async function rawForAppend(deps: OutboxDeps, outboxId: string, session: MailSession, o: { draftMessageId?: string } = {}): Promise<Buffer | null> {
  const row = await maybeOne(deps.db<OutboxRow[]>`select ${ROW(deps.db)} from mail_outbox where id = ${outboxId}`);
  if (!row || row.status === 'cancelled') return null;
  const acc = await one(deps.db<{ displayName: string; emailAddress: string }[]>`select display_name, email_address from mail_accounts where id = ${row.accountId}`);
  const atts = await attachmentsOf(deps, row, async () => session);
  return build(row, { name: acc.displayName, address: acc.emailAddress }, atts, { keepBcc: true, date: row.sentAt ?? row.updatedAt, messageId: o.draftMessageId });
}

/** Messages whose lease ran out mid-send: unknown outcome, so failed and never retried by themselves. */
export async function failInterrupted(db: Sql): Promise<number> {
  const r = await db`
    update mail_outbox set status = 'failed', lease_until = null,
      error = 'The send was interrupted, so this message may or may not have been delivered. Check the Sent folder before sending it again.'
    where status = 'sending' and lease_until < now() returning id`;
  return r.count;
}

async function claim(db: Sql): Promise<OutboxRow | undefined> {
  return maybeOne(db<OutboxRow[]>`
    update mail_outbox set status = 'sending', attempts = attempts + 1, lease_until = now() + ${LEASE}::interval
    where id = (select id from mail_outbox where status = 'queued' and next_attempt_at <= now()
                order by next_attempt_at, created_at limit 1 for update skip locked)
    returning ${ROW(db)}`);
}

export interface DeliveryReport {
  sent: number;
  retrying: number;
  failed: number;
  accounts: string[];
}

/** Sends what is due, one message at a time. Returns the accounts that sent something (their sync should run). */
export async function deliverOutbox(deps: OutboxDeps, opts: { limit?: number } = {}): Promise<DeliveryReport> {
  const report: DeliveryReport = { sent: 0, retrying: 0, failed: 0, accounts: [] };
  report.failed += await failInterrupted(deps.db);
  for (let n = 0; n < (opts.limit ?? 20); n++) {
    const row = await claim(deps.db);
    if (!row) break;
    const r = await sendOne(deps, row);
    report[r]++;
    if (r === 'sent' && !report.accounts.includes(row.accountId)) report.accounts.push(row.accountId);
  }
  return report;
}

async function sendOne(deps: OutboxDeps, row: OutboxRow): Promise<'sent' | 'retrying' | 'failed'> {
  const { db } = deps;
  let session: MailSession | null = null;
  try {
    const acc = await one(db<{ displayName: string; emailAddress: string }[]>`select display_name, email_address from mail_accounts where id = ${row.accountId}`);
    const conn = await connectionFor(db, deps.keys, row.accountId);
    const atts = await attachmentsOf(deps, row, async () => (session ??= await deps.provider.connect(conn)));
    const date = deps.clock.now();
    const raw = await build(row, { name: acc.displayName, address: acc.emailAddress }, atts, { keepBcc: false, date });
    const to = [...new Set([...row.toList, ...row.ccList, ...row.bccList].map((a) => a.address))];
    const res = await deps.provider.send(conn, { from: acc.emailAddress, to }, raw);
    await tx(db, async (t) => {
      const notAccepted = res.rejected.length ? `Not accepted for: ${res.rejected.join(', ')}` : null;
      await t`update mail_outbox set status = 'sent', sent_at = ${date}, smtp_response = ${res.response}, error = ${notAccepted}, lease_until = null where id = ${row.id}`;
      await recordSent(t, row, acc, date, atts.map((a) => a.filename));
    });
    return 'sent';
  } catch (e) {
    const err = e instanceof MailSendError ? e : new MailSendError(e instanceof Error ? e.message : String(e), true, true);
    const gap = SEND_RETRY_MINUTES[row.attempts - 1];
    if (err.notSent && err.retryable && gap !== undefined) {
      await db`update mail_outbox set status = 'queued', lease_until = null, error = ${err.message.slice(0, 500)},
                 next_attempt_at = now() + ${`${gap} minutes`}::interval where id = ${row.id}`;
      return 'retrying';
    }
    // Cut off part-way: say so in the words retrySend looks for, so it is never sent twice without a person deciding.
    const text = err.notSent || err.message.includes('may or may not') ? err.message : `This message may or may not have been delivered (${err.message})`;
    await db`update mail_outbox set status = 'failed', lease_until = null, error = ${text.slice(0, 500)} where id = ${row.id}`;
    deps.log?.warn({ outbox: row.id, err: err.message }, 'mail not sent');
    return 'failed';
  } finally {
    if (session) await (session as MailSession).close().catch(() => {});
  }
}

/** The sent message in its thread at once, the copy queued for Sent, the answered message flagged. */
async function recordSent(t: Sql, row: OutboxRow, acc: { displayName: string; emailAddress: string }, date: Date, attachmentNames: string[]) {
  const threadId = row.threadId ?? (await resolveThread(t, row.accountId, row.rfcMessageId, row.inReplyTo, row.referencesIds));
  const msg = await maybeOne(t<{ id: string }[]>`
    insert into mail_messages (account_id, thread_id, message_key, rfc_message_id, in_reply_to, references_ids, from_name, from_address,
                               to_list, cc_list, bcc_list, subject, snippet, body_text, body_html, sent_at, received_at,
                               has_attachments, attachment_names, outbound)
    values (${row.accountId}, ${threadId}, ${row.rfcMessageId}, ${row.rfcMessageId}, ${row.inReplyTo}, ${row.referencesIds},
            ${acc.displayName}, ${acc.emailAddress}, ${t.json(row.toList as never)}, ${t.json(row.ccList as never)}, ${t.json(row.bccList as never)},
            ${row.subject}, ${snippetOf(row.bodyText)}, ${row.bodyText}, ${row.bodyHtml}, ${date}, ${date},
            ${attachmentNames.length > 0}, ${attachmentNames}, true)
    on conflict (account_id, message_key) do nothing returning id`);
  const messageId = msg?.id ?? (await one(t<{ id: string }[]>`select id from mail_messages where account_id = ${row.accountId} and message_key = ${row.rfcMessageId}`)).id;
  await t`update mail_outbox set message_id = ${messageId}, thread_id = ${threadId} where id = ${row.id}`;
  await refreshThreads(t, [threadId]);

  const sent = await maybeOne(t<{ id: string }[]>`select id from mail_folders where account_id = ${row.accountId} and special_use = 'sent' and removed_at is null limit 1`);
  if (sent) await queue(t, row.accountId, 'append', { folderId: sent.id, outboxId: row.id, as: 'sent', flags: ['\\Seen'], date: date.toISOString(), messageIds: [messageId] }, row.createdBy);
  else await t`update mail_outbox set saved_to_sent = false where id = ${row.id}`;

  if (row.replyToMessageId && row.mode !== 'forward') {
    const locs = await t<{ folderId: string; uid: number }[]>`
      update mail_locations set answered = true where message_id = ${row.replyToMessageId} and not answered returning folder_id, uid`;
    if (locs.length) await queue(t, row.accountId, 'flags', { locations: locs, add: ['\\Answered'], messageIds: [row.replyToMessageId] }, row.createdBy);
  }
  if (row.draftFolderId && row.draftUid) await queue(t, row.accountId, 'remove_draft', { folderId: row.draftFolderId, uid: row.draftUid }, row.createdBy);
  await audit(t, { actor: { type: 'system' }, action: 'mail.sent', entityType: 'mail_outbox', entityId: row.id, data: { account_id: row.accountId, message_id: messageId } });
}

/** Files attached while writing, kept until their message is sent and saved, or for two days. */
export async function cleanUploads(db: Sql): Promise<void> {
  await db`
    delete from mail_uploads u where u.created_at < now() - interval '2 days'
      and not exists (select 1 from mail_outbox o where u.id = any(o.upload_ids) and (o.status in ('draft', 'queued', 'sending') or (o.status = 'sent' and not o.saved_to_sent and o.sent_at > now() - interval '1 day')))`;
}
