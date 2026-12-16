import { SignatureCard, signatureCardText, signatureHtml } from './signature-card';
import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { hasPermission, type PermissionKey } from '../config/permissions';
import { authenticate as defaultAuthenticate } from '../middleware/auth.middleware';
import { actorFor, type Actor } from './actor';
import { audit, type AuditActor } from './audit';
import type { Clock } from './clock';
import { maybeOne, type Sql } from './db';
import { MailError, badRequest, forbidden, notFound, tooMany, unprocessable } from './errors';
import {
  accessibleAccounts,
  CreateAccountInput,
  createAccount,
  getAccount,
  listAccounts,
  listMembers,
  removeAccount,
  requireAccount,
  setDefault,
  setMembers,
  setPaused,
  testSettings,
  TestInput,
  updateAccount,
  UpdateAccountInput,
  type PublicAccount,
} from './accounts';
import { applyAction, type MessageAction } from './actions';
import {
  addNote,
  assignees,
  createLeadFromThread,
  deleteTemplate,
  describeLinks,
  entityTypeOf,
  LeadFromEmailInput,
  LINK_INPUT_TYPES,
  linkThread,
  listTemplates,
  notesOf,
  PLACEHOLDERS,
  renderTemplate,
  resolveEntity,
  saveTemplate,
  suggestLinks,
  TemplateInput,
  threadsForLead,
  ThreadUpdate,
  unlinkThread,
  updateThread,
} from './links';
import { cancelQueued, ComposeInput, discardDraft, queueSend, retrySend, saveDraft, signatureAssets } from './outbox';
import type { MailProvider } from './provider';
import { getThread, listFolders, listThreads, messagesOfThreads, readAttachment, siteMailboxes, suggestContacts, ThreadQuery, visibleMessages } from './read';
import type { MailKeys } from './secrets';

/*
 * The business mailboxes API, mounted at /api/mail. One router serves the CMS
 * and the Makutano Sites phone app, in the app's shape: Amani's envelope
 * ({ success, message, data }), snake_case fields, ISO dates. Errors come as
 * { success: false, message, errors: [{ code, ...details }] }, so the app can
 * switch on errors[0].code (open_lead_exists carries reference and lead_id).
 *
 * Permissions:
 *   mail.view    read the mailboxes the person is a member of; file, flag,
 *                assign, note
 *   mail.send    send from mailboxes where they are a member with can_send
 *   mail.manage  add, change and remove mailboxes, choose members, edit
 *                templates; sees every mailbox
 *
 * A role permission is not enough on its own: the caller's mailboxes come from
 * accessibleAccounts() on every request, and every id from the client is
 * checked against that list. No response carries a password, and only
 * managers see a mailbox's server settings.
 *
 * Nothing here is read by AI.
 */

export interface MailRouterDeps {
  /** The mail database (opened lazily in production). */
  db: () => Sql;
  provider: MailProvider;
  keys: MailKeys | null;
  clock: Clock;
  /** Asks the worker for a pass now (after a send, a change or "sync now"); a no-op when the worker is off. */
  kick: (accountId?: string) => void;
  /** Bearer sign-in; tests pass their own. */
  authenticate?: RequestHandler;
  /** Called after an enquiry is made from an email (CRM and Connect sync). Best effort. */
  afterEnquiryCreated?: (bookingId: string) => void;
  /** Rate limits per person; tests turn them off. */
  rateLimits?: boolean;
}

const MAX_UPLOAD = 15 * 1024 * 1024;
const BLOCKED_FILES = /\.(exe|bat|cmd|com|scr|pif|msi|vbs|vbe|js|jse|wsf|wsh|ps1|jar|hta|cpl|reg|lnk)$/i;

// ── casing ──────────────────────────────────────────────────────────────────

const snakeKey = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camelKey = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
/** A row or plain object (database rows need not have Object's prototype); not a date, a buffer or a list. */
const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !ArrayBuffer.isView(v);

