import type { Sql } from './db';
import { maybeOne, one, tx } from './db';
import type { Clock } from './clock';
import { pushNewMail, type MailPushSender, type NewMail } from './push';
import { connectionFor } from './accounts';
import { runPendingActions, type ActionDeps } from './actions';
import { bodyParts, messageKey, snippetOf } from './mime';
import type { MailProvider, MailSession, RemoteFolder, RemoteMessage, SpecialUse } from './provider';
import { htmlToText, sanitizeEmailHtml } from './sanitize';
import type { MailKeys } from './secrets';

/*
 * Server-side sync of one account: the provider is the truth, this is a copy.
 *
 * Per folder (IMAP):
 *   - UIDVALIDITY changed → every UID held for the folder is void: its
 *     locations are dropped and the folder is read again. Messages survive if
 *     they are anywhere else, and come back by Message-ID, never twice.
 *   - New mail: UIDs above last_uid, oldest first, a batch at a time, last_uid
 *     saved after each batch so an interrupted pass resumes where it stopped.
 *   - Older mail in the sync window (backfill): newest first, a batch per
 *     pass, down to the window's first day.
 *   - Expunges: UIDs we hold that the server no longer has are dropped.
 *   - Flags: with CONDSTORE only what changed since the last mod-sequence,
 *     otherwise all flags of the UIDs we hold. A local change not yet written
 *     back (pending_until) is left alone until its action has run.
 *
 * Dedup: a message is one row per account, keyed by its Message-ID; each
 * (folder, UID) it occupies is a location. Re-running a pass, or seeing the
 * same message in two folders, adds no row.
 *
 * Phone notifications: only mail that is new to an inbox already read once
 * (never a first read, backfill or a UIDVALIDITY reset, so connecting a
 * mailbox does not push its history), not sent by the mailbox itself, not
 * automatic and not read elsewhere already. See mail/push.ts.
 *
 * Threading uses Message-ID, In-Reply-To and References only — never the
 * subject. A message joins the thread of any message it refers to, refers to
 * it, or shares a reference with; threads that turn out to be one are merged.
 */

export const NEW_BATCH = 40;
export const PER_FOLDER_PASS = 400;
const TEXT_MAX = 1_500_000;
const INLINE_MAX = 400_000;
const INLINE_PER_MESSAGE = 12;

/** Folders read on every pass, in this order; everything else after. Virtual folders (Gmail's All Mail) are skipped. */
const ORDER: (SpecialUse | null)[] = ['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash'];
const SKIP: SpecialUse[] = ['all', 'flagged'];

export interface SyncDeps {
  db: Sql;
  provider: MailProvider;
  keys: MailKeys;
  clock: Clock;
  log?: { warn(obj: object, msg: string): void };
  /** Builds the bytes of an outbox row for the Sent and Drafts copies (mail/outbox.ts). */
  rawFor?: ActionDeps['rawFor'];
  /** Sends the phone app's "new email" notifications (mail/push.ts); none when left out. */
  push?: MailPushSender | null;
}

export interface SyncReport {
  folders: number;
  added: number;
  linked: number;
  removed: number;
  flagChanges: number;
  /** More is waiting (new mail over the batch limit, or backfill not done). */
  more: boolean;
}

interface FolderRow {
  id: string;
  path: string;
  specialUse: SpecialUse | null;
  uidValidity: number | null;
  highestModseq: string | null;
  lastUid: number;
  backfillUid: number | null;
  backfillDone: boolean;
}

interface AccountRow {
  id: string;
  emailAddress: string;
  syncSince: string | null;
}

const FLAG = { seen: '\\Seen', flagged: '\\Flagged', answered: '\\Answered', draft: '\\Draft', deleted: '\\Deleted' } as const;
const flagState = (flags: string[]) => {
  const f = new Set(flags.map((x) => x.toLowerCase()));
  return {
    seen: f.has('\\seen'),
    flagged: f.has('\\flagged'),
    answered: f.has('\\answered'),
    draft: f.has('\\draft'),
    deleted: f.has('\\deleted'),
  };
};
export { FLAG };

