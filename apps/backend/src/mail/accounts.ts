import { SignatureCard, signatureCardText } from './signature-card';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Sql } from './db';
import { maybeOne, one, tx } from './db';
import { audit, type AuditActor } from './audit';
import type { Actor } from './actor';
import { hasPermission } from '../config/permissions';
import { isoDate } from './clock';
import { AppError, badRequest, conflict, forbidden, isUniqueViolation, notFound } from './errors';
import { checkHostName, checkPort, MailHostError } from './hosts';
import { MailConnectError, type MailConnection, type MailProvider } from './provider';
import { openSecret, sealSecret, type MailKeys } from './secrets';

/*
 * Mail accounts: one row per business mailbox the CMS reads and sends from.
 * The password goes in once, through the admin form, and is sealed before it
 * is stored (mail/secrets.ts). Nothing in this file returns it: rows
 * leave as PublicAccount, which has no secret field at all.
 */

export const SYNC_WINDOWS = ['30d', '90d', '365d', 'all'] as const;
export type SyncWindow = (typeof SYNC_WINDOWS)[number];

const Security = z.enum(['tls', 'starttls']);
const host = z.string().trim().min(1).max(253);
const port = z.coerce.number().int().min(1).max(65535);

export const AccountFields = z.object({
  displayName: z.string().trim().min(1, 'Enter a display name').max(120),
  emailAddress: z.string().trim().toLowerCase().max(320).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter the email address'),
  username: z.string().trim().min(1, 'Enter the username (usually the full email address)').max(320),
  imapHost: host,
  imapPort: port,
  imapSecurity: Security,
  smtpHost: host,
  smtpPort: port,
  smtpSecurity: Security,
  syncWindow: z.enum(SYNC_WINDOWS).default('90d'),
  signatureText: z.string().max(4000).default(''),
  /** The designed signature; null removes it. When set, signatureText becomes its plain-text twin. */
  signatureCard: SignatureCard.nullable().optional(),
});

export const CreateAccountInput = AccountFields.extend({
  password: z.string().min(1, 'Enter the password or app password').max(1024),
});
export type CreateAccountInput = z.infer<typeof CreateAccountInput>;

/** An update: the password only when it changes (left empty, the stored one stays). */
export const UpdateAccountInput = AccountFields.partial().extend({
  password: z.string().max(1024).optional(),
});
export type UpdateAccountInput = z.infer<typeof UpdateAccountInput>;

/** Settings to test before saving; with accountId, a blank password means "the stored one". */
export const TestInput = AccountFields.pick({ emailAddress: true, username: true, imapHost: true, imapPort: true, imapSecurity: true, smtpHost: true, smtpPort: true, smtpSecurity: true }).extend({
  password: z.string().max(1024).optional(),
  accountId: z.string().uuid().optional(),
});
export type TestInput = z.infer<typeof TestInput>;

export interface PublicAccount {
  id: string;
  provider: 'imap';
  displayName: string;
  emailAddress: string;
  username: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: 'tls' | 'starttls';
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'tls' | 'starttls';
  syncWindow: SyncWindow;
  syncSince: string | null;
  status: 'pending' | 'connected' | 'error' | 'paused';
  lastError: string | null;
  lastErrorAt: Date | null;
  lastSyncedAt: Date | null;
  nextSyncAt: Date;
  isDefault: boolean;
  signatureText: string;
  signatureCard: SignatureCard | null;
  capabilities: string[];
  createdAt: Date;
  /** What the signed-in person may do with it. */
  canSend: boolean;
  canManage: boolean;
  unread: number;
  syncing: boolean;
  backfillDone: boolean;
}

