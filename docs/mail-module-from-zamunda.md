# Business mailboxes in the CMS and the Makutano Sites app: porting the Zamunda mail module to Amani

How the mail module was built for Zamunda (tanzaniasafari.tours, live 8 Dec 2026), and how to build
the same thing in this repo. Written 9 Dec 2026 for the Claude session that implements it here.
Read all of it before writing code.

**What it is:** the business's existing mailboxes (info@, bookings@ …) are read, answered and filed from
the CMS, and from the Makutano Sites phone app. The mailbox keeps living at its email host (Namecheap
Private Email, Google, Microsoft, cPanel…). The CMS connects with the mailbox's own IMAP/SMTP settings,
keeps a synchronised copy, and writes every change back. Nothing about the hosting, MX records or mail
history changes.

**The reference implementation is on this machine.** Read the Zamunda code instead of guessing:

| What | Where |
|---|---|
| Zamunda repo | `~/Desktop/zamunda` (branch `zamunda-theme`) |
| Mail commit (CMS, engine, sync) | `10fb249` "Mail: the business mailboxes in the admin, over IMAP and SMTP" (38 files, ~8,400 lines) |
| Phone-app mail commit | `78ea115` "Mail in the Makutano Sites phone app" |
| Phone contract (field by field) | `~/Desktop/zamunda/docs/mail-phone-app.md`. **Read all of it.** |
| The phone app (Flutter) | `~/Desktop/pastatrade/makutano-site-app`: `lib/core/mail*.dart`, `lib/screens/mail_*.dart`, `lib/core/site_api.dart` |
| Makutano Connect (push) | `~/Desktop/pastatrade/makutano-connect`, commit `df5231c` "Let the Makutano Sites app hear about new email" |

Zamunda is Fastify + postgres.js; Amani is Express + Supabase JS. **Port the design and the logic,
not the plumbing.** Section 12 lists every difference you have to handle.

---

## 0. Ground rules (from the owner, keep them)

- **No AI on email.** No summaries, suggested replies, classification or any LLM call on mail content.
  Mail must never reach the AI advisor's tools, embeddings (`cms_embeddings`) or nightly jobs.
- **Passwords never leave the server.** No API response, log line, audit entry, push or error message
  carries a mailbox password or any part of it. A password goes in once through the CMS form and is
  sealed before it touches the database.
- **The host stays the source of truth.** The database is a copy plus what only the CMS knows (links,
  notes, assignment, the outbox). Removing a mailbox in the CMS deletes the copy, never mail on the server.
- **Mailbox setup stays in the CMS.** The phone reads, answers and files; it never sees server settings.
- **No real recipients in tests.** Never send test mail to real customers. Never change the real mailbox's
  contents without the owner's OK. Test against the in-memory fake mail server (section 10).
- **Don't type, set or print passwords.** The owner types the mailbox password into the CMS form.
- **Deploys and production migrations only on the owner's explicit approval.** Back up first.
- **No secrets in chat.** Never print `.env` values, keys or tokens.
- **Commit only your own files.** The Sites-app push work in this repo (`devices.controller.ts`,
  `devices.routes.ts`, `devices.schema.ts`, `site-app-push.service.ts` and its test, changes in
  `makutano-connect.service.ts`) was uncommitted on 9 Dec 2026. It belongs to other work: build on it,
  don't overwrite or commit it unless the owner says so.

---

## 1. What the finished feature does

**CMS (Admin → Mail):**
- A unified inbox across every mailbox the person may use, plus per-mailbox folders (Inbox, Sent,
  Drafts, Archive, Junk, Trash and custom folders).
- Conversations threaded by email headers. Read, reply, reply all, forward, drafts, attachments, a
  signature per mailbox, templates with placeholders, and address autocomplete.
- Search (words, sender, attachment name, has attachments, unread/flagged).
- Bulk actions: archive, trash, junk, move, flag, read/unread. Delete for good only from Trash.
- Team workflow: assign to a person, status (open / waiting / done), internal notes that never leave the CMS.
- Links from a conversation to a booking or quotation, chosen by a person (never automatic), plus
  "make a booking enquiry from this email".
- The booking page lists the conversations linked to it.
- **Mailboxes page** (managers only): add a mailbox with its IMAP/SMTP settings, **Test connection** before
  saving, choose how far back to read (30 days, 90 days, 12 months, everything), pause, remove, make default,
  and choose **who can use it** (read only, or read and send).

**Two-way sync:** reading, flagging, moving or deleting in the CMS reaches the server within seconds,
and changes made in webmail or on a phone come back. New mail arrives within seconds through IMAP IDLE.

**Phone app:** the Sites app shows a **Mail** tab when `GET /api/mail/overview` succeeds with at least one
mailbox, and hides it on 403/404. It reads, replies, forwards, files and attaches. New mail sends a push
notification through Makutano Connect: sender and subject only, never the text.

---

## 2. Architecture

```
 CMS (SvelteKit, apps/frontend/src/routes/admin/mail)      Makutano Sites app (Flutter)
                 │                                                  │
                 └──────────────► /api/mail/* (Express) ◄───────────┘
                                       │  every call: who is this, which mailboxes may they use
                                       ▼
            ┌──────────────── mail core (pure functions over the DB) ────────────────┐
            │ accounts · read · actions · outbox · links · sanitize · mime · secrets │
            └───────────────┬───────────────────────────────────────┬───────────────┘
                            │                                       │
                  Postgres copy (14 mail_* tables)       MailProvider adapter (interface)
                            ▲                              │ IMAP: imapflow, SMTP: nodemailer
                            │                              │ fake: in-memory server (tests, dev)
              mail worker (in the API process)             ▼
              · outbox delivery                    the mailbox at its host
              · sync per account (lease)           (e.g. mail.privateemail.com)
              · actions written back
              · IMAP IDLE per inbox ──► new mail ──► Makutano Connect /site-app/push ──► phones
```