/** Folders from the server into mail_folders; ones gone from the server are marked removed. */
export async function upsertFolders(db: Sql, accountId: string, remote: RemoteFolder[]): Promise<FolderRow[]> {
  for (const f of remote) {
    await db`
      insert into mail_folders (account_id, path, name, delimiter, special_use, selectable, subscribed)
      values (${accountId}, ${f.path}, ${f.name}, ${f.delimiter}, ${f.specialUse}, ${f.selectable ?? true}, ${f.subscribed ?? true})
      on conflict (account_id, path) do update set name = excluded.name, delimiter = excluded.delimiter,
        special_use = excluded.special_use, selectable = excluded.selectable, subscribed = excluded.subscribed, removed_at = null`;
  }
  const paths = remote.map((f) => f.path);
  await db`update mail_folders set removed_at = coalesce(removed_at, now()) where account_id = ${accountId} and not (path = any(${paths}))`;
  // A folder gone from the server takes its locations with it; the messages stay if they are elsewhere.
  await db`delete from mail_folders where account_id = ${accountId} and removed_at is not null`;
  const rows = await db<FolderRow[]>`
    select id, path, special_use, uid_validity, highest_modseq, last_uid, backfill_uid, backfill_done
    from mail_folders where account_id = ${accountId} and selectable and removed_at is null`;
  const rank = (s: SpecialUse | null) => (ORDER.includes(s) ? ORDER.indexOf(s) : ORDER.length);
  return rows.filter((r) => !r.specialUse || !SKIP.includes(r.specialUse)).sort((a, b) => rank(a.specialUse) - rank(b.specialUse) || a.path.localeCompare(b.path));
}

/** One full pass over an account. The caller holds the account's lease. */
export async function syncAccount(deps: SyncDeps, accountId: string): Promise<SyncReport> {
  const { db } = deps;
  const account = await one(db<AccountRow[]>`select id, email_address, sync_since::text as sync_since from mail_accounts where id = ${accountId}`);
  const conn = await connectionFor(db, deps.keys, accountId);
  const session = await deps.provider.connect(conn);
  const report: SyncReport = { folders: 0, added: 0, linked: 0, removed: 0, flagChanges: 0, more: false };
  try {
    await runPendingActions({ db, keys: deps.keys, provider: deps.provider, clock: deps.clock, log: deps.log, rawFor: deps.rawFor }, session, accountId);
    const folders = await upsertFolders(db, accountId, await session.listFolders());
    // Signed in and the folders read: an earlier error no longer describes this mailbox, so it
    // goes now rather than when this pass ends (a first pass of a 90-day window takes a while).
    await db`update mail_accounts set status = 'connected', last_error = null, last_error_at = null where id = ${accountId} and status = 'error'`;
    for (const f of folders) {
      const r = await syncFolder(deps, session, account, f);
      // The inbox is read first, so its notifications go out before the other folders are read.
      if (r.fresh.length) await pushNewMail(db, deps.push, account, r.fresh, deps.log ?? { warn: () => {} });
      report.folders++;
      report.added += r.added;
      report.linked += r.linked;
      report.removed += r.removed;
      report.flagChanges += r.flagChanges;
      report.more ||= r.more;
    }
    report.removed += await removeOrphans(db, accountId);
    await db`update mail_accounts set capabilities = ${session.capabilities} where id = ${accountId}`;
  } finally {
    await session.close();
  }
  return report;
}