/** The API's casing: snake_case keys and ISO dates, all the way down. */
export function toSnake(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(toSnake);
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [snakeKey(k), toSnake(x)]));
  return v;
}

function toCamel(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(toCamel);
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [camelKey(k), toCamel(x)]));
  return v;
}

/** Reads a snake_case body or query with the engine's camelCase schema; a refusal names the snake_case field. */
export function parseSnake<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(toCamel(input ?? {}));
  if (r.success) return r.data;
  throw new z.ZodError(r.error.issues.map((i) => ({ ...i, path: i.path.map((p) => (typeof p === 'string' ? snakeKey(p) : p)) })));
}

const Id = z.string().uuid();
const idOf = (req: Request, key = 'id'): string => {
  const v = req.params[key];
  if (!Id.safeParse(v).success) throw notFound('That');
  return v!;
};

/** A mailbox as everyone but a manager sees it: no server names, ports or username. */
export const accountOut = (a: PublicAccount) => ({
  id: a.id,
  display_name: a.displayName,
  email_address: a.emailAddress,
  status: a.status,
  last_synced_at: a.lastSyncedAt?.toISOString() ?? null,
  last_error: a.lastError,
  unread: a.unread,
  can_send: a.canSend,
  is_default: a.isDefault,
  syncing: a.syncing,
  signature_text: a.signatureText,
  designed_signature: !!a.signatureCard,
});

/** A mailbox with its settings, for managers only. Still no password: PublicAccount has no such field. */
const accountFull = (a: PublicAccount) => ({ ...(toSnake(a) as Record<string, unknown>), designed_signature: !!a.signatureCard });

const ActionInput = z.object({
  action: z.enum(['read', 'unread', 'flag', 'unflag', 'archive', 'trash', 'delete', 'move', 'spam', 'not_spam']),
  messageIds: z.array(Id).max(500).default([]),
  threadIds: z.array(Id).max(200).default([]),
  targetFolderId: Id.optional(),
  fromFolderId: Id.optional(),
});

const ok = (res: Response, data: unknown, message = 'OK', status = 200) => res.status(status).json({ success: true, message, data: data ?? null });

/** An async handler whose errors reach the router's error handler. */
const h =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

// ── the router ──────────────────────────────────────────────────────────────

