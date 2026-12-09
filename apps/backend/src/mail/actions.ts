import type { Sql } from './db';
import { maybeOne, tx } from './db';
import type { Clock } from './clock';
import { badRequest, notFound, unprocessable } from './errors';
import type { MailProvider, MailSession, SpecialUse } from './provider';
import type { MailKeys } from './secrets';

/*
 * What staff do to mail in the CMS, written back to the provider.
 *
 * Each change is made to the local copy at once (so the screen answers
 * immediately) and queued in mail_actions; the sync worker runs the queue
 * first thing in each pass, in order, so reading a message here shows it as
 * read in webmail within seconds. Locations being changed carry
 * pending_until, which stops the next flag read from undoing the change
 * before it has reached the server. A failed write is retried with growing
 * gaps; after the last try it is marked failed and the server's state wins
 * again at the next read.
 */

export const ACTION_RETRY_MINUTES = [0.25, 1, 5, 15, 60, 180] as const;
const PENDING = '15 minutes';

export type MessageAction = 'read' | 'unread' | 'flag' | 'unflag' | 'archive' | 'trash' | 'delete' | 'move' | 'not_spam' | 'spam';

interface Loc {
  id: string;
  messageId: string;
  threadId: string;
  folderId: string;
  uid: number;
  accountId: string;
  specialUse: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
}

export interface ActionInput {
  action: MessageAction;
  messageIds: string[];
  /** For move: where to. */
  targetFolderId?: string;
  /** The folder being looked at; archive and move take the copies there (default: the inbox). */
  fromFolderId?: string;
}

/** Applies an action to messages the caller may already read (checked by the route). */
export async function applyAction(db: Sql, input: ActionInput, userId: string): Promise<{ changed: number; threadIds: string[] }> {
  if (!input.messageIds.length) return { changed: 0, threadIds: [] };
  return tx(db, async (t) => {
    const locs = await t<Loc[]>`
      select l.id, l.message_id, m.thread_id, l.folder_id, l.uid, m.account_id, f.special_use, l.seen, l.flagged, l.answered
      from mail_locations l join mail_messages m on m.id = l.message_id join mail_folders f on f.id = l.folder_id
      where l.message_id = any(${input.messageIds})
      order by l.uid
      for update of l`;
    const threads = [...new Set(locs.map((l) => l.threadId))];
    let changed = 0;
    const byAccount = groupBy(locs, (l) => l.accountId);
    for (const [accountId, list] of byAccount) {
      switch (input.action) {
        case 'read':
        case 'unread':
        case 'flag':
        case 'unflag': {
          const col = input.action === 'read' || input.action === 'unread' ? 'seen' : 'flagged';
          const value = input.action === 'read' || input.action === 'flag';
          const target = list.filter((l) => l[col] !== value);
          if (!target.length) break;
          await t`update mail_locations set ${t(col)} = ${value}, pending_until = now() + ${PENDING}::interval where id = any(${target.map((l) => l.id)})`;
          await queue(t, accountId, 'flags', {
            locations: target.map((l) => ({ folderId: l.folderId, uid: l.uid })),
            [value ? 'add' : 'remove']: [col === 'seen' ? '\\Seen' : '\\Flagged'],
            messageIds: [...new Set(target.map((l) => l.messageId))],
          }, userId);
          changed += target.length;
          break;
        }
        case 'archive':
        case 'trash':
        case 'spam':
        case 'not_spam':
        case 'move': {
          const dest = await destination(t, accountId, input);
          let from: Loc[];
          if (input.action === 'trash') from = list.filter((l) => l.folderId !== dest);
          else if (input.fromFolderId) from = list.filter((l) => l.folderId === input.fromFolderId);
          else if (input.action === 'not_spam') from = list.filter((l) => l.specialUse === 'junk');
          else from = list.filter((l) => l.specialUse === 'inbox');
          from = from.filter((l) => l.folderId !== dest);
          if (!from.length) break;
          await t`delete from mail_locations where id = any(${from.map((l) => l.id)})`;
          for (const [folderId, group] of groupBy(from, (l) => l.folderId)) {
            await queue(t, accountId, 'move', {
              from: folderId,
              to: dest,
              items: group.map((l) => ({ uid: l.uid, messageId: l.messageId, seen: l.seen, flagged: l.flagged, answered: l.answered })),
              messageIds: [...new Set(group.map((l) => l.messageId))],
            }, userId);
          }
          changed += from.length;
          break;
        }
        case 'delete': {
          // Permanent: only for copies already in Trash or Junk; elsewhere it means "move to Trash".
          const from = list.filter((l) => l.specialUse === 'trash' || l.specialUse === 'junk' || (input.fromFolderId && l.folderId === input.fromFolderId && (l.specialUse === 'trash' || l.specialUse === 'junk')));
          if (!from.length) throw unprocessable('not_in_trash', 'Only mail in Trash or Spam can be deleted for good. Move it to Trash first.');
          await t`delete from mail_locations where id = any(${from.map((l) => l.id)})`;
          for (const [folderId, group] of groupBy(from, (l) => l.folderId)) {
            await queue(t, accountId, 'expunge', { folderId, uids: group.map((l) => l.uid), messageIds: [...new Set(group.map((l) => l.messageId))] }, userId);
          }
          changed += from.length;
          break;
        }
      }
    }
    const { refreshThreads } = await import('./sync');
    await refreshThreads(t, threads);
    for (const accountId of byAccount.keys()) await refreshFolderCounts(t, accountId);
    return { changed, threadIds: threads };
  });
}