/** Columns safe to return. The secret column is deliberately not in this list. */
const PUBLIC_COLUMNS = (db: Sql) => db`
  a.id, a.provider, a.display_name, a.email_address, a.username, a.imap_host, a.imap_port, a.imap_security,
  a.smtp_host, a.smtp_port, a.smtp_security, a.sync_window, a.sync_since::text as sync_since, a.status, a.last_error, a.last_error_at,
  a.last_synced_at, a.next_sync_at, a.is_default, a.signature_text, a.signature_card, a.capabilities, a.created_at,
  (a.sync_lease_until is not null and a.sync_lease_until > now()) as syncing,
  coalesce((select bool_and(f.backfill_done) from mail_folders f where f.account_id = a.id and f.removed_at is null and f.selectable), false) as backfill_done,
  coalesce((select sum(f.unread)::int from mail_folders f where f.account_id = a.id and f.special_use = 'inbox'), 0) as unread`;

export function sinceFor(window: SyncWindow, today: Date): string | null {
  const days = { '30d': 30, '90d': 90, '365d': 365, all: null }[window];
  if (days === null) return null;
  return isoDate(new Date(today.getTime() - days * 86_400_000));
}

/** Host names and ports as the provider will use them, or a 400 that names the field. */
function checkServers(i: { imapHost?: string; imapPort?: number; smtpHost?: string; smtpPort?: number }) {
  const out: { imapHost?: string; smtpHost?: string } = {};
  const field = (name: string, f: () => unknown) => {
    try {
      return f();
    } catch (e) {
      if (e instanceof MailHostError) throw badRequest('invalid_server', e.message, { field: name });
      throw e;
    }
  };
  if (i.imapHost !== undefined) out.imapHost = field('imapHost', () => checkHostName(i.imapHost!)) as string;
  if (i.smtpHost !== undefined) out.smtpHost = field('smtpHost', () => checkHostName(i.smtpHost!)) as string;
  if (i.imapPort !== undefined) field('imapPort', () => checkPort(i.imapPort!));
  if (i.smtpPort !== undefined) field('smtpPort', () => checkPort(i.smtpPort!));
  return out;
}

export function requireKeys(keys: MailKeys | null): MailKeys {
  if (!keys) {
    throw new AppError(503, 'mail_not_configured', 'Mailboxes need MAIL_SECRET_KEY on the server (32 random bytes in base64) before one can be added.');
  }
  return keys;
}

// ---------------------------------------------------------------- access

/** The accounts this person may open: all of them with mail.manage, else the ones they were given. */
export async function accessibleAccounts(db: Sql, actor: Actor): Promise<{ id: string; canSend: boolean }[]> {
  if (actor.permissions.has('mail.manage')) {
    return (await db<{ id: string }[]>`select id from mail_accounts order by is_default desc, display_name`).map((r) => ({ id: r.id, canSend: true }));
  }
  if (!actor.permissions.has('mail.view')) return [];
  return db<{ id: string; canSend: boolean }[]>`
    select a.id, m.can_send from mail_accounts a join mail_account_members m on m.account_id = a.id
    where m.user_id = ${actor.userId} order by a.is_default desc, a.display_name`;
}

export async function requireAccount(db: Sql, actor: Actor, accountId: string, need: 'read' | 'send' = 'read'): Promise<void> {
  const list = await accessibleAccounts(db, actor);
  const hit = list.find((a) => a.id === accountId);
  if (!hit) throw notFound('Mailbox');
  if (need === 'send' && !(hit.canSend && actor.permissions.has('mail.send'))) {
    throw forbidden('You may read this mailbox but not send from it');
  }
}

export async function listAccounts(db: Sql, actor: Actor): Promise<PublicAccount[]> {
  const access = await accessibleAccounts(db, actor);
  if (!access.length) return [];
  const rows = await db<Omit<PublicAccount, 'canSend' | 'canManage'>[]>`
    select ${PUBLIC_COLUMNS(db)} from mail_accounts a where a.id = any(${access.map((a) => a.id)})
    order by a.is_default desc, a.display_name`;
  const manage = actor.permissions.has('mail.manage');
  return rows.map((r) => ({
    ...r,
    canSend: actor.permissions.has('mail.send') && !!access.find((a) => a.id === r.id)?.canSend,
    canManage: manage,
  }));
}

export async function getAccount(db: Sql, actor: Actor, id: string): Promise<PublicAccount> {
  const list = await listAccounts(db, actor);
  const a = list.find((x) => x.id === id);
  if (!a) throw notFound('Mailbox');
  return a;
}

