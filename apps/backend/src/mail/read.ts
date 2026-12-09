import { z } from 'zod';
import type { Sql } from './db';
import { maybeOne } from './db';
import { notFound } from './errors';
import { connectionFor } from './accounts';
import type { MailProvider } from './provider';
import { renderEmailHtml } from './sanitize';
import type { MailKeys } from './secrets';

/*
 * Reading the synchronised copy: folders, the thread list (unified or per
 * account and folder, with search), one thread with its messages, and an
 * attachment fetched from the provider when opened. Every function takes the
 * account ids the caller may see (mail/accounts.ts → accessibleAccounts)
 * and never returns anything outside them.
 */

export interface FolderView {
  id: string;
  accountId: string;
  path: string;
  name: string;
  specialUse: string | null;
  total: number;
  unread: number;
  lastSyncedAt: Date | null;
}

export async function listFolders(db: Sql, accountIds: string[]): Promise<FolderView[]> {
  if (!accountIds.length) return [];
  return db<FolderView[]>`
    select id, account_id, path, name, special_use, total, unread, last_synced_at from mail_folders
    where account_id = any(${accountIds}) and selectable and removed_at is null
    order by account_id,
      array_position(array['inbox','drafts','sent','archive','junk','trash']::text[], special_use) nulls last, lower(path)`;
}

const bool = z.preprocess((v) => (v === 'true' || v === '1' || v === true ? true : v === 'false' || v === '0' || v === false ? false : undefined), z.boolean().optional());
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

