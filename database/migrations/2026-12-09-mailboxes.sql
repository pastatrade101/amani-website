-- Business mailboxes in the CMS and the Makutano Sites app (apps/backend/src/mail).
--
-- The mail provider (DreamHost) stays the source of truth: hosting, MX records
-- and history are untouched. These tables are a synchronised copy plus what
-- only the CMS knows (links to enquiries and quotations, notes, assignment,
-- the outbox). Removing a mailbox in the CMS deletes the copy, never mail on
-- the server.
--
-- Passwords are sealed by the API (AES-256-GCM with MAIL_SECRET_KEY, bound to
-- the row's id) before they reach mail_accounts.secret; the database never sees
-- one in plain text. Only the API reads these tables: RLS is on and the anon
-- and authenticated roles get nothing.
--
-- Ported from Zamunda's 20261208000200_mailboxes.sql. People are
-- public.admin_users. Needs set_updated_at() (database/schema.sql) and the
-- 2026-12-09 roles migration (admin_roles, text roles in role_permissions).
--
-- Safe to run twice. Take a backup before applying in production.

begin;

-- ---------------------------------------------------------------- permissions
-- The Roles page shows them as the "Mail" module (config/permissions.ts).
--   mail.view    read the mailboxes a person is a member of
--   mail.send    send from mailboxes where they are a member with can_send
--   mail.manage  connect, change and remove mailboxes, choose members; sees all
insert into public.permissions (permission_key, description) values
  ('mail.view',   'Read the mailboxes they have been given'),
  ('mail.send',   'Send, reply and forward from the mailboxes they may send from'),
  ('mail.manage', 'Connect, change and remove mailboxes, and choose who uses each')
on conflict (permission_key) do nothing;

insert into public.role_permissions (role, permission_key)
select r.key, p.k
from public.admin_roles r
cross join (values ('mail.view'), ('mail.send'), ('mail.manage')) as p(k)
where r.key in ('super_admin', 'admin')
on conflict (role, permission_key) do nothing;

insert into public.role_permissions (role, permission_key)
select r.key, p.k
from public.admin_roles r
cross join (values ('mail.view'), ('mail.send')) as p(k)
where r.key in ('booking_manager', 'guest_support')
on conflict (role, permission_key) do nothing;

-- ---------------------------------------------------------------- accounts
create table if not exists mail_accounts (
  id               uuid primary key default gen_random_uuid(),
  -- The adapter that talks to the provider. imap = IMAP to read, SMTP to send.
  -- Gmail API and Microsoft Graph (OAuth) are later adapters.
  provider         text not null default 'imap' check (provider in ('imap')),
  display_name     text not null check (length(display_name) between 1 and 120),
  email_address    text not null check (email_address = lower(email_address) and email_address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  username         text not null check (length(username) between 1 and 320),
  -- v1.<key id>.<iv>.<tag>.<ciphertext>, sealed to this row's id. Never selected for a response.
  secret           text not null,
  imap_host        text not null,
  imap_port        int  not null check (imap_port between 1 and 65535),
  imap_security    text not null check (imap_security in ('tls', 'starttls')),
  smtp_host        text not null,
  smtp_port        int  not null check (smtp_port between 1 and 65535),
  smtp_security    text not null check (smtp_security in ('tls', 'starttls')),
  -- How much mail the first sync copies.
  sync_window      text not null default '90d' check (sync_window in ('30d', '90d', '365d', 'all')),
  -- The first day copied, fixed when the window is chosen (null = everything).
  sync_since       date,
  status           text not null default 'pending' check (status in ('pending', 'connected', 'error', 'paused')),
  last_error       text,
  last_error_at    timestamptz,
  last_synced_at   timestamptz,
  -- Scheduling: one process syncs an account at a time (lease), failures back off.
  next_sync_at     timestamptz not null default now(),
  sync_lease_until timestamptz,
  failures         int not null default 0,
  is_default       boolean not null default false,
  signature_text   text not null default '' check (length(signature_text) <= 4000),
  -- What the provider reported, for the account page (IDLE, CONDSTORE, …).
  capabilities     text[] not null default '{}',
  created_by       uuid references public.admin_users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists mail_accounts_address_key on mail_accounts (email_address);
create unique index if not exists mail_accounts_default_key on mail_accounts (is_default) where is_default;
create index if not exists mail_accounts_due_idx on mail_accounts (next_sync_at) where status <> 'paused';
drop trigger if exists mail_accounts_updated_at on mail_accounts;
create trigger mail_accounts_updated_at before update on mail_accounts for each row execute function set_updated_at();

-- Who may use an account. mail.manage sees every account; everyone else only
-- the accounts listed here, and sends only where can_send.
create table if not exists mail_account_members (
  account_id uuid not null references mail_accounts (id) on delete cascade,
  user_id    uuid not null references public.admin_users (id) on delete cascade,
  can_send   boolean not null default true,
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index if not exists mail_account_members_user_idx on mail_account_members (user_id);

-- ---------------------------------------------------------------- folders
create table if not exists mail_folders (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references mail_accounts (id) on delete cascade,
  path           text not null,
  name           text not null,
  delimiter      text,
  special_use    text check (special_use in ('inbox', 'sent', 'drafts', 'archive', 'junk', 'trash', 'all', 'flagged')),
  selectable     boolean not null default true,
  subscribed     boolean not null default true,
  -- IMAP sync state. A new UIDVALIDITY means every UID we hold for the folder is void.
  uid_validity   bigint,
  uid_next       bigint,
  highest_modseq text,
  -- Every UID at or below last_uid has been looked at; backfill_uid walks down
  -- through older mail in the sync window, a batch per pass, until done.
  last_uid       bigint not null default 0,
  backfill_uid   bigint,
  backfill_done  boolean not null default false,
  total          int not null default 0,
  unread         int not null default 0,
  last_synced_at timestamptz,
  -- Gone from the server: kept until its messages are cleared, then deleted.
  removed_at     timestamptz,
  created_at     timestamptz not null default now(),
  unique (account_id, path)
);

-- ---------------------------------------------------------------- threads
create table if not exists mail_threads (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references mail_accounts (id) on delete cascade,
  subject          text not null default '',
  snippet          text not null default '',
  participants     text[] not null default '{}',
  message_count    int not null default 0,
  unread_count     int not null default 0,
  flagged          boolean not null default false,
  has_attachments  boolean not null default false,
  last_message_at  timestamptz,
  -- Shared-inbox state, the CMS's own: never written to the provider.
  status           text not null default 'open' check (status in ('open', 'pending', 'closed')),
  assigned_user_id uuid references public.admin_users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists mail_threads_account_idx on mail_threads (account_id, last_message_at desc);
create index if not exists mail_threads_assigned_idx on mail_threads (assigned_user_id) where assigned_user_id is not null;
drop trigger if exists mail_threads_updated_at on mail_threads;
create trigger mail_threads_updated_at before update on mail_threads for each row execute function set_updated_at();

-- ---------------------------------------------------------------- messages
-- One row per message per account, whatever folders it sits in: a move from
-- Inbox to Archive changes its location, not the message, so it is never
-- copied twice. Identity is the Message-ID header (message_key); a message
-- without one gets a key hashed from its envelope, marked synthetic.
create table if not exists mail_messages (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references mail_accounts (id) on delete cascade,
  thread_id        uuid not null references mail_threads (id) on delete cascade,
  message_key      text not null,
  synthetic_key    boolean not null default false,
  rfc_message_id   text,
  in_reply_to      text,
  references_ids   text[] not null default '{}',
  from_name        text,
  from_address     text,
  to_list          jsonb not null default '[]',
  cc_list          jsonb not null default '[]',
  bcc_list         jsonb not null default '[]',
  reply_to_list    jsonb not null default '[]',
  subject          text not null default '',
  snippet          text not null default '',
  body_text        text not null default '',
  -- Sanitised when stored (scripts, event handlers and forms gone; remote
  -- images parked in data-zm-src) and sanitised again when served.
  body_html        text,
  sent_at          timestamptz,
  received_at      timestamptz not null default now(),
  size_bytes       int,
  has_attachments  boolean not null default false,
  attachment_names text[] not null default '{}',
  -- Sent from this account's own address.
  outbound         boolean not null default false,
  -- Auto-Submitted / bounce markers, for the list (never used to hide mail).
  auto_generated   boolean not null default false,
  search           tsvector,
  created_at       timestamptz not null default now(),
  unique (account_id, message_key)
);
create index if not exists mail_messages_thread_idx on mail_messages (thread_id, received_at);
create index if not exists mail_messages_account_time_idx on mail_messages (account_id, received_at desc);
create index if not exists mail_messages_rfc_idx on mail_messages (account_id, rfc_message_id) where rfc_message_id is not null;
create index if not exists mail_messages_in_reply_idx on mail_messages (account_id, in_reply_to) where in_reply_to is not null;
create index if not exists mail_messages_refs_idx on mail_messages using gin (references_ids);
create index if not exists mail_messages_from_idx on mail_messages (lower(from_address));
create index if not exists mail_messages_search_idx on mail_messages using gin (search);

create or replace function mail_messages_search() returns trigger
language plpgsql as $$
begin
  new.search :=
    setweight(to_tsvector('simple', coalesce(new.subject, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(new.from_name, '') || ' ' || coalesce(new.from_address, '') || ' ' ||
      coalesce((select string_agg(coalesce(e->>'name', '') || ' ' || coalesce(e->>'address', ''), ' ')
                from jsonb_array_elements(new.to_list || new.cc_list) e), '')), 'B') ||
    setweight(to_tsvector('simple', array_to_string(new.attachment_names, ' ')), 'B') ||
    setweight(to_tsvector('simple', left(coalesce(new.body_text, ''), 200000)), 'C');
  return new;
end $$;
drop trigger if exists mail_messages_search_tg on mail_messages;
create trigger mail_messages_search_tg before insert or update of subject, from_name, from_address, to_list, cc_list, attachment_names, body_text
  on mail_messages for each row execute function mail_messages_search();

-- Where a message is on the server: folder + UID, with that copy's flags.
create table if not exists mail_locations (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references mail_messages (id) on delete cascade,
  folder_id  uuid not null references mail_folders (id) on delete cascade,
  uid        bigint not null,
  seen       boolean not null default false,
  flagged    boolean not null default false,
  answered   boolean not null default false,
  draft      boolean not null default false,
  deleted    boolean not null default false,
  modseq     text,
  -- A change made here and not yet confirmed by the server: the next flag
  -- read leaves it alone until the queued action has run.
  pending_until timestamptz,
  created_at timestamptz not null default now(),
  unique (folder_id, uid)
);
create index if not exists mail_locations_message_idx on mail_locations (message_id);

create table if not exists mail_attachments (
  id           uuid primary key default gen_random_uuid(),
  message_id   uuid not null references mail_messages (id) on delete cascade,
  -- The IMAP body part ("2", "1.2"): downloaded from the provider when opened.
  part         text not null,
  filename     text not null,
  content_type text not null,
  size_bytes   int,
  content_id   text,
  inline       boolean not null default false,
  -- Small inline images only (cid: pictures in the HTML), so a message shows
  -- without a round trip to the provider. Other files stay on the server.
  data         bytea,
  unique (message_id, part)
);

-- ---------------------------------------------------------------- actions
-- Changes made in the CMS, written back to the provider by the sync worker in
-- order, with retries. The local copy changes at once; the server follows.
create table if not exists mail_actions (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references mail_accounts (id) on delete cascade,
  kind            text not null check (kind in ('flags', 'move', 'expunge', 'append', 'remove_draft')),
  payload         jsonb not null,
  status          text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  error           text,
  created_by      uuid references public.admin_users (id) on delete set null,
  created_at      timestamptz not null default now(),
  done_at         timestamptz
);
create index if not exists mail_actions_pending_idx on mail_actions (account_id, created_at) where status = 'pending';

-- ---------------------------------------------------------------- sending
-- Files attached to a message being written, before it is sent.
create table if not exists mail_uploads (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.admin_users (id) on delete cascade,
  filename     text not null,
  content_type text not null,
  size_bytes   int not null,
  data         bytea not null,
  created_at   timestamptz not null default now()
);
create index if not exists mail_uploads_user_idx on mail_uploads (user_id, created_at);

-- The outbox: drafts and messages on their way. "sent" is written only after
-- the provider's SMTP server accepted the message; a row is claimed with a
-- lease and its Message-ID is fixed before the first attempt, so it is never
-- sent twice.
create table if not exists mail_outbox (
  id                 uuid primary key default gen_random_uuid(),
  account_id         uuid not null references mail_accounts (id) on delete cascade,
  created_by         uuid references public.admin_users (id) on delete set null,
  idempotency_key    text not null unique,
  mode               text not null default 'new' check (mode in ('new', 'reply', 'reply_all', 'forward')),
  reply_to_message_id uuid references mail_messages (id) on delete set null,
  thread_id          uuid references mail_threads (id) on delete set null,
  to_list            jsonb not null default '[]',
  cc_list            jsonb not null default '[]',
  bcc_list           jsonb not null default '[]',
  subject            text not null default '',
  body_text          text not null default '',
  body_html          text,
  upload_ids         uuid[] not null default '{}',
  forward_attachment_ids uuid[] not null default '{}',
  in_reply_to        text,
  references_ids     text[] not null default '{}',
  rfc_message_id     text not null unique,
  status             text not null default 'queued' check (status in ('draft', 'queued', 'sending', 'sent', 'failed', 'cancelled')),
  attempts           int not null default 0,
  next_attempt_at    timestamptz not null default now(),
  lease_until        timestamptz,
  error              text,
  smtp_response      text,
  sent_at            timestamptz,
  -- The server copy of a draft (Drafts folder) and of the sent message (Sent).
  draft_folder_id    uuid references mail_folders (id) on delete set null,
  draft_uid          bigint,
  -- The Message-ID of the current server copy of a draft (a new one each save).
  draft_message_key  text,
  saved_to_sent      boolean not null default false,
  message_id         uuid references mail_messages (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists mail_outbox_due_idx on mail_outbox (next_attempt_at) where status = 'queued';
create index if not exists mail_outbox_user_idx on mail_outbox (created_by, updated_at desc);
drop trigger if exists mail_outbox_updated_at on mail_outbox;
create trigger mail_outbox_updated_at before update on mail_outbox for each row execute function set_updated_at();

-- ---------------------------------------------------------------- business links
-- booking = public.booking_requests (the phone app's "lead"), quotation = public.quotations.
create table if not exists mail_links (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references mail_threads (id) on delete cascade,
  entity_type text not null check (entity_type in ('booking', 'quotation')),
  entity_id   uuid not null,
  created_by  uuid references public.admin_users (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (thread_id, entity_type, entity_id)
);
create index if not exists mail_links_entity_idx on mail_links (entity_type, entity_id);

-- Internal notes on a conversation: staff only, never sent, never on the server.
create table if not exists mail_notes (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references mail_threads (id) on delete cascade,
  author_id  uuid references public.admin_users (id) on delete set null,
  body       text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists mail_notes_thread_idx on mail_notes (thread_id, created_at);

create table if not exists mail_templates (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(name) between 1 and 120),
  subject    text not null default '' check (length(subject) <= 300),
  body_text  text not null check (length(body_text) between 1 and 20000),
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists mail_templates_updated_at on mail_templates;
create trigger mail_templates_updated_at before update on mail_templates for each row execute function set_updated_at();

-- Addresses seen in mail, for the To field's suggestions.
create table if not exists mail_contacts (
  address      text primary key check (address = lower(address)),
  name         text,
  last_seen_at timestamptz not null default now(),
  times        int not null default 1
);

-- ---------------------------------------------------------------- lock-down
-- The API (service connection) is the only reader: Supabase's public REST
-- roles get nothing, so the REST surface can never expose mail.
do $$
declare t text;
begin
  foreach t in array array['mail_accounts', 'mail_account_members', 'mail_folders', 'mail_threads', 'mail_messages',
                           'mail_locations', 'mail_attachments', 'mail_actions', 'mail_uploads', 'mail_outbox',
                           'mail_links', 'mail_notes', 'mail_templates', 'mail_contacts'] loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant all on public.%I to service_role', t);
    end if;
  end loop;
end $$;


commit;