// ---------------------------------------------------------------- connection

interface SecretRow {
  id: string;
  emailAddress: string;
  username: string;
  secret: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: 'tls' | 'starttls';
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'tls' | 'starttls';
}

/** The settings and password for one connection, in memory only. */
export async function connectionFor(db: Sql, keys: MailKeys, accountId: string): Promise<MailConnection> {
  const r = await maybeOne(db<SecretRow[]>`
    select id, email_address, username, secret, imap_host, imap_port, imap_security, smtp_host, smtp_port, smtp_security
    from mail_accounts where id = ${accountId}`);
  if (!r) throw notFound('Mailbox');
  return {
    emailAddress: r.emailAddress,
    username: r.username,
    password: openSecret(keys, r.id, r.secret).password,
    imap: { host: r.imapHost, port: r.imapPort, security: r.imapSecurity },
    smtp: { host: r.smtpHost, port: r.smtpPort, security: r.smtpSecurity },
  };
}

export interface TestOutcome {
  incoming: { ok: boolean; message: string; capabilities?: string[]; folders?: number };
  outgoing: { ok: boolean; message: string };
}

/** Signs in to both servers (sends nothing) and says plainly what worked. */
export async function testConnection(provider: MailProvider, c: MailConnection): Promise<TestOutcome> {
  const say = (e: unknown) => (e instanceof MailConnectError ? e.message : 'The test failed for an unexpected reason; try again');
  const [incoming, outgoing] = await Promise.all([
    provider.testIncoming(c).then(
      (r) => ({ ok: true, message: `Signed in to ${c.imap.host}; ${r.folders} folder${r.folders === 1 ? '' : 's'} found.`, capabilities: r.capabilities, folders: r.folders }),
      (e) => ({ ok: false, message: say(e) }),
    ),
    provider.testOutgoing(c).then(
      () => ({ ok: true, message: `Signed in to ${c.smtp.host}; ready to send.` }),
      (e) => ({ ok: false, message: say(e) }),
    ),
  ]);
  return { incoming, outgoing };
}

export async function testSettings(db: Sql, keys: MailKeys | null, provider: MailProvider, input: TestInput): Promise<TestOutcome> {
  const servers = checkServers(input);
  let password = input.password;
  if (!password && input.accountId) {
    const c = await connectionFor(db, requireKeys(keys), input.accountId);
    password = c.password;
  }
  if (!password) throw badRequest('password_required', 'Enter the password to test the connection', { field: 'password' });
  return testConnection(provider, {
    emailAddress: input.emailAddress,
    username: input.username,
    password,
    imap: { host: servers.imapHost!, port: input.imapPort, security: input.imapSecurity },
    smtp: { host: servers.smtpHost!, port: input.smtpPort, security: input.smtpSecurity },
  });
}

// ---------------------------------------------------------------- changes

interface ChangeCtx {
  actor: AuditActor;
  userId: string;
  requestId?: string;
  ip?: string;
  today: Date;
}

export async function createAccount(db: Sql, keys: MailKeys | null, input: CreateAccountInput, ctx: ChangeCtx): Promise<string> {
  const k = requireKeys(keys);
  const servers = checkServers(input);
  const id = randomUUID();
  const secret = sealSecret(k, id, { password: input.password });
  try {
    await tx(db, async (t) => {
      const { n } = await one(t<{ n: number }[]>`select count(*)::int as n from mail_accounts`);
      await t`
        insert into mail_accounts (id, display_name, email_address, username, secret, imap_host, imap_port, imap_security,
                                   smtp_host, smtp_port, smtp_security, sync_window, sync_since, is_default, signature_text, signature_card, created_by)
        values (${id}, ${input.displayName}, ${input.emailAddress}, ${input.username}, ${secret}, ${servers.imapHost!}, ${input.imapPort},
                ${input.imapSecurity}, ${servers.smtpHost!}, ${input.smtpPort}, ${input.smtpSecurity}, ${input.syncWindow},
                ${sinceFor(input.syncWindow, ctx.today)}, ${n === 0}, ${input.signatureCard ? signatureCardText(input.signatureCard) : input.signatureText},
                ${input.signatureCard ? t.json(input.signatureCard as never) : null}, ${ctx.userId})`;
      await audit(t, {
        actor: ctx.actor, action: 'mail.account_created', entityType: 'mail_account', entityId: id,
        data: { imap_host: servers.imapHost, smtp_host: servers.smtpHost, sync_window: input.syncWindow }, requestId: ctx.requestId, ip: ctx.ip,
      });
    });
  } catch (e) {
    if (isUniqueViolation(e, 'mail_accounts_address_key')) throw conflict('mailbox_exists', 'That mailbox is already connected');
    throw e;
  }
  return id;
}