export const ThreadQuery = z.object({
  accountId: z.string().uuid().optional(),
  folderId: z.string().uuid().optional(),
  /** A view across the accounts: the inbox (default), a kind of folder, flagged, or assigned to me. */
  box: z.enum(['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash', 'flagged', 'assigned', 'all']).default('inbox'),
  q: z.string().trim().max(200).optional(),
  from: z.string().trim().max(200).optional(),
  to: z.string().trim().max(200).optional(),
  subject: z.string().trim().max(200).optional(),
  attachment: z.string().trim().max(200).optional(),
  hasAttachments: bool,
  unread: bool,
  flagged: bool,
  after: day,
  before: day,
  status: z.enum(['open', 'pending', 'closed']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});
export type ThreadQuery = z.infer<typeof ThreadQuery>;

export interface ThreadSummary {
  id: string;
  accountId: string;
  accountAddress: string;
  accountName: string;
  subject: string;
  snippet: string;
  participants: string[];
  messageCount: number;
  unreadCount: number;
  flagged: boolean;
  hasAttachments: boolean;
  lastMessageAt: Date | null;
  status: 'open' | 'pending' | 'closed';
  assignedUserId: string | null;
  assignedName: string | null;
  links: number;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function encodeCursor(t: Date | null, id: string): string {
  return Buffer.from(`${t ? t.toISOString() : ''}|${id}`).toString('base64url');
}
function decodeCursor(c: string): { t: Date | null; id: string } | null {
  const [t, id] = Buffer.from(c, 'base64url').toString('utf8').split('|');
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const d = t ? new Date(t) : null;
  return { t: d && !Number.isNaN(d.getTime()) ? d : null, id };
}

export async function listThreads(db: Sql, accountIds: string[], q: ThreadQuery, userId: string): Promise<{ threads: ThreadSummary[]; next: string | null }> {
  const ids = q.accountId ? accountIds.filter((a) => a === q.accountId) : accountIds;
  if (!ids.length) return { threads: [], next: null };
  const folderCond = q.folderId
    ? db`f.id = ${q.folderId}`
    : q.box === 'flagged'
      ? db`l.flagged`
      : q.box === 'assigned' || q.box === 'all'
        ? db`coalesce(f.special_use, '') not in ('trash', 'junk')`
        : db`f.special_use = ${q.box}`;
  const conds = [folderCond];
  if (q.q) conds.push(db`m.search @@ websearch_to_tsquery('simple', ${q.q})`);
  if (q.from) conds.push(db`(m.from_address ilike ${like(q.from)} or m.from_name ilike ${like(q.from)})`);
  if (q.to) conds.push(db`(m.to_list::text ilike ${like(q.to)} or m.cc_list::text ilike ${like(q.to)} or m.bcc_list::text ilike ${like(q.to)})`);
  if (q.subject) conds.push(db`m.subject ilike ${like(q.subject)}`);
  if (q.attachment) conds.push(db`exists (select 1 from mail_attachments x where x.message_id = m.id and x.filename ilike ${like(q.attachment)} and not x.inline)`);
  if (q.hasAttachments) conds.push(db`m.has_attachments`);
  if (q.unread) conds.push(db`not l.seen`);
  if (q.flagged) conds.push(db`l.flagged`);
  if (q.after) conds.push(db`m.received_at >= ${q.after}::date`);
  if (q.before) conds.push(db`m.received_at < ${q.before}::date + 1`);
  const where = conds.reduce((a, c) => db`${a} and ${c}`);
  const cur = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await db<ThreadSummary[]>`
    select t.id, t.account_id, a.email_address as account_address, a.display_name as account_name, t.subject, t.snippet, t.participants,
           t.message_count, t.unread_count, t.flagged, t.has_attachments, t.last_message_at, t.status, t.assigned_user_id,
           u.full_name as assigned_name, (select count(*)::int from mail_links k where k.thread_id = t.id) as links
    from mail_threads t
    join mail_accounts a on a.id = t.account_id
    left join admin_users u on u.id = t.assigned_user_id
    where t.account_id = any(${ids})
      and exists (select 1 from mail_messages m join mail_locations l on l.message_id = m.id join mail_folders f on f.id = l.folder_id
                  where m.thread_id = t.id and ${where})
      ${q.box === 'assigned' ? db`and t.assigned_user_id = ${userId}` : db``}
      ${q.status ? db`and t.status = ${q.status}` : db``}
      ${cur ? db`and (coalesce(t.last_message_at, 'epoch'::timestamptz), t.id) < (${cur.t ?? new Date(0)}, ${cur.id})` : db``}
    order by coalesce(t.last_message_at, 'epoch'::timestamptz) desc, t.id desc
    limit ${q.limit + 1}`;
  const more = rows.length > q.limit;
  const threads = rows.slice(0, q.limit);
  const last = threads.at(-1);
  return { threads, next: more && last ? encodeCursor(last.lastMessageAt, last.id) : null };
}

export interface MessageView {
  id: string;
  rfcMessageId: string | null;
  fromName: string | null;
  fromAddress: string | null;
  to: { name: string; address: string }[];
  cc: { name: string; address: string }[];
  bcc: { name: string; address: string }[];
  replyTo: { name: string; address: string }[];
  subject: string;
  sentAt: Date | null;
  receivedAt: Date;
  bodyText: string;
  /** Safe HTML for a sandboxed frame; null for plain-text mail. */
  html: string | null;
  /** Remote pictures held back (or shown, when asked). */
  remoteImages: number;
  imagesShown: boolean;
  outbound: boolean;
  autoGenerated: boolean;
  /** A draft (in Drafts, or flagged \Draft): not sent. */
  draft: boolean;
  /** When this is the server copy of a draft written in the CMS: that draft, to open in the editor. */
  outboxDraftId: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  folders: { id: string; name: string; specialUse: string | null }[];
  attachments: { id: string; filename: string; contentType: string; sizeBytes: number | null; inline: boolean }[];
}

export interface ThreadView {
  id: string;
  accountId: string;
  accountAddress: string;
  accountName: string;
  subject: string;
  status: 'open' | 'pending' | 'closed';
  assignedUserId: string | null;
  assignedName: string | null;
  messages: MessageView[];
}

export async function getThread(db: Sql, accountIds: string[], threadId: string, o: { imagesFor?: string[] | 'all' } = {}): Promise<ThreadView> {
  const t = await maybeOne(db<Omit<ThreadView, 'messages'>[]>`
    select t.id, t.account_id, a.email_address as account_address, a.display_name as account_name, t.subject, t.status, t.assigned_user_id, u.full_name as assigned_name
    from mail_threads t join mail_accounts a on a.id = t.account_id left join admin_users u on u.id = t.assigned_user_id
    where t.id = ${threadId} and t.account_id = any(${accountIds})`);
  if (!t) throw notFound('Conversation');
  const rows = await db<(Omit<MessageView, 'html' | 'remoteImages' | 'imagesShown' | 'folders' | 'attachments' | 'to' | 'cc' | 'bcc' | 'replyTo' | 'seen' | 'flagged' | 'answered' | 'draft'> & {
    bodyHtml: string | null; toList: MessageView['to']; ccList: MessageView['cc']; bccList: MessageView['bcc']; replyToList: MessageView['replyTo'];
  })[]>`
    select m.id, m.rfc_message_id, m.from_name, m.from_address, m.to_list, m.cc_list, m.bcc_list, m.reply_to_list, m.subject, m.sent_at, m.received_at,
           m.body_text, m.body_html, m.outbound, m.auto_generated,
           (select o.id from mail_outbox o where o.account_id = m.account_id and o.status = 'draft' and o.draft_message_key = m.message_key limit 1) as outbox_draft_id
    from mail_messages m where m.thread_id = ${threadId} order by coalesce(m.sent_at, m.received_at), m.received_at`;
  const ids = rows.map((r) => r.id);
  const locs = ids.length
    ? await db<{ messageId: string; folderId: string; name: string; specialUse: string | null; seen: boolean; flagged: boolean; answered: boolean; draft: boolean }[]>`
        select l.message_id, f.id as folder_id, f.name, f.special_use, l.seen, l.flagged, l.answered, l.draft
        from mail_locations l join mail_folders f on f.id = l.folder_id where l.message_id = any(${ids})`
    : [];
  const atts = ids.length
    ? await db<{ id: string; messageId: string; filename: string; contentType: string; sizeBytes: number | null; inline: boolean; contentId: string | null; data: Buffer | null }[]>`
        select id, message_id, filename, content_type, size_bytes, inline, content_id, data from mail_attachments where message_id = any(${ids}) order by part`
    : [];
  const messages = rows.map((r): MessageView => {
    const mine = locs.filter((l) => l.messageId === r.id);
    const files = atts.filter((a) => a.messageId === r.id);
    const inline = new Map(files.filter((a) => a.contentId && a.data).map((a) => [a.contentId!, `data:${a.contentType};base64,${a.data!.toString('base64')}`]));
    const imagesShown = o.imagesFor === 'all' || (o.imagesFor ?? []).includes(r.id);
    const rendered = r.bodyHtml ? renderEmailHtml(r.bodyHtml, { remoteImages: imagesShown, inline }) : null;
    // A picture shown inside the message is not listed again as a file.
    const shownCids = new Set(r.bodyHtml ? [...r.bodyHtml.matchAll(/data-zm-cid="([^"]+)"/g)].map((m) => m[1]!) : []);
    return {
      id: r.id,
      rfcMessageId: r.rfcMessageId,
      fromName: r.fromName,
      fromAddress: r.fromAddress,
      to: r.toList,
      cc: r.ccList,
      bcc: r.bccList,
      replyTo: r.replyToList,
      subject: r.subject,
      sentAt: r.sentAt,
      receivedAt: r.receivedAt,
      bodyText: r.bodyText,
      html: rendered?.html ?? null,
      remoteImages: rendered?.remoteImages ?? 0,
      imagesShown,
      outbound: r.outbound,
      autoGenerated: r.autoGenerated,
      draft: mine.length > 0 && mine.every((l) => l.draft || l.specialUse === 'drafts'),
      outboxDraftId: r.outboxDraftId,
      // Sent mail is read by definition; otherwise read only when every copy is.
      seen: r.outbound || (mine.length > 0 && mine.every((l) => l.seen)),
      flagged: mine.some((l) => l.flagged),
      answered: mine.some((l) => l.answered),
      folders: mine.map((l) => ({ id: l.folderId, name: l.name, specialUse: l.specialUse })),
      attachments: files
        .filter((a) => !(a.contentId && shownCids.has(a.contentId)))
        .map((a) => ({ id: a.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, inline: a.inline })),
    };
  });
  return { ...t, messages };
}

/** The thread a message is in, if the caller may see it. */
export async function threadOfMessage(db: Sql, accountIds: string[], messageId: string): Promise<string> {
  const r = await maybeOne(db<{ threadId: string }[]>`select thread_id from mail_messages where id = ${messageId} and account_id = any(${accountIds})`);
  if (!r) throw notFound('Message');
  return r.threadId;
}

/** Messages the caller may act on, of those asked for. */
export async function visibleMessages(db: Sql, accountIds: string[], messageIds: string[]): Promise<string[]> {
  if (!messageIds.length || !accountIds.length) return [];
  return (await db<{ id: string }[]>`select id from mail_messages where id = any(${messageIds}) and account_id = any(${accountIds})`).map((r) => r.id);
}

export async function messagesOfThreads(db: Sql, accountIds: string[], threadIds: string[]): Promise<string[]> {
  if (!threadIds.length || !accountIds.length) return [];
  return (await db<{ id: string }[]>`select id from mail_messages where thread_id = any(${threadIds}) and account_id = any(${accountIds})`).map((r) => r.id);
}

export const ATTACHMENT_MAX = 30 * 1024 * 1024;

/** An attachment's bytes: stored small pictures directly, anything else read from the provider now. */
export async function readAttachment(db: Sql, keys: MailKeys, provider: MailProvider, accountIds: string[], id: string) {
  const a = await maybeOne(db<{ id: string; messageId: string; accountId: string; part: string; filename: string; contentType: string; data: Buffer | null }[]>`
    select x.id, x.message_id, m.account_id, x.part, x.filename, x.content_type, x.data
    from mail_attachments x join mail_messages m on m.id = x.message_id
    where x.id = ${id} and m.account_id = any(${accountIds})`);
  if (!a) throw notFound('Attachment');
  if (a.data) return { filename: a.filename, contentType: a.contentType, content: a.data, accountId: a.accountId };
  const loc = await maybeOne(db<{ path: string; uid: number }[]>`
    select f.path, l.uid from mail_locations l join mail_folders f on f.id = l.folder_id
    where l.message_id = ${a.messageId} order by (f.special_use = 'inbox') desc nulls last, l.created_at limit 1`);
  if (!loc) throw notFound('The message is no longer in the mailbox, so its attachment');
  const session = await provider.connect(await connectionFor(db, keys, a.accountId));
  try {
    const d = await session.download(loc.path, loc.uid, a.part, ATTACHMENT_MAX);
    if (!d) throw notFound('Attachment');
    return { filename: a.filename, contentType: a.contentType, content: d.content, accountId: a.accountId, truncated: d.truncated };
  } finally {
    await session.close();
  }
}

/** Suggestions for the To field: addresses seen in mail and enquiries on file, by prefix. */
export async function suggestContacts(db: Sql, q: string): Promise<{ name: string | null; address: string; source: 'mail' | 'customer' }[]> {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const pre = `${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const word = like(s);
  const [mail, customers] = await Promise.all([
    db<{ name: string | null; address: string }[]>`
      select name, address from mail_contacts where address like ${pre} or name ilike ${word} order by times desc, last_seen_at desc limit 8`,
    db<{ name: string | null; address: string }[]>`
      select distinct on (lower(email)) full_name as name, lower(email) as address from booking_requests
      where deleted_at is null and email like '%@%' and lower(email) not like '%.local' and (lower(email) like ${pre} or full_name ilike ${word})
      order by lower(email), updated_at desc limit 8`,
  ]);
  const out = new Map<string, { name: string | null; address: string; source: 'mail' | 'customer' }>();
  for (const c of customers) out.set(c.address, { ...c, name: c.name && !c.name.includes('@') ? c.name : null, source: 'customer' });
  for (const m of mail) if (!out.has(m.address)) out.set(m.address, { ...m, source: 'mail' });
  return [...out.values()].slice(0, 10);
}

/** The contact address in Settings, offered when a mailbox is added. */
export async function siteMailboxes(db: Sql): Promise<{ kind: string; address: string }[]> {
  try {
    const rows = await db<{ value: string | null }[]>`
      select setting_value #>> '{}' as value from website_settings where setting_key = 'contact_email' and deleted_at is null`;
    const a = rows[0]?.value?.trim().toLowerCase();
    return a && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? [{ kind: 'contact', address: a }] : [];
  } catch {
    return [];
  }
}