export async function syncFolder(deps: SyncDeps, session: MailSession, account: AccountRow, folder: FolderRow) {
  const { db } = deps;
  const out = { added: 0, linked: 0, removed: 0, flagChanges: 0, more: false, fresh: [] as NewMail[] };
  const state = await session.openFolder(folder.path);
  let f = folder;

  if (f.uidValidity !== null && f.uidValidity !== state.uidValidity) {
    const gone = await db`delete from mail_locations where folder_id = ${f.id}`;
    out.removed += gone.count;
    await db`update mail_folders set uid_validity = null, highest_modseq = null, last_uid = 0, backfill_uid = null, backfill_done = false where id = ${f.id}`;
    f = { ...f, uidValidity: null, highestModseq: null, lastUid: 0, backfillUid: null, backfillDone: false };
  }

  const since = account.syncSince ? new Date(`${account.syncSince}T00:00:00Z`) : undefined;
  // Sent and Drafts are kept whole inside the window too; Junk and Trash only for the window as well.
  if (f.uidValidity === null) {
    // First read of this folder: the newest mail in the window now, the rest by backfill.
    const uids = await session.searchUids(f.path, since ? { since } : {});
    const newest = uids.slice(-PER_FOLDER_PASS);
    const r = await ingestUids(deps, session, account, f, newest);
    out.added += r.added;
    out.linked += r.linked;
    const top = Math.max(state.uidNext - 1, uids.at(-1) ?? 0, 0);
    const floor = newest[0] ?? null;
    const done = uids.length <= newest.length;
    await db`update mail_folders set uid_validity = ${state.uidValidity}, uid_next = ${state.uidNext}, highest_modseq = ${state.highestModseq},
                                     last_uid = ${top}, backfill_uid = ${floor}, backfill_done = ${done} where id = ${f.id}`;
    out.more ||= !done;
  } else {
    // New mail since the last pass, oldest first, in batches.
    if (state.uidNext - 1 > f.lastUid) {
      const fresh = (await session.searchUids(f.path, { uids: `${f.lastUid + 1}:*` })).filter((u) => u > f.lastUid);
      const take = fresh.slice(0, PER_FOLDER_PASS);
      // New arrivals in the inbox, for the phones: only this branch, never a first read or backfill.
      const notify = f.specialUse === 'inbox' ? out.fresh : undefined;
      for (let i = 0; i < take.length; i += NEW_BATCH) {
        const batch = take.slice(i, i + NEW_BATCH);
        const r = await ingestUids(deps, session, account, f, batch, notify);
        out.added += r.added;
        out.linked += r.linked;
        await db`update mail_folders set last_uid = greatest(last_uid, ${batch.at(-1)!}) where id = ${f.id}`;
      }
      if (fresh.length > take.length) out.more = true;
      else await db`update mail_folders set last_uid = greatest(last_uid, ${state.uidNext - 1}) where id = ${f.id}`;
    }
    // Older mail inside the window, newest first.
    if (!f.backfillDone && f.backfillUid && f.backfillUid > 1) {
      const older = await session.searchUids(f.path, { uids: `1:${f.backfillUid - 1}`, ...(since ? { since } : {}) });
      const take = older.slice(-PER_FOLDER_PASS);
      const r = await ingestUids(deps, session, account, f, take);
      out.added += r.added;
      out.linked += r.linked;
      const done = older.length <= take.length;
      await db`update mail_folders set backfill_uid = ${take[0] ?? f.backfillUid}, backfill_done = ${done} where id = ${f.id}`;
      out.more ||= !done;
    } else if (!f.backfillDone) {
      await db`update mail_folders set backfill_done = true where id = ${f.id}`;
    }
    const flags = await reconcile(db, session, f, state.highestModseq);
    out.removed += flags.removed;
    out.flagChanges += flags.changed;
    await db`update mail_folders set uid_next = ${state.uidNext}, highest_modseq = ${state.highestModseq} where id = ${f.id}`;
  }

  await db`
    update mail_folders set last_synced_at = now(),
      total = (select count(*)::int from mail_locations where folder_id = ${f.id}),
      unread = (select count(*)::int from mail_locations where folder_id = ${f.id} and not seen and not deleted)
    where id = ${f.id}`;
  return out;
}