export function createMailRouter(deps: MailRouterDeps): Router {
  const router = Router();
  const { keys, clock } = deps;
  const db = () => deps.db();
  const limits = deps.rateLimits !== false;

  const actorOf = (req: Request): Actor => {
    if (!req.user) throw new MailError(401, 'unauthorized', 'Sign in first.');
    return actorFor(req.user);
  };

  /** Signed in and holding every one of these mail permissions (other modules' permissions too). */
  const need =
    (...perms: string[]): RequestHandler =>
    (req, _res, next) => {
      try {
        const actor = actorOf(req);
        for (const p of perms) {
          const has = p.startsWith('mail.') ? actor.permissions.has(p) : hasRolePermission(req.user!.role, p);
          if (!has) throw forbidden("Your account can't see this.");
        }
        next();
      } catch (e) {
        next(e);
      }
    };
  const read = need('mail.view');
  const send = need('mail.view', 'mail.send');
  const manage = need('mail.manage');

  /** At most `max` requests per person per window. */
  const limit = (max: number, minutes: number): RequestHandler =>
    limits
      ? rateLimit({
          windowMs: minutes * 60_000,
          limit: max,
          standardHeaders: true,
          legacyHeaders: false,
          keyGenerator: (req) => `mail:${req.user?.sub ?? 'anonymous'}`,
          validate: false,
          handler: (_req, _res, next) => next(tooMany('rate_limited', 'Too many requests. Wait a few minutes and try again.')),
        })
      : (_req, _res, next) => next();

  const ctx = (req: Request) => {
    const actor = actorOf(req);
    return { actor: { type: 'user', id: actor.userId } as AuditActor, userId: actor.userId, ip: req.ip, today: clock.now() };
  };
  const auditCtx = (req: Request) => {
    const c = ctx(req);
    return { actor: c.actor, ip: c.ip };
  };
  const ids = async (req: Request) => (await accessibleAccounts(db(), actorOf(req))).map((a) => a.id);
  /** The thread's mailbox, checked against the caller's access. */
  async function threadAccount(req: Request, threadId: string, needs: 'read' | 'send' = 'read'): Promise<string> {
    const t = await maybeOne(db()<{ accountId: string }[]>`select account_id from mail_threads where id = ${threadId}`);
    if (!t) throw notFound('Conversation');
    await requireAccount(db(), actorOf(req), t.accountId, needs);
    return t.accountId;
  }
  const kick = (accountId?: string) => {
    try {
      deps.kick(accountId);
    } catch {
      // The worker picks it up on its next pass anyway.
    }
  };

  router.use(deps.authenticate ?? defaultAuthenticate);

  // ── mailboxes ───────────────────────────────────────────────────────────

  /** What the Mail screens need to start. No mailboxes means: hide the Mail tab. */
  router.get(
    '/overview',
    read,
    h(async (req, res) => {
      const actor = actorOf(req);
      const accounts = await listAccounts(db(), actor);
      const [folders, outbox] = await Promise.all([
        listFolders(db(), accounts.map((a) => a.id)),
        db()<{ status: string; n: number }[]>`select status, count(*)::int as n from mail_outbox where created_by = ${actor.userId} and status in ('queued', 'sending', 'failed', 'draft') group by status`,
      ]);
      ok(res, {
        configured: !!keys,
        can_manage: actor.permissions.has('mail.manage'),
        can_send: actor.permissions.has('mail.send'),
        accounts: accounts.map(accountOut),
        folders: folders.map((f) => ({ id: f.id, account_id: f.accountId, name: f.name, path: f.path, special_use: f.specialUse, total: f.total, unread: f.unread })),
        outbox: Object.fromEntries(outbox.map((o) => [o.status, o.n])),
      });
    }),
  );

  /** Every mailbox with its settings (the CMS Mailboxes page). */
  router.get(
    '/accounts',
    manage,
    h(async (req, res) => {
      ok(res, { accounts: (await listAccounts(db(), actorOf(req))).map(accountFull) });
    }),
  );

  router.get(
    '/accounts/setup',
    manage,
    h(async (_req, res) => {
      ok(res, {
        configured: !!keys,
        // The contact address in Settings, to pick from. Server settings are never guessed from it.
        site_mailboxes: await siteMailboxes(db()),
        windows: [
          { value: '30d', label: 'Last 30 days' },
          { value: '90d', label: 'Last 90 days' },
          { value: '365d', label: 'Last 12 months' },
          { value: 'all', label: 'Everything' },
        ],
        presets: [
          {
            key: 'dreamhost',
            label: 'DreamHost',
            username_hint: 'The full email address',
            imap_host: 'imap.dreamhost.com',
            imap_port: 993,
            imap_security: 'tls',
            smtp_host: 'smtp.dreamhost.com',
            smtp_port: 465,
            smtp_security: 'tls',
          },
        ],
      });
    }),
  );

  router.post(
    '/accounts/test',
    manage,
    limit(12, 10),
    h(async (req, res) => {
      const body = parseSnake(TestInput, req.body);
      const out = await testSettings(db(), keys, deps.provider, body);
      await audit(db(), {
        ...auditCtx(req),
        action: 'mail.connection_tested',
        entityType: 'mail_account',
        entityId: body.accountId ?? null,
        data: { imap_host: body.imapHost, smtp_host: body.smtpHost, incoming: out.incoming.ok, outgoing: out.outgoing.ok },
      });
      ok(res, toSnake(out));
    }),
  );

  /** The designed signature as it will be sent: HTML for the preview, and its plain-text twin. */
  router.post(
    '/accounts/signature-preview',
    manage,
    limit(120, 60),
    h(async (req, res) => {
      const card = parseSnake(SignatureCard, (req.body as { card?: unknown } | undefined)?.card);
      ok(res, { html: signatureHtml(card, signatureAssets()), text: signatureCardText(card) });
    }),
  );

  router.post(
    '/accounts',
    manage,
    limit(20, 60),
    h(async (req, res) => {
      const body = parseSnake(CreateAccountInput, req.body);
      const id = await createAccount(db(), keys, body, ctx(req));
      kick(id);
      ok(res, { account: accountFull(await getAccount(db(), actorOf(req), id)) }, 'Mailbox added', 201);
    }),
  );

  /** One mailbox: managers see its settings, everyone else the same fields as the overview. */
  router.get(
    '/accounts/:id',
    read,
    h(async (req, res) => {
      const a = await getAccount(db(), actorOf(req), idOf(req));
      ok(res, { account: a.canManage ? accountFull(a) : accountOut(a) });
    }),
  );

  router.patch(
    '/accounts/:id',
    manage,
    limit(30, 60),
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(UpdateAccountInput, req.body);
      await updateAccount(db(), keys, id, body, ctx(req));
      kick(id);
      ok(res, { account: accountFull(await getAccount(db(), actorOf(req), id)) }, 'Saved');
    }),
  );

  /** Removes the CMS's copy of the mailbox; nothing is deleted on the mail server. */
  router.delete(
    '/accounts/:id',
    manage,
    limit(10, 60),
    h(async (req, res) => {
      await removeAccount(db(), idOf(req), ctx(req));
      ok(res, { removed: true }, 'Mailbox removed');
    }),
  );

  router.post(
    '/accounts/:id/default',
    manage,
    h(async (req, res) => {
      await setDefault(db(), idOf(req), ctx(req));
      ok(res, { ok: true }, 'Default mailbox changed');
    }),
  );

  /** Pause or resume syncing; resuming clears the error and syncs now. */
  router.post(
    '/accounts/:id/state',
    manage,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ paused: z.boolean() }), req.body);
      await setPaused(db(), id, body.paused, ctx(req));
      if (!body.paused) kick(id);
      ok(res, { account: accountFull(await getAccount(db(), actorOf(req), id)) }, body.paused ? 'Paused' : 'Resumed');
    }),
  );

  /** Pull to refresh / "Sync now": any reader of the mailbox may ask; it runs in the background. */
  router.post(
    '/accounts/:id/sync',
    read,
    limit(20, 10),
    h(async (req, res) => {
      const id = idOf(req);
      await requireAccount(db(), actorOf(req), id);
      kick(id);
      ok(res, { status: 'queued' }, 'Checking for new mail', 202);
    }),
  );

  router.get(
    '/accounts/:id/members',
    manage,
    h(async (req, res) => {
      ok(res, toSnake(await listMembers(db(), idOf(req))));
    }),
  );

  router.put(
    '/accounts/:id/members',
    manage,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ members: z.array(z.object({ userId: Id, canSend: z.boolean() })).max(200) }), req.body);
      await setMembers(db(), id, body.members, ctx(req));
      ok(res, toSnake(await listMembers(db(), id)), 'Members saved');
    }),
  );

  // ── reading ─────────────────────────────────────────────────────────────

  router.get(
    '/threads',
    read,
    h(async (req, res) => {
      const q = parseSnake(ThreadQuery, req.query);
      const r = await listThreads(db(), await ids(req), q, actorOf(req).userId);
      ok(res, { threads: toSnake(r.threads), next_cursor: r.next });
    }),
  );

  router.get(
    '/threads/:id',
    read,
    h(async (req, res) => {
      const threadId = idOf(req);
      const { images: asked } = parseSnake(z.object({ images: z.string().max(4000).optional() }), req.query);
      const actor = actorOf(req);
      const access = await accessibleAccounts(db(), actor);
      const images = asked === 'all' ? 'all' : (asked ?? '').split(',').filter((s) => /^[0-9a-f-]{36}$/.test(s));
      const thread = await getThread(db(), access.map((a) => a.id), threadId, { imagesFor: images });
      const [links, notes, suggestions, outbox] = await Promise.all([
        describeLinks(db(), [thread.id]),
        notesOf(db(), thread.id),
        suggestLinks(db(), thread.id),
        db()<{ id: string; status: string; subject: string; error: string | null; createdAt: Date; sentAt: Date | null }[]>`
          select id, status, subject, error, created_at, sent_at from mail_outbox
          where thread_id = ${thread.id} and status in ('queued', 'sending', 'failed') order by created_at`,
      ]);
      const linked = new Set(links.map((l) => `${l.entityType}:${l.entityId}`));
      const mine = access.find((a) => a.id === thread.accountId);
      ok(
        res,
        toSnake({
          thread,
          links,
          notes,
          outbox,
          canSend: !!mine?.canSend && actor.permissions.has('mail.send'),
          // Only records not linked yet. There is no customer record here, so
          // linkedCustomer is always true and only enquiries and quotations are offered.
          suggestions: suggestions
            .map((s) => ({
              ...s,
              linkedCustomer: true,
              leads: s.leads.filter((l) => !linked.has(`booking:${l.id}`)),
              quotations: s.quotations.filter((q) => !linked.has(`quotation:${q.id}`)),
              bookings: [],
            }))
            .filter((s) => s.leads.length || s.quotations.length),
        }),
      );
    }),
  );

  router.post(
    '/actions',
    read,
    limit(120, 1),
    h(async (req, res) => {
      const body = parseSnake(ActionInput, req.body);
      const accountIds = await ids(req);
      const fromThreads = await messagesOfThreads(db(), accountIds, body.threadIds);
      const messageIds = await visibleMessages(db(), accountIds, [...new Set([...body.messageIds, ...fromThreads])]);
      if (!messageIds.length) throw badRequest('nothing_selected', 'Choose at least one message');
      if (body.targetFolderId) await folderAccess(req, body.targetFolderId);
      if (body.fromFolderId) await folderAccess(req, body.fromFolderId);
      const r = await applyAction(
        db(),
        { action: body.action as MessageAction, messageIds, targetFolderId: body.targetFolderId, fromFolderId: body.fromFolderId },
        actorOf(req).userId,
      );
      if (r.changed) {
        // Reading is frequent; the rest is audited.
        if (!['read', 'unread'].includes(body.action)) {
          await audit(db(), {
            ...auditCtx(req),
            action: `mail.${body.action}`,
            entityType: 'mail_thread',
            entityId: r.threadIds[0] ?? null,
            data: { messages: messageIds.length, threads: r.threadIds.length },
          });
        }
        const accounts = await db()<{ accountId: string }[]>`select distinct account_id from mail_messages where id = any(${messageIds})`;
        for (const a of accounts) kick(a.accountId);
      }
      ok(res, { changed: r.changed, thread_ids: r.threadIds });
    }),
  );

  /** A folder given by the client must belong to a mailbox the caller can open. */
  async function folderAccess(req: Request, folderId: string): Promise<void> {
    const f = await maybeOne(db()<{ accountId: string }[]>`select account_id from mail_folders where id = ${folderId}`);
    if (!f) throw notFound('Folder');
    await requireAccount(db(), actorOf(req), f.accountId);
  }

  /** The file itself, not the envelope (errors still come in the envelope). */
  router.get(
    '/attachments/:id',
    read,
    limit(60, 1),
    h(async (req, res) => {
      const id = idOf(req);
      if (!keys) throw unprocessable('mail_not_configured', 'Mail is not set up on this server');
      const f = await readAttachment(db(), keys, deps.provider, await ids(req), id);
      const safeName = f.filename.replace(/["\\\r\n]/g, '_');
      res
        .status(200)
        .set('content-type', 'application/octet-stream')
        .set('x-content-type', f.contentType.replace(/[^\w.+/-]/g, ''))
        .set('content-disposition', `attachment; filename="${safeName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`)
        .set('x-content-type-options', 'nosniff')
        .set('cache-control', 'private, no-store')
        .send(f.content);
    }),
  );

  router.get(
    '/contacts',
    read,
    h(async (req, res) => {
      const { q } = parseSnake(z.object({ q: z.string().max(100).default('') }), req.query);
      ok(res, { contacts: await suggestContacts(db(), q) });
    }),
  );

  // ── writing and sending ─────────────────────────────────────────────────

  /*
   * A file being attached. The phone sends the raw bytes (application/octet-stream)
   * with ?filename=&type=; the CMS may send a multipart form with one "file".
   */
  const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 } }).single('file');
  const rawBody = express.raw({ type: () => true, limit: MAX_UPLOAD });
  const uploadBody: RequestHandler = (req, res, next) => (req.is('multipart/form-data') ? multipart(req, res, next) : rawBody(req, res, next));

  router.post(
    '/uploads',
    send,
    limit(60, 10),
    uploadBody,
    h(async (req, res) => {
      const q = parseSnake(
        z.object({
          filename: z.string().trim().min(1).max(200).optional(),
          type: z.string().trim().max(120).regex(/^[\w.+-]+\/[\w.+-]+$/).optional(),
        }),
        req.query,
      );
      const file = req.file;
      const body: unknown = file ? file.buffer : req.body;
      if (!Buffer.isBuffer(body) || !body.length) throw badRequest('no_file', 'Send the file itself as the request body');
      const rawName = q.filename ?? file?.originalname;
      if (!rawName) throw new z.ZodError([{ code: 'custom', path: ['filename'], message: 'Give the file a name' }]);
      const name = rawName.replace(/[\\/\r\n\0]/g, '_').slice(0, 200);
      if (BLOCKED_FILES.test(name)) throw unprocessable('blocked_file', 'Programs and scripts cannot be attached. Put them in a zip file or share a link.');
      const given = q.type ?? file?.mimetype ?? 'application/octet-stream';
      const type = /^[\w.+-]+\/[\w.+-]+$/.test(given) ? given.toLowerCase() : 'application/octet-stream';
      const [row] = await db()<{ id: string }[]>`
        insert into mail_uploads (user_id, filename, content_type, size_bytes, data)
        values (${actorOf(req).userId}, ${name}, ${type}, ${body.length}, ${body}) returning id`;
      ok(res, { id: row!.id, filename: name, size_bytes: body.length, content_type: type }, 'Attached', 201);
    }),
  );

  router.post(
    '/send',
    send,
    limit(30, 5),
    h(async (req, res) => {
      const body = parseSnake(ComposeInput, req.body);
      await requireAccount(db(), actorOf(req), body.accountId, 'send');
      const r = await queueSend(db(), body, ctx(req));
      kick();
      // 202: queued, not sent. "Sent" is only ever the outbox saying so.
      ok(res, { id: r.id, status: r.status }, 'Sending', r.replay ? 200 : 202);
    }),
  );

  router.post(
    '/drafts',
    send,
    limit(60, 5),
    h(async (req, res) => {
      const body = parseSnake(ComposeInput, req.body);
      await requireAccount(db(), actorOf(req), body.accountId, 'send');
      const r = await saveDraft(db(), body, ctx(req));
      kick(body.accountId);
      ok(res, { id: r.id }, 'Draft saved');
    }),
  );

  router.delete(
    '/drafts/:id',
    send,
    h(async (req, res) => {
      await discardDraft(db(), idOf(req), actorOf(req).userId);
      kick();
      ok(res, null, 'Draft discarded');
    }),
  );

  /** The caller's own drafts and messages on their way, and what went out in the last two days. */
  router.get(
    '/outbox',
    read,
    h(async (req, res) => {
      const items = await db()`
        select o.id, o.account_id, a.email_address as account_address, o.mode, o.thread_id, o.reply_to_message_id, o.to_list, o.cc_list, o.bcc_list,
               o.subject, o.body_text, o.upload_ids, o.forward_attachment_ids, o.status, o.attempts, o.error, o.created_at, o.updated_at, o.sent_at, o.next_attempt_at,
               (select coalesce(json_agg(json_build_object('id', u.id, 'filename', u.filename, 'sizeBytes', u.size_bytes, 'contentType', u.content_type)), '[]')
                from mail_uploads u where u.id = any(o.upload_ids)) as uploads
        from mail_outbox o join mail_accounts a on a.id = o.account_id
        where o.created_by = ${actorOf(req).userId} and (o.status in ('draft', 'queued', 'sending', 'failed') or (o.status = 'sent' and o.sent_at > now() - interval '2 days'))
        order by o.updated_at desc limit 100`;
      ok(res, { items: toSnake(items) });
    }),
  );

  router.post(
    '/outbox/:id/retry',
    send,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ confirmMaybeSent: z.boolean().default(false) }), req.body);
      await retrySend(db(), id, actorOf(req).userId, body);
      await audit(db(), { ...auditCtx(req), action: 'mail.send_retried', entityType: 'mail_outbox', entityId: id, data: { confirmed_maybe_sent: body.confirmMaybeSent } });
      kick();
      ok(res, { ok: true }, 'Sending again');
    }),
  );

  router.post(
    '/outbox/:id/cancel',
    send,
    h(async (req, res) => {
      await cancelQueued(db(), idOf(req), actorOf(req).userId);
      ok(res, { ok: true }, 'Not sent');
    }),
  );

  // ── the team's side: status, assignment, notes, links ────────────────────

  router.patch(
    '/threads/:id',
    read,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(ThreadUpdate, req.body);
      await threadAccount(req, id);
      await updateThread(db(), id, body, ctx(req));
      ok(res, { ok: true }, 'Saved');
    }),
  );

  router.get(
    '/assignees',
    read,
    h(async (_req, res) => {
      ok(res, { people: toSnake(await assignees(db())) });
    }),
  );

  router.post(
    '/threads/:id/notes',
    read,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ body: z.string().max(5000) }), req.body);
      await threadAccount(req, id);
      await addNote(db(), id, body.body, ctx(req));
      ok(res, { notes: toSnake(await notesOf(db(), id)) }, 'Note added', 201);
    }),
  );

  /** Links a conversation to an enquiry ("booking", or "lead" as the phone says) or a quotation, by id or code. */
  router.post(
    '/threads/:id/links',
    need('mail.view', 'bookings.view'),
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ entityType: z.enum(LINK_INPUT_TYPES), entity: z.string().trim().min(1).max(200) }), req.body);
      const type = entityTypeOf(body.entityType);
      if (type === 'quotation' && !hasRolePermission(req.user!.role, 'quotations.view')) throw forbidden("Your account can't see quotations.");
      await threadAccount(req, id);
      const entityId = await resolveEntity(db(), type, body.entity);
      await linkThread(db(), id, type, entityId, ctx(req));
      ok(res, { links: toSnake(await describeLinks(db(), [id])) }, 'Linked');
    }),
  );

  router.delete(
    '/threads/:id/links/:link_id',
    need('mail.view', 'bookings.view'),
    h(async (req, res) => {
      const id = idOf(req);
      const linkId = idOf(req, 'link_id');
      await threadAccount(req, id);
      await unlinkThread(db(), id, linkId, ctx(req));
      ok(res, { links: toSnake(await describeLinks(db(), [id])) }, 'Unlinked');
    }),
  );

  /** A booking enquiry from the conversation, with only what the person confirmed. 409 open_lead_exists names the open one. */
  router.post(
    '/threads/:id/lead',
    need('mail.view', 'bookings.update'),
    limit(20, 10),
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(LeadFromEmailInput, req.body);
      await threadAccount(req, id);
      const r = await createLeadFromThread(db(), id, body, ctx(req));
      try {
        deps.afterEnquiryCreated?.(r.leadId);
      } catch {
        // CRM and Connect sync are best effort; the enquiry is stored.
      }
      ok(res, { reference: r.reference, lead_id: r.leadId }, 'Enquiry created', 201);
    }),
  );

  /** For the booking page and the phone's booking screen: the booking_requests id as lead_id. */
  router.get(
    '/linked',
    need('bookings.view'),
    h(async (req, res) => {
      const { leadId } = parseSnake(z.object({ leadId: Id }), req.query);
      const actor = actorOf(req);
      if (!actor.permissions.has('mail.view')) return ok(res, { threads: [], can_read: false });
      return ok(res, { threads: toSnake(await threadsForLead(db(), await ids(req), leadId)), can_read: true });
    }),
  );

  // ── templates (edited by managers) ──────────────────────────────────────

  router.get(
    '/templates',
    read,
    h(async (_req, res) => {
      ok(res, { templates: toSnake(await listTemplates(db())), placeholders: PLACEHOLDERS });
    }),
  );

  router.post(
    '/templates',
    manage,
    h(async (req, res) => {
      const body = parseSnake(TemplateInput, req.body);
      ok(res, { id: await saveTemplate(db(), null, body, ctx(req)) }, 'Template saved', 201);
    }),
  );

  router.put(
    '/templates/:id',
    manage,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(TemplateInput, req.body);
      ok(res, { id: await saveTemplate(db(), id, body, ctx(req)) }, 'Template saved');
    }),
  );

  router.delete(
    '/templates/:id',
    manage,
    h(async (req, res) => {
      await deleteTemplate(db(), idOf(req), ctx(req));
      ok(res, { removed: true }, 'Template removed');
    }),
  );

  router.post(
    '/templates/:id/render',
    send,
    h(async (req, res) => {
      const id = idOf(req);
      const body = parseSnake(z.object({ accountId: Id, threadId: Id.nullable().optional() }), req.body);
      await requireAccount(db(), actorOf(req), body.accountId, 'send');
      if (body.threadId) await threadAccount(req, body.threadId);
      const r = await renderTemplate(db(), id, { threadId: body.threadId, accountId: body.accountId, userName: actorOf(req).fullName, now: clock.now() });
      ok(res, toSnake(r));
    }),
  );

  router.use(mailErrorHandler);
  return router;
}