export async function updateAccount(db: Sql, keys: MailKeys | null, id: string, input: UpdateAccountInput, ctx: ChangeCtx): Promise<void> {
  const servers = checkServers(input);
  await tx(db, async (t) => {
    const cur = await maybeOne(t<{ syncWindow: SyncWindow; imapHost: string; smtpHost: string; username: string; imapPort: number; smtpPort: number; imapSecurity: string; smtpSecurity: string }[]>`
      select sync_window, imap_host, smtp_host, username, imap_port, smtp_port, imap_security, smtp_security from mail_accounts where id = ${id} for update`);
    if (!cur) throw notFound('Mailbox');
    const set: Record<string, unknown> = {};
    if (input.displayName !== undefined) set.display_name = input.displayName;
    if (input.emailAddress !== undefined) set.email_address = input.emailAddress;
    if (input.username !== undefined) set.username = input.username;
    if (servers.imapHost !== undefined) set.imap_host = servers.imapHost;
    if (input.imapPort !== undefined) set.imap_port = input.imapPort;
    if (input.imapSecurity !== undefined) set.imap_security = input.imapSecurity;
    if (servers.smtpHost !== undefined) set.smtp_host = servers.smtpHost;
    if (input.smtpPort !== undefined) set.smtp_port = input.smtpPort;
    if (input.smtpSecurity !== undefined) set.smtp_security = input.smtpSecurity;
    if (input.signatureText !== undefined) set.signature_text = input.signatureText;
    if (input.signatureCard !== undefined) {
      set.signature_card = input.signatureCard ? t.json(input.signatureCard as never) : null;
      if (input.signatureCard) set.signature_text = signatureCardText(input.signatureCard);
    }
    if (input.password) set.secret = sealSecret(requireKeys(keys), id, { password: input.password });
    const connChanged = ['username', 'imap_host', 'imap_port', 'imap_security', 'smtp_host', 'smtp_port', 'smtp_security', 'secret'].some((k) => k in set);
    if (connChanged) Object.assign(set, { status: 'pending', last_error: null, last_error_at: null, failures: 0, next_sync_at: new Date() });
    if (input.syncWindow !== undefined && input.syncWindow !== cur.syncWindow) {
      set.sync_window = input.syncWindow;
      set.sync_since = sinceFor(input.syncWindow, ctx.today);
      // A wider window walks further back; a narrower one keeps what is already here.
      await t`update mail_folders set backfill_done = false where account_id = ${id}`;
      set.next_sync_at = new Date();
    }
    if (!Object.keys(set).length) return;
    try {
      await t`update mail_accounts set ${t(set as never)} where id = ${id}`;
    } catch (e) {
      if (isUniqueViolation(e, 'mail_accounts_address_key')) throw conflict('mailbox_exists', 'That mailbox is already connected');
      throw e;
    }
    // The audit names what changed, never a value that could be a secret.
    await audit(t, {
      actor: ctx.actor, action: 'mail.account_updated', entityType: 'mail_account', entityId: id,
      data: { fields: Object.keys(set).filter((k) => k !== 'secret').concat(input.password ? ['password'] : []) }, requestId: ctx.requestId, ip: ctx.ip,
    });
  });
}