/** Drops locations the server no longer has and reads flags back. */
async function reconcile(db: Sql, session: MailSession, f: FolderRow, highestModseq: string | null): Promise<{ removed: number; changed: number }> {
  const held = (await db<{ uid: number }[]>`select uid from mail_locations where folder_id = ${f.id} order by uid`).map((r) => r.uid);
  if (!held.length) return { removed: 0, changed: 0 };
  const range = `${held[0]}:${held.at(-1)}`;
  const onServer = new Set(await session.searchUids(f.path, { uids: range }));
  const gone = held.filter((u) => !onServer.has(u));
  let removed = 0;
  const touched = new Set<string>();
  if (gone.length) {
    const rows = await db<{ messageId: string }[]>`delete from mail_locations where folder_id = ${f.id} and uid = any(${gone}) returning message_id`;
    removed = rows.length;
    for (const r of rows) touched.add(r.messageId);
  }
  // Nothing changed since the last pass (CONDSTORE): no need to read flags.
  if (highestModseq && f.highestModseq && highestModseq === f.highestModseq) {
    await refreshMessagesThreads(db, [...touched]);
    return { removed, changed: 0 };
  }
  const changedSince = highestModseq && f.highestModseq ? f.highestModseq : null;
  const remote = await session.fetchFlags(f.path, range, changedSince);
  let changed = 0;
  for (const r of remote) {
    if (!onServer.has(r.uid)) continue;
    const s = flagState(r.flags);
    const rows = await db<{ messageId: string }[]>`
      update mail_locations set seen = ${s.seen}, flagged = ${s.flagged}, answered = ${s.answered}, draft = ${s.draft}, deleted = ${s.deleted}, modseq = ${r.modseq}
      where folder_id = ${f.id} and uid = ${r.uid} and (pending_until is null or pending_until < now())
        and (seen, flagged, answered, draft, deleted) is distinct from (${s.seen}, ${s.flagged}, ${s.answered}, ${s.draft}, ${s.deleted})
      returning message_id`;
    changed += rows.length;
    for (const x of rows) touched.add(x.messageId);
  }
  await refreshMessagesThreads(db, [...touched]);
  return { removed, changed };
}

/** Reads these UIDs of a folder and stores them; a message already held only gains a location. */
export async function ingestUids(
  deps: SyncDeps,
  session: MailSession,
  account: AccountRow,
  f: FolderRow,
  uids: number[],
  /** Collects messages stored for the first time that a person should hear about. */
  notify?: NewMail[],
): Promise<{ added: number; linked: number }> {
  let added = 0;
  let linked = 0;
  for (let i = 0; i < uids.length; i += NEW_BATCH) {
    const msgs = await session.fetchMessages(f.path, uids.slice(i, i + NEW_BATCH));
    for (const m of msgs) {
      const r = await ingestMessage(deps, session, account, f, m, notify);
      if (r === 'added') added++;
      else if (r === 'linked') linked++;
    }
  }
  return { added, linked };
}

type IngestResult = 'added' | 'linked' | 'unchanged';