const hasRolePermission = (role: string, p: string) => hasPermission(role, p as PermissionKey);

/**
 * Errors in the envelope the CMS and the app read: errors[0].code is stable,
 * details follow in snake_case. Validation names the snake_case field. An
 * unexpected error is logged without the request body and answered plainly.
 */
export function mailErrorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) return next(err);
  if (err instanceof MailError) {
    const details = isPlain(err.details) ? (toSnake(err.details) as Record<string, unknown>) : {};
    res.status(err.status).json({ success: false, message: err.message, errors: [{ ...details, code: err.code }] });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(422).json({
      success: false,
      message: err.issues[0]?.message && err.issues.length === 1 ? err.issues[0].message : 'Check the highlighted fields.',
      errors: err.issues.map((i) => ({ code: 'invalid', field: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({
      success: false,
      message: tooBig ? 'That file is over 15 MB.' : 'The file could not be read.',
      errors: [{ code: tooBig ? 'file_too_large' : 'bad_upload' }],
    });
    return;
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ success: false, message: 'That file is over 15 MB.', errors: [{ code: 'file_too_large' }] });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, message: 'The request body is not valid JSON.', errors: [{ code: 'bad_json' }] });
    return;
  }
  // AppError and anything else: the app-wide handler decides (500s are logged there without secrets).
  next(err);
}