async function destination(t: Sql, accountId: string, input: ActionInput): Promise<string> {
  if (input.action === 'move') {
    if (!input.targetFolderId) throw badRequest('target_required', 'Choose a folder to move to');
    const f = await maybeOne(t<{ id: string }[]>`select id from mail_folders where id = ${input.targetFolderId} and account_id = ${accountId} and selectable`);
    if (!f) throw notFound('Folder');
    return f.id;
  }
  const use = ({ archive: 'archive', trash: 'trash', spam: 'junk', not_spam: 'inbox' } as const)[input.action as 'archive' | 'trash' | 'spam' | 'not_spam'];
  const f = await maybeOne(t<{ id: string }[]>`select id from mail_folders where account_id = ${accountId} and special_use = ${use} and removed_at is null limit 1`);
  if (!f) throw unprocessable('folder_missing', missingFolderMessage(use));
  return f.id;
}

/** What webmail calls each special folder. */
const FOLDER_NAMES: Record<SpecialUse, string> = {
  inbox: 'Inbox',
  sent: 'Sent',
  drafts: 'Drafts',
  archive: 'Archive',
  junk: 'Spam (Junk)',
  trash: 'Trash',
  all: 'All Mail',
  flagged: 'Flagged',
};

/** The name with no article: "has no an Archive folder" read wrongly. */
export const missingFolderMessage = (use: SpecialUse): string =>
  `This mailbox has no ${FOLDER_NAMES[use]} folder. Create one in webmail, then try again.`;

export async function refreshFolderCounts(db: Sql, accountId: string): Promise<void> {
  await db`
    update mail_folders f set
      total = (select count(*)::int from mail_locations l where l.folder_id = f.id),
      unread = (select count(*)::int from mail_locations l where l.folder_id = f.id and not l.seen and not l.deleted)
    where f.account_id = ${accountId}`;
}

export async function queue(t: Sql, accountId: string, kind: 'flags' | 'move' | 'expunge' | 'append' | 'remove_draft', payload: Record<string, unknown>, userId: string | null): Promise<void> {
  await t`insert into mail_actions (account_id, kind, payload, created_by) values (${accountId}, ${kind}, ${t.json(payload as never)}, ${userId})`;
}

function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    m.set(k, [...(m.get(k) ?? []), x]);
  }
  return m;
}

// ---------------------------------------------------------------- the queue, run by the worker

export interface ActionDeps {
  db: Sql;
  keys: MailKeys;
  provider: MailProvider;
  clock: Clock;
  log?: { warn(obj: object, msg: string): void };
  /** Builds the raw message of an outbox row for APPEND (mail/outbox.ts). */
  rawFor?: (outboxId: string, session: MailSession, o: { draftMessageId?: string }) => Promise<Buffer | null>;
}

interface ActionRow {
  id: string;
  kind: 'flags' | 'move' | 'expunge' | 'append' | 'remove_draft';
  payload: Record<string, unknown>;
  attempts: number;
}

/** Runs the account's due actions in order. Stops at the first connection-level failure (tried again next pass). */
export async function runPendingActions(deps: ActionDeps, session: MailSession, accountId: string): Promise<{ done: number; failed: number }> {
  const { db } = deps;
  const rows = await db<ActionRow[]>`
    select id, kind, payload, attempts from mail_actions
    where account_id = ${accountId} and status = 'pending' and next_attempt_at <= now()
    order by created_at limit 200`;
  const folders = new Map((await db<{ id: string; path: string }[]>`select id, path from mail_folders where account_id = ${accountId}`).map((f) => [f.id, f.path]));
  let done = 0;
  let failed = 0;
  for (const a of rows) {
    try {
      await runOne(deps, session, accountId, a, folders);
      await db`update mail_actions set status = 'done', done_at = now(), attempts = attempts + 1, error = null where id = ${a.id}`;
      done++;
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 400);
      const gap = ACTION_RETRY_MINUTES[a.attempts];
      if (gap === undefined) {
        await db`update mail_actions set status = 'failed', attempts = attempts + 1, error = ${reason} where id = ${a.id}`;
        await releasePending(db, a);
        failed++;
      } else {
        await db`update mail_actions set attempts = attempts + 1, error = ${reason}, next_attempt_at = now() + ${`${gap * 60} seconds`}::interval where id = ${a.id}`;
      }
      deps.log?.warn({ action: a.id, kind: a.kind, err: reason }, 'mail action not applied');
      // Later actions may depend on this one (move then flag): keep the order.
      break;
    }
  }
  return { done, failed };
}