Three rules hold the design together:

1. **Everything goes through one adapter interface** (`MailProvider`). The sync engine, outbox and
   actions never import imapflow or nodemailer, so tests run against an in-memory server, and a Gmail API
   or Microsoft Graph (OAuth) adapter can come later without touching the engine.
2. **The local copy changes first, and the server follows through a queue.** The screen answers
   immediately; the worker writes the change back in order, with retries.
3. **Access is decided on every call.** Every function takes the list of mailbox ids the caller may see,
   built from the session each time. An id sent by the browser or phone is never trusted on its own.

---

## 3. Zamunda file map (read these before porting)

All paths are under `~/Desktop/zamunda`. The core files carry long header comments explaining every
decision; read them.

| File | Lines | What it does | Amani note |
|---|---|---|---|
| `db/migrations/20261208000200_mailboxes.sql` | 362 | Permissions, 14 tables, search trigger, RLS lock-down | Rewrite idempotent, FKs to `admin_users` (section 4) |
| `apps/api/src/core/mail/provider.ts` | 169 | The adapter interface and its types | Copy as is |
| `apps/api/src/infra/mail/imap-provider.ts` | 434 | IMAP (imapflow) + SMTP (nodemailer); safe connect; plain-words errors | Copy; check nodemailer version (section 12) |
| `apps/api/src/infra/mail/fake-provider.ts` | 360 | In-memory IMAP-like server for tests and dev | Copy as is |
| `apps/api/src/core/mail/secrets.ts` | 76 | AES-256-GCM sealing of passwords, bound to the account id | Copy (section 5) |
| `apps/api/src/core/mail/hosts.ts` | 89 | Server-name and port checks (no internal network) | Copy as is |
| `apps/api/src/core/mail/accounts.ts` | 388 | Mailbox CRUD, test settings, members, `accessibleAccounts()` | Port to pg + Amani roles |
| `apps/api/src/core/mail/sync.ts` | 461 | Sync one account: folders, new mail, backfill, expunges, flags, threading | Port to pg (transactions) |
| `apps/api/src/core/mail/worker.ts` | 224 | Leases, polling, backoff, IDLE, outbox delivery loop | Port; start from `server.ts` |
| `apps/api/src/core/mail/actions.ts` | 299 | Local change + queued write-back | Port to pg |
| `apps/api/src/core/mail/outbox.ts` | 427 | Drafts, queue, send once, save to Sent | Port to pg |
| `apps/api/src/core/mail/read.ts` | 316 | Folder list, thread list (cursor, search), one thread, attachment | Port to pg |
| `apps/api/src/core/mail/sanitize.ts` | 172 | HTML allow-list, parked remote images, cid: pictures | Copy; check the HTML parser it imports |
| `apps/api/src/core/mail/mime.ts` | 72 | Body parts, message key, subjects, references, quotes | Copy as is |
| `apps/api/src/core/mail/links.ts` | 325 | Links to business records, suggestions, enquiry from email, templates | Port to `booking_requests` / `quotations` |
| `apps/api/src/routes/admin/mail.ts` | 498 | CMS API routes | Merge with the phone routes into one Express router |
| `apps/api/src/routes/site-app-mail.ts` | ~400 | Phone API routes (snake_case, `{success,message,data}`) | **The contract Amani must match** |
| `apps/api/src/core/site-app-push.ts` | | `pushTopicsFor`, `mailAudience`, `pushNewMail` | Merge into `services/site-app-push.service.ts` |
| `apps/web/src/routes/(app)/admin/mail/**` | | Inbox page, Mailboxes page, `api/[...path]` proxy | Rebuild in Amani's shadcn-svelte admin |
| `apps/web/src/lib/components/mail/*` | | `ThreadPane`, `Composer`, `AddressField`, `MailFrame` (sandboxed iframe), `LeadMail` | Port the behaviour, restyle |
| `apps/api/test/mail.test.ts`, `mail-units.test.ts` | 640 | The behaviours that must hold (section 10) | Port to `tsx --test` |

---

## 4. Data model

The tables, in order. Column lists are in the Zamunda migration; port them faithfully.

| Table | Purpose | Key decisions |
|---|---|---|
| `mail_accounts` | One row per mailbox | `secret` holds the **sealed** password only. Server settings, `sync_window` (`30d`/`90d`/`365d`/`all`) + `sync_since`, `status` (`pending`/`connected`/`error`/`paused`), `last_error(_at)`, `next_sync_at`, `sync_lease_until`, `failures`, `is_default` (unique partial index), `signature_text`, `capabilities`. Unique `email_address` (lower-case, checked). |
| `mail_account_members` | Who may use a mailbox | `(account_id, user_id)` PK, `can_send`. Managers see every mailbox; everyone else only where they are a member. |
| `mail_folders` | Remote folders | `path`, `special_use` (inbox/sent/drafts/archive/junk/trash/all/flagged), `uid_validity`, `uid_next`, `highest_modseq`, `last_uid` (new-mail cursor), `backfill_uid` + `backfill_done` (history cursor), counts, `removed_at`. |
| `mail_threads` | Conversations | subject, snippet, participants, counts, flagged, has_attachments, `last_message_at`, team `status` (open/pending/closed) and `assigned_user_id`. |
| `mail_messages` | **One row per message per account, whatever folders it is in** | Identity is `message_key` = the Message-ID header (or a stable hash for mail without one, `synthetic_key`). `in_reply_to`, `references_ids` (GIN index) for threading. Addresses as jsonb lists. `body_text`, sanitised `body_html`, `outbound`, `auto_generated`, and a weighted `tsvector` kept by a trigger (subject A; people + attachment names B; body C). |
| `mail_locations` | Where a message is on the server | `(folder_id, uid)` unique, flags (seen/flagged/answered/draft/deleted), `modseq`, `pending_until` (a local change not yet written back). |
| `mail_attachments` | Attachment metadata (+ small inline bytes) | `part`, filename, type, size, `content_id`, `inline`. Big files are fetched from the server when opened, not stored. |
| `mail_actions` | Queue of changes to write back | `kind` (flags/move/expunge/append/remove_draft), `payload`, `status`, `attempts`, `next_attempt_at`, `error`. |
| `mail_uploads` | Files attached while writing | Per user, cleaned up after a while. |
| `mail_outbox` | Drafts and messages on their way | `idempotency_key` **unique**, `rfc_message_id` **unique and fixed at queue time**, `mode` (new/reply/reply_all/forward), `status` (draft/queued/sending/sent/failed/cancelled), `lease_until`, `smtp_response`, draft copy on server (`draft_folder_id`, `draft_uid`), `saved_to_sent`. |
| `mail_links` | Conversation ↔ business record | `entity_type` + `entity_id`, unique per thread. |
| `mail_notes` | Internal notes | Never sent, never on the mail server. |
| `mail_templates` | Reply templates | Fixed placeholder list (section 8). |
| `mail_contacts` | Address book for autocomplete | Learned from mail seen. |

