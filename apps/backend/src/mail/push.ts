import { hasPermission } from '../config/permissions';
import type { Sql } from './db';

/*
 * "New email" notifications on the Makutano Sites phones.
 *
 * The sync engine (mail/sync.ts) collects mail that is new to an inbox it has
 * already read once: never the first read of a mailbox, backfill or a
 * UIDVALIDITY reset, never mail the mailbox sent itself, never automatic mail
 * (bounces, auto-replies) and never mail already read elsewhere. This file
 * turns that list into pushes:
 *
 *   up to 5 new emails in one pass → one push each: the sender, the subject,
 *     opens the conversation (target mail_thread)
 *   more than 5 → one "N new emails" push that opens the mailbox (mail_inbox)
 *
 * The email's text never leaves the server this way, only the subject. Who
 * hears is decided at the moment of sending (mailAudience). The sender itself
 * is injected: the default does nothing, and startup.ts hands in one that goes
 * through Makutano Connect when it is configured.
 *
 * Best effort: logs and returns, never throws (the mail is already stored).
 */

export interface MailPush {
  topic: 'mail';
  title: string;
  body: string;
  target: { type: 'mail_thread' | 'mail_inbox'; id: string };
  siteUserIds: string[];
  tag: string;
}

/** Sends one push with an idempotency key, so a retried pass never buzzes a phone twice. */
export type MailPushSender = (push: MailPush, idempotencyKey: string) => Promise<unknown>;

/** The default: no phone notifications. */
export const noMailPush: MailPushSender = async () => undefined;

interface Log {
  warn(obj: object, msg: string): void;
}

/**
 * Who hears about new mail in one mailbox, decided at the moment of sending:
 * active team members whose role manages mail (they see every mailbox), and
 * active members of this mailbox whose role can still read mail.
 */
export async function mailAudience(db: Sql, accountId: string): Promise<string[]> {
  const rows = await db<{ id: string; role: string; member: boolean }[]>`
    select u.id, u.role,
           exists (select 1 from mail_account_members m where m.account_id = ${accountId} and m.user_id = u.id) as member
    from admin_users u
    where u.is_active and u.deleted_at is null`;
  return rows
    .filter((u) => hasPermission(u.role, 'mail.manage') || (u.member && hasPermission(u.role, 'mail.view')))
    .map((u) => u.id);
}

/** A message the sync has just stored for the first time, as a push needs it. */
export interface NewMail {
  messageId: string;
  threadId: string;
  fromName: string | null;
  fromAddress: string | null;
  subject: string;
}

/** At most this many pushes per mailbox per sync pass; more become one "N new emails". */
export const MAIL_PUSH_CAP = 5;

/** The pushes for one pass's new mail, before the audience is added. Pure, for tests. */
export function planMailPushes(
  account: { id: string; emailAddress: string },
  mail: NewMail[],
): { push: Omit<MailPush, 'siteUserIds'>; key: string }[] {
  if (!mail.length) return [];
  const line = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (mail.length > MAIL_PUSH_CAP) {
    const newest = mail.at(-1)!;
    return [
      {
        push: {
          topic: 'mail',
          title: `${mail.length} new emails`,
          body: account.emailAddress,
          target: { type: 'mail_inbox', id: account.id },
          tag: `mail-inbox-${account.id}`,
        },
        key: `amani-push-mail-batch-${newest.messageId}-${mail.length}`,
      },
    ];
  }
  return mail.map((m) => ({
    push: {
      topic: 'mail',
      title: line(m.fromName ?? '') || m.fromAddress || 'New email',
      body: line(m.subject) || '(no subject)',
      target: { type: 'mail_thread', id: m.threadId },
      tag: `mail-thread-${m.threadId}`,
    },
    key: `amani-push-mail-${m.messageId}`,
  }));
}

/** New mail in a mailbox's inbox, after a sync pass stored it. Never throws. */
export async function pushNewMail(
  db: Sql,
  send: MailPushSender | null | undefined,
  account: { id: string; emailAddress: string },
  mail: NewMail[],
  log: Log,
): Promise<void> {
  if (!send || send === noMailPush || !mail.length) return;
  try {
    const audience = await mailAudience(db, account.id);
    if (!audience.length) return;
    for (const { push, key } of planMailPushes(account, mail)) {
      await send({ ...push, siteUserIds: audience }, key);
    }
  } catch (err) {
    log.warn({ account: account.id, err: err instanceof Error ? err.message : String(err) }, 'mail push not sent');
  }
}