async function releasePending(db: Sql, a: ActionRow) {
  if (a.kind !== 'flags') return;
  const locs = (a.payload.locations as { folderId: string; uid: number }[]) ?? [];
  for (const l of locs) await db`update mail_locations set pending_until = null where folder_id = ${l.folderId} and uid = ${l.uid}`;
}

async function runOne(deps: ActionDeps, session: MailSession, accountId: string, a: ActionRow, folders: Map<string, string>) {
  const { db } = deps;
  const p = a.payload;
  switch (a.kind) {
    case 'flags': {
      const locs = p.locations as { folderId: string; uid: number }[];
      for (const [folderId, group] of groupBy(locs, (l) => l.folderId)) {
        const path = folders.get(folderId);
        if (!path) continue; // the folder is gone: nothing left to change
        const uids = group.map((l) => l.uid);
        if (Array.isArray(p.add) && p.add.length) await session.addFlags(path, uids, p.add as string[]);
        if (Array.isArray(p.remove) && p.remove.length) await session.removeFlags(path, uids, p.remove as string[]);
        await db`update mail_locations set pending_until = null where folder_id = ${folderId} and uid = any(${uids})`;
      }
      return;
    }
    case 'move': {
      const from = folders.get(p.from as string);
      const to = folders.get(p.to as string);
      if (!from || !to) return;
      const items = p.items as { uid: number; messageId: string; seen: boolean; flagged: boolean; answered: boolean }[];
      const map = await session.move(from, items.map((i) => i.uid), to);
      if (map) {
        for (const i of items) {
          const uid = map.get(i.uid);
          if (!uid) continue;
          await db`insert into mail_locations (message_id, folder_id, uid, seen, flagged, answered)
                   select ${i.messageId}, ${p.to as string}, ${uid}, ${i.seen}, ${i.flagged}, ${i.answered}
                   where exists (select 1 from mail_messages where id = ${i.messageId})
                   on conflict (folder_id, uid) do nothing`;
        }
        // The destination's last_uid stays where it is: the next pass sees these UIDs as known and only links them.
        const { refreshMessagesThreads } = await import('./sync');
        await refreshMessagesThreads(db, items.map((i) => i.messageId));
        await refreshFolderCounts(db, accountId);
      }
      return;
    }
    case 'expunge': {
      const path = folders.get(p.folderId as string);
      if (!path) return;
      await session.expunge(path, p.uids as number[]);
      return;
    }
    case 'append': {
      const path = folders.get(p.folderId as string);
      if (!path || !deps.rawFor) return;
      const outboxId = p.outboxId as string;
      // A draft sent or thrown away since it was saved gets no server copy.
      const before = p.as === 'draft'
        ? await maybeOne(db<{ status: string; draftFolderId: string | null; draftUid: number | null }[]>`select status, draft_folder_id, draft_uid from mail_outbox where id = ${outboxId}`)
        : null;
      if (p.as === 'draft' && before?.status !== 'draft') return;
      const raw = await deps.rawFor(outboxId, session, { draftMessageId: p.draftMessageId as string | undefined });
      if (!raw) return;
      const r = await session.append(path, raw, (p.flags as string[]) ?? ['\\Seen'], p.date ? new Date(p.date as string) : undefined);
      if (p.as !== 'draft') {
        await db`update mail_outbox set saved_to_sent = true where id = ${outboxId}`;
        return;
      }
      const kept = await db`update mail_outbox set draft_folder_id = ${p.folderId as string}, draft_uid = ${r.uid}, draft_message_key = ${(p.draftMessageId as string | undefined) ?? null}
                            where id = ${outboxId} and status = 'draft' returning id`;
      // The copy this one replaces goes; if the draft was sent meanwhile, so does this one.
      const stale = kept.length ? (before?.draftFolderId && before.draftUid ? { folderId: before.draftFolderId, uid: Number(before.draftUid) } : null) : r.uid ? { folderId: p.folderId as string, uid: r.uid } : null;
      if (stale) {
        const stalePath = folders.get(stale.folderId);
        if (stalePath) await session.expunge(stalePath, [stale.uid]);
        await db`delete from mail_locations where folder_id = ${stale.folderId} and uid = ${stale.uid}`;
      }
      return;
    }
    case 'remove_draft': {
      const path = folders.get(p.folderId as string);
      if (!path || !p.uid) return;
      await session.expunge(path, [p.uid as number]);
      await db`delete from mail_locations where folder_id = ${p.folderId as string} and uid = ${p.uid as number}`;
      return;
    }
  }
}