**Indexes worth copying exactly:** threads by `(account_id, last_message_at desc)`; messages by
`(thread_id, received_at)`, `(account_id, rfc_message_id)`, `(account_id, in_reply_to)`, GIN on
`references_ids` and `search`; outbox due index `where status = 'queued'`; actions pending index;
accounts due index `where status <> 'paused'`.

**Supabase lock-down (important here, Amani is on Supabase):** enable RLS and revoke everything from
`anon` and `authenticated` on all 14 tables (end of the Zamunda migration). The API is the only reader.
Without this, Supabase's public REST surface could expose mail.

**Amani migration conventions:** a dated file `database/migrations/2026-12-xx-mailboxes.sql`, **idempotent**
(`create table if not exists`, `create index if not exists`, `on conflict do nothing`), applied through
the Supabase SQL editor or `npm run db:pipeline`. Foreign keys to people go to `public.admin_users(id)`
(Zamunda uses `users`). Take a backup before applying in production.

---

## 5. Credentials and network safety

**Sealing passwords** (`core/mail/secrets.ts`):
- AES-256-GCM. Stored format: `v1.<key id>.<iv>.<tag>.<ciphertext>` (base64url parts).
- **The account id is the additional authenticated data**, so a sealed password copied to another row
  fails to open instead of becoming a working login.