/** Removes the account and the CMS's copy of its mail. Mail on the provider is not touched. */
export async function removeAccount(db: Sql, id: string, ctx: ChangeCtx): Promise<void> {
  await tx(db, async (t) => {
    const row = await maybeOne(t<{ isDefault: boolean }[]>`delete from mail_accounts where id = ${id} returning is_default`);
    if (!row) throw notFound('Mailbox');
    if (row.isDefault) {
      await t`update mail_accounts set is_default = true where id = (select id from mail_accounts order by created_at limit 1)`;
    }
    await audit(t, { actor: ctx.actor, action: 'mail.account_removed', entityType: 'mail_account', entityId: id, requestId: ctx.requestId, ip: ctx.ip });
  });
}

export async function setDefault(db: Sql, id: string, ctx: ChangeCtx): Promise<void> {
  await tx(db, async (t) => {
    const hit = await maybeOne(t`select 1 from mail_accounts where id = ${id}`);
    if (!hit) throw notFound('Mailbox');
    await t`update mail_accounts set is_default = false where is_default and id <> ${id}`;
    await t`update mail_accounts set is_default = true where id = ${id}`;
    await audit(t, { actor: ctx.actor, action: 'mail.account_default', entityType: 'mail_account', entityId: id, requestId: ctx.requestId, ip: ctx.ip });
  });
}

/** Pauses or resumes syncing; "reconnect" clears the error and syncs now. */
export async function setPaused(db: Sql, id: string, paused: boolean, ctx: ChangeCtx): Promise<void> {
  const r = await db`update mail_accounts set status = ${paused ? 'paused' : 'pending'}, failures = 0, last_error = case when ${paused} then last_error else null end,
                     next_sync_at = now(), sync_lease_until = null where id = ${id} returning id`;
  if (!r.length) throw notFound('Mailbox');
  await audit(db, { actor: ctx.actor, action: paused ? 'mail.account_paused' : 'mail.account_reconnected', entityType: 'mail_account', entityId: id, requestId: ctx.requestId, ip: ctx.ip });
}

export interface Member {
  userId: string;
  fullName: string;
  email: string;
  canSend: boolean;
}

export async function listMembers(db: Sql, id: string): Promise<{ members: Member[]; candidates: { userId: string; fullName: string; email: string }[] }> {
  const members = await db<Member[]>`
    select u.id as user_id, u.full_name, u.email, m.can_send from mail_account_members m join admin_users u on u.id = m.user_id
    where m.account_id = ${id} order by u.full_name`;
  // Active team members whose role can open Mail at all (read from the live role map).
  const people = await db<{ userId: string; fullName: string; email: string; role: string }[]>`
    select id as user_id, full_name, email, role from admin_users where is_active and deleted_at is null order by full_name`;
  const candidates = people.filter((u) => hasPermission(u.role, 'mail.view')).map(({ userId, fullName, email }) => ({ userId, fullName, email }));
  return { members, candidates };
}

export async function setMembers(db: Sql, id: string, members: { userId: string; canSend: boolean }[], ctx: ChangeCtx): Promise<void> {
  await tx(db, async (t) => {
    const hit = await maybeOne(t`select 1 from mail_accounts where id = ${id}`);
    if (!hit) throw notFound('Mailbox');
    await t`delete from mail_account_members where account_id = ${id}`;
    for (const m of members) {
      await t`insert into mail_account_members (account_id, user_id, can_send, created_by)
              select ${id}, u.id, ${m.canSend}, ${ctx.userId} from admin_users u where u.id = ${m.userId} and u.deleted_at is null
              on conflict do nothing`;
    }
    await audit(t, {
      actor: ctx.actor, action: 'mail.members_changed', entityType: 'mail_account', entityId: id,
      data: { members: members.map((m) => ({ user_id: m.userId, can_send: m.canSend })) }, requestId: ctx.requestId, ip: ctx.ip,
    });
  });
}

export async function accountAddresses(db: Sql): Promise<Set<string>> {
  return new Set((await db<{ emailAddress: string }[]>`select email_address from mail_accounts`).map((r) => r.emailAddress));
}