export async function ingestMessage(
  deps: SyncDeps,
  session: MailSession,
  account: AccountRow,
  f: FolderRow,
  m: RemoteMessage,
  notify?: NewMail[],
): Promise<IngestResult> {
  const { db } = deps;
  const { key, synthetic } = messageKey(m);
  const flags = flagState(m.flags);
  const existing = await maybeOne(db<{ id: string; threadId: string }[]>`select id, thread_id from mail_messages where account_id = ${account.id} and message_key = ${key}`);
  if (existing) {
    const r = await db`
      insert into mail_locations (message_id, folder_id, uid, seen, flagged, answered, draft, deleted, modseq)
      values (${existing.id}, ${f.id}, ${m.uid}, ${flags.seen}, ${flags.flagged}, ${flags.answered}, ${flags.draft}, ${flags.deleted}, ${m.modseq})
      on conflict (folder_id, uid) do nothing`;
    await refreshThreads(db, [existing.threadId]);
    return r.count ? 'linked' : 'unchanged';
  }

  // Bodies: the text and HTML parts only; attachments stay on the server until opened.
  const { text: textPart, html: htmlPart, attachments } = bodyParts(m.parts);
  const read = async (part: string, max: number) => {
    try {
      return await session.download(f.path, m.uid, part, max);
    } catch (e) {
      deps.log?.warn({ folder: f.id, uid: m.uid, part, err: e instanceof Error ? e.message : String(e) }, 'mail part not read');
      return null;
    }
  };
  const textRaw = textPart ? await read(textPart.part, TEXT_MAX) : null;
  const htmlRaw = htmlPart ? await read(htmlPart.part, TEXT_MAX) : null;
  const bodyHtml = htmlRaw ? sanitizeEmailHtml(htmlRaw.content.toString('utf8')) : null;
  const bodyText = (textRaw ? textRaw.content.toString('utf8') : bodyHtml ? htmlToText(bodyHtml) : '').replace(/\r\n/g, '\n').replace(/\u0000/g, '');
  const inline: { part: string; data: Buffer }[] = [];
  for (const a of attachments) {
    if (inline.length >= INLINE_PER_MESSAGE) break;
    if (a.contentId && a.contentType.startsWith('image/') && (a.size ?? 0) <= INLINE_MAX * 1.4) {
      const d = await read(a.part, INLINE_MAX);
      if (d && !d.truncated) inline.push({ part: a.part, data: d.content });
    }
  }

  const ownAddress = account.emailAddress.toLowerCase();
  const fromAddr = m.from[0]?.address ?? null;
  const outbound = fromAddr === ownAddress;
  const received = m.internalDate ?? m.date ?? deps.clock.now();
  const names = attachments.filter((a) => a.filename && !(a.contentId && a.disposition !== 'attachment' && a.contentType.startsWith('image/'))).map((a) => a.filename!);

  const result = await tx(db, async (t) => {
    const threadId = await resolveThread(t, account.id, m.messageId, m.inReplyTo, m.references);
    const row = await maybeOne(t<{ id: string }[]>`
      insert into mail_messages (account_id, thread_id, message_key, synthetic_key, rfc_message_id, in_reply_to, references_ids,
                                 from_name, from_address, to_list, cc_list, bcc_list, reply_to_list, subject, snippet, body_text, body_html,
                                 sent_at, received_at, size_bytes, has_attachments, attachment_names, outbound, auto_generated)
      values (${account.id}, ${threadId}, ${key}, ${synthetic}, ${m.messageId}, ${m.inReplyTo}, ${m.references},
              ${m.from[0]?.name || null}, ${fromAddr}, ${t.json(m.to as never)}, ${t.json(m.cc as never)}, ${t.json(m.bcc as never)},
              ${t.json(m.replyTo as never)}, ${m.subject.slice(0, 998)}, ${snippetOf(bodyText)}, ${bodyText}, ${bodyHtml},
              ${m.date}, ${received}, ${m.size}, ${names.length > 0}, ${names}, ${outbound}, ${m.autoGenerated})
      on conflict (account_id, message_key) do nothing
      returning id`);
    const messageId = row?.id ?? (await one(t<{ id: string }[]>`select id from mail_messages where account_id = ${account.id} and message_key = ${key}`)).id;
    if (row) {
      for (const a of attachments) {
        const data = inline.find((x) => x.part === a.part)?.data ?? null;
        await t`
          insert into mail_attachments (message_id, part, filename, content_type, size_bytes, content_id, inline, data)
          values (${messageId}, ${a.part}, ${(a.filename ?? `part-${a.part}`).slice(0, 255)}, ${a.contentType.slice(0, 120)}, ${a.size},
                  ${a.contentId}, ${!!a.contentId && a.disposition !== 'attachment'}, ${data})
          on conflict (message_id, part) do nothing`;
      }
      await rememberContacts(t, [...m.from, ...m.to, ...m.cc], ownAddress);
    }
    await t`
      insert into mail_locations (message_id, folder_id, uid, seen, flagged, answered, draft, deleted, modseq)
      values (${messageId}, ${f.id}, ${m.uid}, ${flags.seen}, ${flags.flagged}, ${flags.answered}, ${flags.draft}, ${flags.deleted}, ${m.modseq})
      on conflict (folder_id, uid) do nothing`;
    const tid = row ? threadId : (await one(t<{ threadId: string }[]>`select thread_id from mail_messages where id = ${messageId}`)).threadId;
    await refreshThreads(t, [tid]);
    return { kind: row ? ('added' as const) : ('linked' as const), messageId, threadId: tid };
  });
  // Someone should hear about it: stored now for the first time, from someone else, not automatic, not read elsewhere.
  if (notify && result.kind === 'added' && !outbound && !m.autoGenerated && !flags.seen && !flags.deleted) {
    notify.push({ messageId: result.messageId, threadId: result.threadId, fromName: m.from[0]?.name || null, fromAddress: fromAddr, subject: m.subject });
  }
  return result.kind;
}