- The key id (first 8 hex characters of the key's SHA-256) records which key sealed it.
  `MAIL_SECRET_KEY_PREVIOUS` still opens older rows after a key change, and the code reports that the
  row needs sealing again.
- Without a key, mailboxes cannot be added. It fails loudly; there is no unencrypted fallback.
- The plain password exists only in memory, for one connection.
- Responses use a `PublicAccount` shape that has no secret field at all.
- The edit form's password box is "leave empty to keep".
- Audit entries never include the secret.

Amani already has `utils/secret-box.ts` (AES-256-GCM, `CREDENTIALS_ENCRYPTION_KEY`, used for the
WhatsApp token). It has no account binding and no key rotation. **Recommended: port Zamunda's
`secrets.ts` with its own `MAIL_SECRET_KEY`.** Ask the owner before reusing the WhatsApp key instead.

**Server names and ports** (`core/mail/hosts.ts`, used by `imap-provider.ts`):
- The host must be a DNS name, never an IP literal, so TLS is always checked against a name.
- Every address the name resolves to must be public: no loopback, private, link-local, cloud metadata
  or reserved ranges.
- The connection goes to **the address that was checked**, with the name as the TLS server name, so a
  second DNS answer cannot redirect it.
- Ports: the mail ports (25, 143, 465, 587, 993, 2525) or unprivileged ones. Never 22, 80, 5432 or other
  ports below 1024.

**TLS:** TLS from the first byte (993/465), or STARTTLS that must succeed (143/587); a server that
drops STARTTLS is refused. TLS 1.2 or newer, certificates always verified, no option to skip.

**Logs:** both libraries' loggers are off, so no command, password or message text reaches a log.

**Errors in plain words** (`describeConnectError`): "The incoming server refused the username or
password. Check both; if the mailbox uses two-step sign-in, create an app password for it.", "Couldn't
reach the server", "The certificate doesn't match", and so on. These show on the Mailboxes page and in
the Test connection result, separately for receiving (IMAP) and sending (SMTP).

**Rate limits** on the mail routes: test settings 12 / 10 min, create 20 / h, update 30 / h, remove
10 / h, sync now 20 / 10 min, send 30 / 5 min, uploads 60 / 10 min, attachments 60 / min.

---

## 6. The adapter interface (`core/mail/provider.ts`)

```ts
interface MailProvider {
  connect(c: MailConnection): Promise<MailSession>;          // one authenticated IMAP session
  testIncoming(c: MailConnection): Promise<{ capabilities: string[]; folders: number }>;
  testOutgoing(c: MailConnection): Promise<void>;
  send(c: MailConnection, envelope: { from: string; to: string[] }, raw: Buffer): Promise<SendResult>;
  // IMAP IDLE on one folder (the inbox); returns a stop function. Optional: without it the worker only polls.
  watch?(c: MailConnection, path: string, onChange: () => void, onClose: (err: Error | null) => void): Promise<() => Promise<void>>;
}
interface MailSession {
  listFolders(); openFolder(path);                            // FolderState: uidValidity, uidNext, highestModseq, exists
  searchUids(path, { since?, uids?, header? }); fetchMessages(path, uids);
  fetchFlags(path, uids, changedSince?);                      // CONDSTORE when the server has it
  download(path, uid, part, maxBytes);                        // an attachment, when opened
  addFlags(path, uids, flags); removeFlags(path, uids, flags);
  move(path, uids, destination);                              // returns the UID map when the server gives one
  expunge(path, uids); append(path, raw, flags, date?);       // Sent and Drafts copies
  close();
}
```

`MailConnection` (host, port, security, username, password, address) is built in memory per
connection from the sealed row (`connectionFor()`), and never stored or logged.

---

## 7. The engine

### 7.1 Sync of one account (`core/mail/sync.ts`)

Per folder, on each pass:
1. **UIDVALIDITY changed:** every UID held for the folder is void. Drop its locations and read the
   folder again. Messages still present elsewhere survive and come back by Message-ID, never twice.
2. **New mail:** UIDs above `last_uid`, oldest first, in batches (`NEW_BATCH = 40`). Save `last_uid`
   after each batch so an interrupted pass resumes where it stopped.
3. **Backfill** (history inside the sync window): newest first, a batch per pass, down to the window's
   first day (`backfill_uid`, `backfill_done`). At most `PER_FOLDER_PASS = 400` messages per folder
   per pass.
4. **Expunges:** UIDs we hold that the server no longer has are dropped.
5. **Flags:** with CONDSTORE, only what changed since `highest_modseq`; otherwise all flags of the UIDs
   we hold. A location with `pending_until` in the future (a CMS change not yet written back) is left
   alone until its action has run.

Folder order: Inbox, Sent, Drafts, Archive first, everything else after. Virtual folders (Gmail's All
Mail) are skipped.

**No duplicates:** one row per account per Message-ID; each (folder, UID) it occupies is a location.
Re-running a pass, or seeing the same message in two folders, adds no row.

**Threading uses headers only, never the subject:** Message-ID, In-Reply-To and References. A message
joins the thread of any message it refers to, that refers to it, or that shares a reference with it.
Threads that turn out to be one (a reply arrived before its parent) are merged.

**Push for new mail** (section 9) fires only for mail new to an inbox **already read once**: never on
a first read, backfill or a UIDVALIDITY reset (so connecting a mailbox doesn't push its history), never
for the mailbox's own sent mail, automatic mail (`auto_generated`: bulk/auto-submitted headers), junk,
or mail already read elsewhere.

Each message stored: sanitised HTML + text, snippet without quoted replies, addresses, attachment
metadata, contacts learned, thread counters refreshed, folder counts refreshed.

### 7.2 The worker (`core/mail/worker.ts`)

It runs **inside the API process**; production has no separate worker.
- **Every pass (every 60 s), in this order:**
  1. Send what is due in the outbox.
  2. Sync each account whose `next_sync_at` has come.
  3. Run each account's pending actions first, in the same session.
- **Claiming:** each account is claimed with a lease: `select … for update skip locked`, then
  `sync_lease_until = now() + lease`. Two processes never sync the same account, and a crashed pass is
  picked up again when its lease runs out. **This needs a real Postgres connection with transactions**
  (section 12).
- **After success:** the next sync is due in 2 minutes, or 10 minutes while IDLE watches the inbox.
  It comes sooner when more mail is waiting (backfill not finished).
- **After a failure:**
  - The error is kept on the account for the admin.
  - Retries back off: 1, 2, 5, 15, 30, 60 minutes.
  - A wrong password does not retry. It waits until someone fixes the settings.
- **IMAP IDLE:**
  - Keep one connection per connected account, on its inbox.
  - New, removed or changed mail triggers a sync of that account (`kick`).
  - If IDLE drops, reconnect with growing gaps; the poll carries on meanwhile.
- **Lifecycle:**
  - `start(60_000, { idle: true })` and `kick()` run at startup.
  - `idle()` runs at shutdown, so a pass is never cut in half.
  - `MAIL_SYNC=off` stops all of it in this process; "Sync now" in the CMS still works.

### 7.3 Changes written back (`core/mail/actions.ts`)

Read/unread, flag, move (archive/junk/trash/custom), delete for good (only from Trash), and draft
appends/removals:
1. Change the local copy at once, so the screen answers immediately.
2. Set `pending_until` on the affected locations.
3. Queue a row in `mail_actions`.

The worker runs each account's queue first thing in its pass, in order. Failed writes retry after
15 s, 1, 5, 15, 60 and 180 minutes. After the last try the action is marked failed, and the server's
state wins again at the next read.

### 7.4 Sending (`core/mail/outbox.ts`)

| Status | Meaning |
|---|---|
| `queued` | Waiting to be sent (also after a temporary refusal, with a gap: 1, 5, 20, 60 minutes) |
| `sending` | Claimed by one process under a 10-minute lease |
| `sent` | **Only after the SMTP server answered 250 to the message** |
| `failed` | Refused, or cut off part-way. Then it may or may not have gone, so it is **never retried by itself**. A person retries with `confirmMaybeSent: true`. |
| `draft`, `cancelled` | As named |

How sending works:
- **Never twice.** The browser or phone creates one `idempotency_key` per compose screen and sends it
  with every attempt. A double click, a resubmitted form or a retried request finds the existing row.
- **The Message-ID is fixed when the message is queued,** so the copy saved to Sent and the reply
  threading always match what was sent.
- **Reply headers:**
  - In-Reply-To is the parent's Message-ID.
  - References is the parent's chain plus the parent, at most 20 ids, keeping the root.
  - Bcc never appears in the headers.
  - The original is marked answered.
- **Copy to Sent:**
  - APPEND to the Sent folder, unless the server already saves sent mail itself (`saved_to_sent`).
  - The new copy is recognised by its Message-ID, so it never shows twice.
- **Drafts:**
  - Saving a draft APPENDs one copy to the Drafts folder and removes the previous copy.
  - Sending a draft removes the draft from the server.
- **Limits:**
  - Attachments total 20 MB (phone uploads: 15 MB each).
  - Blocked extensions: exe, bat, cmd, com, scr, pif, msi, vbs, vbe, js, jse, wsf, wsh, ps1, jar, hta,
    cpl, reg and lnk.
  - `mail_uploads` rows are cleaned up after a while.
- **Signature:** the mailbox's `signature_text` is stored on the account. The composer puts it under
  the new text, with the quoted message under the signature. A saved draft keeps its text as it is.
- **After a crash:** `failInterrupted()` marks rows still in `sending` whose lease has run out as
  failed, with "may or may not have been delivered, check the Sent folder before sending it again".

### 7.5 Email HTML is someone else's code (`core/mail/sanitize.ts`)

Sanitise when storing **and** again when serving (allow-list):
- **Removed:** scripts, event handlers, forms, frames, objects, SVG, `<style>`, `<link>`, `<meta>`,
  `<base>`.
- **Links:** only http(s), mailto and tel. They open in a new tab with `noopener noreferrer`.
- **Inline styles:** layout and colour only. Never `url()`, `expression()` or imports.
- **Remote images are parked** (`src` → `data-zm-src`). They are restored only when the reader asks to
  see them, so senders can't track opens.
- `cid:` pictures come from the message itself.

The CMS also shows the result in a **sandboxed iframe with a strict CSP** (`MailFrame.svelte`), which is
a second, independent wall. The phone shows sanitised HTML in a web view with JavaScript off.

---

## 8. Access, business links and templates

**Permissions.** Zamunda adds `mail.read`, `mail.send` and `mail.manage`. In Amani, follow the
`module.action` style: add **`mail.view`, `mail.send`, `mail.manage`** to `permissions` in
`apps/backend/src/config/permissions.ts`, so they become a module on the Roles page. Seed them in the
migration into `role_permissions` for the built-in roles. `admin_roles` + `role_permissions` are the
truth since the 2026-12-09 migration.

| Permission | Who gets it (proposal, confirm with the owner) | What it allows |
|---|---|---|
| `mail.view` | super_admin, admin, booking_manager (Reservations), guest_support | Read the mailboxes they are members of; file, flag, assign, note |
| `mail.send` | super_admin, admin, booking_manager, guest_support | Send, reply and forward from mailboxes where they are a member **with can_send** |
| `mail.manage` | super_admin, admin | Add, change and remove mailboxes; choose members; sees every mailbox |

**Membership.** A role permission alone is not enough. A person reads a mailbox only if they hold
`mail.manage`, or hold `mail.view` **and** are a member of that mailbox. Sending also needs `mail.send`
and the member's `can_send`.
- `accessibleAccounts(actor)` builds the list on every request.
- Every read function filters by it.
- Every id from the client is checked against it (`requireAccount(…, 'read' | 'send')`).
- There are no exceptions for "admin pages".

**Links to business records** (`core/mail/links.ts`). No guessing:
- **Links are made by a person,** never automatically. In Amani the entity types are `booking`
  (`booking_requests`) and `quotation` (`quotations`). Check how the CMS and app refer to them
  (reference or id) before choosing what the link stores.
- **Suggestions** are records whose email address is exactly one of the conversation's addresses.
- **"Make a booking enquiry from this email"** pre-fills only the sender's name, address and message,
  as the person confirmed them. If the address already has an open enquiry it returns **409
  `open_lead_exists`**, and the person chooses "link to it" or "make a second" (`allow_second`).
- **Templates** use a fixed placeholder list (Zamunda: `customer_name`, `first_name`, `lead_reference`,
  `my_name`, `mailbox_name`, `company_name` …). A placeholder that can't be filled stays visible
  instead of an invented value.

**Audit.** Record mailbox added, changed, removed, paused, made default and members changed in
`audit_logs`, without the secret.

---

## 9. The phone app and Makutano Connect

### 9.1 The API the app calls

The Sites app already has the mail screens. It calls these paths on the site's own origin, with the
same bearer token as the rest of the app, and expects Amani's usual envelope
`{ success, message, data }` with **snake_case** fields:

```
GET    /api/mail/overview                    accounts, folders (id, account_id, name, special_use, total, unread), outbox counts
POST   /api/mail/accounts/:id/sync
GET    /api/mail/threads                     unified or per account/folder, search, cursor paging
GET    /api/mail/threads/:id                 messages with safe HTML, attachments, notes, links
PATCH  /api/mail/threads/:id                 status, assignee
POST   /api/mail/actions                     read/unread, flag, archive, junk, trash, move, delete
GET    /api/mail/attachments/:id
GET    /api/mail/contacts?q=
POST   /api/mail/uploads                     multipart; 15 MB; blocked extensions
POST   /api/mail/send                        idempotency_key per compose screen
POST   /api/mail/drafts      DELETE /api/mail/drafts/:id
GET    /api/mail/outbox      POST /api/mail/outbox/:id/retry      POST /api/mail/outbox/:id/cancel
GET    /api/mail/assignees
POST   /api/mail/threads/:id/notes
POST   /api/mail/threads/:id/links           DELETE /api/mail/threads/:id/links/:link_id
POST   /api/mail/threads/:id/lead            409 open_lead_exists → "link to it" / "make a second"
GET    /api/mail/linked?lead_id=             for the booking screen; can_read:false + [] without mail.view
GET    /api/mail/templates   POST /api/mail/templates/:id/render
```

**The exact fields, errors and behaviours are in `~/Desktop/zamunda/docs/mail-phone-app.md` (sections
3 to 6) and in `apps/api/src/routes/site-app-mail.ts`. Match them field for field.** The Flutter
parser in `lib/core/mail.dart` is the final check: when unsure, read what the app reads.

Rules the phone relies on:
- **The Mail tab** appears only when `/mail/overview` succeeds with at least one mailbox. A 403 or 404
  hides it. That is how roles without mail stay clean, and why the app's role hints
  (`lib/core/permissions.dart`) need no change.
- **No server settings to the phone:** no server name, username or password in any phone response.
- **The booking id:** the app's "booking" id is what `/api/bookings` returns. `GET /mail/linked`
  accepts it as `lead_id`.

**In Amani, build one Express router at `/api/mail`** that serves both the CMS and the phone, in the
phone's snake_case shape. Zamunda needed two route files (camelCase CMS and snake_case app) only
because its CMS API predates the app. Add the CMS-only routes to the same router behind `mail.manage`:
`accounts/setup` (provider presets), `accounts/test`, create, update, delete, `default`, `state`
(pause), `members`, and template create/update/delete.

### 9.2 Push notifications through Makutano Connect

Connect already accepts the `mail` topic (Connect commit `df5231c`). This repo's uncommitted push
work registers devices (`POST /api/devices` → Connect `/site-app/devices`) with
`pushTopicsFor(user.role)`, and `SiteAppTopic` is `'enquiries' | 'quotes' | 'chats'`. To add mail:

1. Add `'mail'` to `SiteAppTopic` in `services/makutano-connect.service.ts`.
2. `pushTopicsFor(role)` includes `'mail'` when the role has `mail.view`.
3. **Fallback:** if Connect answers 422 to a device list containing `mail` (an older Connect),
   register again without it, so the phone still hears about everything else. See Zamunda
   `routes/site-app.ts` `POST /devices`.
4. `pushNewMail(account, newMail[])`, called by the sync after storing new inbox mail (section 7.1):
   - **Audience, decided at send time:** active staff who hold `mail.manage`, or are members of that
     mailbox and hold `mail.view` (Zamunda `mailAudience`).
   - **Up to 5 new messages:**
     - One push each.
     - Title: the sender. Body: the subject only, **never the text**.
     - Target: `{ type: 'mail_thread', id: <thread id> }`, tag `mail-thread-<thread id>`.
   - **More than 5:** one push, "N new emails". Body: the mailbox address. Target:
     `{ type: 'mail_inbox', id: <account id> }`, tag `mail-inbox-<account id>`.
   - **Idempotency key per push,** e.g. `amani-push-mail-<message id>` (batch:
     `…-batch-<newest id>-<count>`).
   - **Best effort:** log and return, never throw. The mail is already stored.

---

## 10. Tests (port these behaviours; all run against the fake server)

Run with `tsx --test` like the rest of this repo. Use the fake provider (`infra/mail/fake-provider.ts`),
an in-memory server with IMAP's rules (UIDs, UIDVALIDITY, flags with mod-sequences, MOVE with a UID
map, APPEND, EXPUNGE). It never opens a socket.

Unit:
- Seals and opens; the stored text never contains the password.
- A sealed password copied to another account doesn't open.
- Tampered text and a wrong key are refused; the previous key opens after a change and asks for
  re-sealing; no keys means no mailboxes.
- Public names are accepted. IP literals, private names, odd ports and names resolving to internal
  addresses are refused.
- The sanitiser drops scripts, event handlers, forms, frames and javascript: links. It parks remote
  images, strips `url()`/`expression()`, fills cid: pictures, and never lets a data: URI script
  through.
- HTML becomes readable text; the Message-ID is the key, and mail without one gets a stable hash.
- Reply References keep the root when cut to 20. Subjects are prefixed once and stripped only for
  display. Text and HTML bodies are told apart from attachments.

Integration (Zamunda `test/mail.test.ts`):
- Test settings says plainly when the password is wrong. IPs and internal names are refused.
- A mailbox is added with the password sealed, never returned and never in the audit log.
- Folders and mail inside the window are read, threaded by headers only.
- A thread shows safe HTML, remote pictures held back, and the attachment from the server.
- Nothing is stored twice: a second sync, or one message in two folders.
- A reply arriving before its parent is threaded; siblings join; threads merge when the link appears.
- A folder whose UIDVALIDITY changed is re-read without duplicates.
- Read in the CMS, then on the server; a flag set on the server comes back.
- A CMS change survives while the server still shows the old state, until it's written.
- Archive happens on the server; a message deleted on the server leaves the CMS; delete for good only
  from Trash.
- Replies:
  - "Sent" only once the server has accepted the message.
  - Reply headers are correct and Bcc is kept out of them.
  - A copy is saved in Sent and the original is marked answered.
- Failures and drafts:
  - A refusal is retried.
  - A message cut off part-way is never resent by itself.
  - One server copy of a draft is kept as it's saved again, and removed when the draft is sent.
- Search by words, sender, attachment name, attachments and state.
- Access:
  - Roles without mail see nothing.
  - A mailbox shows only to its members.
  - Sending is allowed only to members who may send.
  - Only managers see mailbox settings.
- An enquiry made from a conversation holds only what the person entered and shows the email on the
  booking. The customer and their open enquiry are suggested by exact address; a second open enquiry
  is refused unless asked for.
- Phone: every `/api/mail/*` route answers in the phone's shape. 403 without `mail.view`; 403 on send
  without `can_send`. `linked` returns `can_read: false` without mail.
- Push: none on first sync or backfill, none for own or auto mail, the batch push above 5, the topic
  only with `mail.view`.

**Local development:** with `MAIL_DEV_FAKE=true` and `NODE_ENV=development`, a mailbox whose servers are
named `*.fake-mail.test` is answered by the fake server, seeded with sample mail (`seedDevMailbox`).
Every other host goes to real IMAP/SMTP. This lets you click through the whole CMS and the phone app
without a real mailbox.

---

## 11. The CMS screens (Amani: SvelteKit + shadcn-svelte + bits-ui + Tailwind)

Follow the look of the existing admin pages (`admin/messages`, `admin/ai-conversations`) and add
**Mail** to the admin navigation, shown only with `mail.view`.

**`/admin/mail`: the inbox** (Zamunda `routes/(app)/admin/mail/+page.svelte`, `ThreadPane.svelte`)
- **Left column:** All inboxes, then each mailbox with its folders and unread counts, and the outbox
  with counts (queued / failed).
- **Middle column:** the thread list.
  - Sender, subject, snippet, time, attachment/flag/unread marks, assignee, status.
  - Cursor paging, search box, filters.
  - Checkboxes for bulk actions.
- **Right column:** the open thread.
  - Messages oldest to newest; quoted text folded.
  - HTML in `MailFrame` (sandboxed iframe, strict CSP), with "Show pictures" per message.
  - Attachments listed.
  - Reply / Reply all / Forward.
  - Assign, status, notes, linked records and suggestions.
- **Composer** (`Composer.svelte`):
  - From (the mailboxes the person may send from).
  - To/Cc/Bcc with autocomplete (`AddressField.svelte`).
  - Subject, body, attachments (upload first, then send ids), template picker.
  - Save as draft; closing with unsaved words keeps them as a draft.
  - One idempotency key per open composer.
  - Shows queued → sent or the failure, with Retry; a maybe-sent failure asks for confirmation first.
- **Booking page:** a panel listing linked conversations (`LeadMail.svelte`).

**`/admin/mail/accounts`: the Mailboxes page** (managers only; Zamunda
`routes/(app)/admin/mail/accounts/+page.svelte`)
- Each mailbox as a card:
  - Name and address, status badge (Connected / Needs attention / Paused / Default), the last error
    with its time.
  - Incoming `host:port · SSL/TLS`, outgoing `host:port · SSL/TLS`.
  - "Brings in: mail from the last 90 days (still reading)", and "Last checked".
  - Buttons: **Fix settings**, **Who can use it**, **Check now**, **Pause**, **Remove**.
- **The add/edit form:**
  - Email address; **Name shown to recipients**.
  - **Username**, with the hint "Usually the full email address".
  - Password: "New password (leave empty to keep)", with the note "Stored encrypted. Never shown
    again, not even to administrators."
  - A provider preset, so the server settings fill in.
  - IMAP host/port/encryption and SMTP host/port/encryption, with the note "Certificates are always
    checked. Only public server names are accepted."
  - **Test connection**, showing Receiving and Sending results separately.
  - Mail to bring in (30 days / 90 days / 12 months / Everything); signature; Save.
- **Provider presets** (Zamunda: the `PRESETS` list in `apps/web/src/lib/mail.ts`). Choosing a preset
  fills the servers; editing any server field switches to **Custom**. Zamunda has exactly one preset
  plus Custom:

  | Preset | IMAP | SMTP |
  |---|---|---|
  | Namecheap Private Email | `mail.privateemail.com` 993 SSL/TLS | `mail.privateemail.com` 465 SSL/TLS |

  Its note ("The mailboxes on tanzaniasafari.tours use Namecheap Private Email (their MX records point
  to privateemail.com)") is fixed text written after looking up the domain once, not a live lookup.
  For Amani, find out which host Amani's mailboxes use (the domain's MX records), make that the first
  preset with a matching note, and add others only with settings checked against that host's own
  documentation. `GET /api/mail/accounts/setup` returns whether the encryption key is set
  (`configured`), the site's contact addresses to pick from, and the sync windows.