/**
 * The thread a message belongs to, by its headers alone: a message it refers
 * to, one that refers to it, or one sharing a reference. When those sit in
 * different threads (a reply arrived before its parent), the threads merge.
 */
export async function resolveThread(t: Sql, accountId: string, messageId: string | null, inReplyTo: string | null, references: string[]): Promise<string> {
  const refs = [...new Set([...references, ...(inReplyTo ? [inReplyTo] : [])])].filter(Boolean);
  const candidates = await t<{ threadId: string; direct: boolean; receivedAt: Date }[]>`
    select thread_id, (rfc_message_id = any(${refs})) as direct, received_at from mail_messages
    where account_id = ${accountId} and (
      rfc_message_id = any(${refs})
      ${refs.length ? t`or references_ids && ${refs}::text[] or in_reply_to = any(${refs})` : t``}
      ${messageId ? t`or in_reply_to = ${messageId} or references_ids @> array[${messageId}]::text[]` : t``}
    )
    order by (rfc_message_id = any(${refs})) desc, received_at desc`;
  const threads = [...new Set(candidates.map((c) => c.threadId))];
  if (!threads.length) {
    return (await one(t<{ id: string }[]>`insert into mail_threads (account_id) values (${accountId}) returning id`)).id;
  }
  const keep = threads[0]!;
  const others = threads.slice(1);
  if (others.length) await mergeThreads(t, keep, others);
  return keep;
}

export async function mergeThreads(t: Sql, keep: string, others: string[]): Promise<void> {
  await t`update mail_messages set thread_id = ${keep} where thread_id = any(${others})`;
  await t`update mail_outbox set thread_id = ${keep} where thread_id = any(${others})`;
  await t`insert into mail_links (thread_id, entity_type, entity_id, created_by, created_at)
          select ${keep}, entity_type, entity_id, created_by, created_at from mail_links where thread_id = any(${others})
          on conflict (thread_id, entity_type, entity_id) do nothing`;
  await t`update mail_notes set thread_id = ${keep} where thread_id = any(${others})`;
  // The kept thread inherits an assignment and the most urgent status.
  await t`update mail_threads k set
            assigned_user_id = coalesce(k.assigned_user_id, (select o.assigned_user_id from mail_threads o where o.id = any(${others}) and o.assigned_user_id is not null limit 1)),
            status = case when k.status = 'open' or exists (select 1 from mail_threads o where o.id = any(${others}) and o.status = 'open') then 'open' else k.status end
          where k.id = ${keep}`;
  await t`delete from mail_threads where id = any(${others})`;
}