- **Who can use it:** a dialog listing staff with `mail.view`, each with a "can send" switch.

**Calling the API from the CMS:** Amani's frontend already has `src/routes/api/[...path]` passing calls
to the backend. Use the same path the other admin pages use. Zamunda's proxy adds two checks worth
keeping:
- Mutations must come from the site's own origin (`Origin` / `Sec-Fetch-Site`).
- Responses carry `cache-control: private, no-store`.

---

## 12. Differences between Zamunda and Amani (decide these first)

| Topic | Zamunda | Amani | What to do |
|---|---|---|---|
| HTTP framework | Fastify, zod type provider, per-route rate limits | Express, `authenticate`, `requirePermission(key)`, `express-rate-limit`, `asyncHandler`, `sendSuccess`/`AppError` | Re-express each route in Amani's style. Keep the same checks and limits. |
| Database access | postgres.js with transactions everywhere | Supabase JS client at runtime; `pg` only in scripts | **Decision for the owner:** the engine needs real transactions, `for update skip locked`, bytea and tsvector, which the Supabase JS client can't do. Recommended: a `pg` Pool used only by the mail module, from a database URL in the server environment (a new env var on the server, set by the owner). The alternative is Postgres functions called through RPC, which is much more work for the sync engine. **Ask before choosing.** |
| Users table | `users` + `user_roles` (many roles) | `admin_users.role` (one role, text key → `admin_roles`), `role_permissions(role, permission)` | `accessibleAccounts` and `mailAudience` join on `admin_users.role`. Check how `hasPermission` reads DB grants after 2026-12-09. |
| Permission names | `mail.read/send/manage` | `module.view/…` | `mail.view`, `mail.send`, `mail.manage` |
| Response casing | CMS camelCase, app snake_case | snake_case (Supabase rows) | One snake_case router for both |
| Encryption key | `MAIL_SECRET_KEY` (base64, 32 bytes) + `_PREVIOUS` | `CREDENTIALS_ENCRYPTION_KEY` (hex) in `secret-box.ts` | Recommended: `MAIL_SECRET_KEY` as in Zamunda. The owner generates it on the server (`openssl rand -base64 32`), never in chat. |
| nodemailer | ^10.6.4 | ^6.10.1 (used by `email.service.ts`) | Check that `imap-provider.ts`'s SMTP use (raw message, envelope, TLS options, logger off) works on 6.x. Upgrade only after checking `email.service.ts` and with the owner's OK. |
| imapflow | ^2.12.2 | not installed | Add it. |
| Background work | worker started in `main.ts`, `MAIL_SYNC` | `server.ts` only calls `app.listen`; nightly AI is a separate script | Start the mail worker from `server.ts` after listen. Stop it on SIGTERM. One process only, or the leases keep two apart. |
| Leads | `leads`, `customers`, `quotations`, `bookings` | `booking_requests` (the app's "booking"), `quotations` | Entity types `booking`, `quotation` |
| Audit | `audit()` helper | `audit_logs` table and its helper | Use Amani's helper |
| Migrations | timestamped, recorded in `schema_migrations` | dated files, idempotent, SQL editor / `db:pipeline` | Idempotent DDL; back up before applying in production |

Config to add (`config/env.ts`): `MAIL_SECRET_KEY`, `MAIL_SECRET_KEY_PREVIOUS` (optional), `MAIL_SYNC`
(`on`/`off`, default `on`), `MAIL_DEV_FAKE` (development only), and the database URL if the pg Pool is
chosen. Validate them at startup. A bad key must stop the server with a clear message; a missing key
only disables adding mailboxes.

---

## 13. Build order

1. **Decide with the owner:**
   - the database access (section 12);
   - the encryption key;
   - which roles get mail;
   - the entity types for links.
2. Migration (idempotent) + permissions in `config/permissions.ts` + role seeds. Apply locally.
3. Copy the pure files: `provider.ts`, `hosts.ts`, `secrets.ts`, `mime.ts`, `sanitize.ts`,
   `fake-provider.ts`. Port the unit tests. Green.
4. `imap-provider.ts` (+ imapflow; check nodemailer). Test connection against the fake server.
5. Accounts (`accounts.ts`) + the manager routes + the Mailboxes page. Add a fake mailbox in the CMS.
6. Sync + worker. Watch the fake mailbox fill: threads, folders, counts, no duplicates.
7. Read routes + the inbox page (thread list, thread view, `MailFrame`).
8. Actions write-back; then the outbox (send, reply, forward, drafts, uploads, Sent copy).
9. Links, notes, assignment, templates, enquiry from email, the booking-page panel.
10. Phone routes field by field against `mail-phone-app.md`. Then run the Sites app against local Amani
    with the fake mailbox and check every mail screen.
11. Push: the `mail` topic, `pushTopicsFor`, `pushNewMail` from the sync, the 422 fallback.
12. Full test suite, `npm run check`, `npm run build`.
13. **Production, only on the owner's approval:**
    - back up the database, then apply the migration;
    - the owner sets `MAIL_SECRET_KEY` (and the database URL) on the server;
    - deploy;
    - the owner connects the first mailbox in the CMS and types the password;
    - check that the sync starts, the Mail tab appears on the phone, and a new email pushes.

---

## 14. Lessons from Zamunda's first live mailbox

- **Username = the full email address.** On 8 Dec the first connection failed because the display name
  ("Zamunda Tours & Safaris") was typed into **Username** and the address into "Name shown to
  recipients". For Namecheap Private Email (and most hosts) the username is the whole address. Make the
  form prefill Username from the email address. Consider a warning when the username has spaces or no
  `@` for a provider whose presets say it must be the address.
- **"Refused the username or password" on both IMAP and SMTP with the right username** means the
  password itself is wrong. Show the receiving and sending results separately, as Zamunda does, so this
  is obvious. Namecheap Private Email has no app passwords; the fix is the real password or a reset in
  Namecheap, which changes it on every device.
- **A first sync must never push its history** to phones (section 7.1).
- **Fix the Message-ID before the first send attempt.** Otherwise the Sent copy and the reply threading
  don't match what was sent.
- **Never auto-retry a send that was cut off part-way.** A duplicate email to a customer is worse than a
  failed one a person can retry.
- **Keep the mail worker in one process.** The lease protects against overlap, but two processes would
  also double the IDLE connections, and some hosts limit concurrent IMAP sessions per mailbox.
- **Removing a mailbox in the CMS deletes only the copy.** Say so in the confirmation dialog.

---

## 15. Done means

- [ ] A manager adds a mailbox, tests it (receiving and sending shown separately), and it syncs the
      chosen window; the password is never returned anywhere.
- [ ] Unified inbox, folders, threads, search, bulk actions, read/flag/move/delete reach webmail
      within seconds, and webmail changes come back.
- [ ] Reply, reply all, forward, drafts and attachments work; a message is never sent twice; Sent has
      one copy.
- [ ] Only members see a mailbox; only members with can_send send; roles without mail see nothing (CMS
      and phone).
- [ ] Links, notes, assignment, status, templates and "enquiry from email" work; the booking page
      shows linked conversations.
- [ ] The Sites app shows the Mail tab for people with mail and works on every mail screen; people
      without mail have no tab and see no error.
- [ ] New inbox mail pushes sender and subject to the right people's phones; connecting a mailbox
      pushes nothing.
- [ ] No AI touches mail; no secret in any response, log, audit row or push.
- [ ] Tests from section 10 pass; `npm run check` and `npm run build` are clean.
- [ ] Nothing deployed or applied to production without the owner's yes.