/** Recomputes the summary columns of these threads from their messages and locations. */
export async function refreshThreads(db: Sql, threadIds: string[]): Promise<void> {
  const ids = [...new Set(threadIds)].filter(Boolean);
  if (!ids.length) return;
  await db`
    update mail_threads t set
      message_count = s.n,
      unread_count = s.unread,
      flagged = s.flagged,
      has_attachments = s.att,
      last_message_at = s.last,
      subject = coalesce(s.subject, t.subject),
      snippet = coalesce(s.snippet, ''),
      participants = coalesce(s.parts, '{}')
    from (
      select x.id,
        count(m.id)::int as n,
        count(m.id) filter (where exists (
          select 1 from mail_locations l join mail_folders f on f.id = l.folder_id
          where l.message_id = m.id and not l.seen and not l.deleted and coalesce(f.special_use, '') not in ('sent', 'drafts', 'trash', 'junk')))::int as unread,
        coalesce(bool_or(exists (select 1 from mail_locations l where l.message_id = m.id and l.flagged)), false) as flagged,
        coalesce(bool_or(m.has_attachments), false) as att,
        max(m.received_at) as last,
        (array_agg(m.subject order by m.received_at asc) filter (where m.subject <> ''))[1] as subject,
        (array_agg(m.snippet order by m.received_at desc))[1] as snippet,
        (select array_agg(distinct p) from (
           select coalesce(nullif(m2.from_name, ''), m2.from_address) as p from mail_messages m2
           where m2.thread_id = x.id and m2.from_address is not null order by 1 limit 8) q) as parts
      from mail_threads x left join mail_messages m on m.thread_id = x.id
      where x.id = any(${ids})
      group by x.id
    ) s
    where t.id = s.id`;
}

export async function refreshMessagesThreads(db: Sql, messageIds: string[]): Promise<void> {
  if (!messageIds.length) return;
  const rows = await db<{ threadId: string }[]>`select distinct thread_id from mail_messages where id = any(${messageIds})`;
  await refreshThreads(db, rows.map((r) => r.threadId));
}

/**
 * Messages no longer in any folder (deleted on the server, or moved somewhere
 * not read) are removed from the copy. Kept: a message a queued action still
 * refers to, and a sent message whose copy did not reach a Sent folder.
 * A thread left empty goes too, unless it carries links or notes.
 */
export async function removeOrphans(db: Sql, accountId: string): Promise<number> {
  const gone = await db<{ threadId: string }[]>`
    delete from mail_messages m
    where m.account_id = ${accountId}
      and not exists (select 1 from mail_locations l where l.message_id = m.id)
      and not exists (select 1 from mail_actions a where a.account_id = m.account_id and a.status = 'pending' and a.payload->'messageIds' ? m.id::text)
      and not exists (select 1 from mail_outbox o where o.message_id = m.id and not o.saved_to_sent)
    returning thread_id`;
  const threads = [...new Set(gone.map((g) => g.threadId))];
  if (threads.length) {
    await refreshThreads(db, threads);
    await db`delete from mail_threads t where t.id = any(${threads}) and t.message_count = 0
             and not exists (select 1 from mail_links k where k.thread_id = t.id)
             and not exists (select 1 from mail_notes n where n.thread_id = t.id)`;
  }
  return gone.length;
}

async function rememberContacts(t: Sql, list: { name: string; address: string }[], own: string): Promise<void> {
  const seen = new Map<string, string | null>();
  for (const a of list) {
    const addr = a.address.toLowerCase();
    if (!addr || addr === own || addr.length > 320 || seen.has(addr)) continue;
    seen.set(addr, a.name || null);
  }
  for (const [address, name] of seen) {
    await t`insert into mail_contacts (address, name) values (${address}, ${name})
            on conflict (address) do update set times = mail_contacts.times + 1, last_seen_at = now(), name = coalesce(excluded.name, mail_contacts.name)`;
  }
}
