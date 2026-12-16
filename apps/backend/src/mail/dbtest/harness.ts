import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express, { type RequestHandler } from 'express';
import { errorMiddleware } from '../../middleware/error.middleware';
import { AppError } from '../../utils/api-response';
import { FixedClock } from '../clock';
import { createDb, type Sql } from '../db';
import { createFakeProvider, type FakeProvider } from '../fake-provider';
import type { MailPush } from '../push';
import { createMailRouter } from '../routes';
import { mailKeysFrom, type MailKeys } from '../secrets';
import { createMailWorker, type MailWorker } from '../worker';

/*
 * A throwaway PostgreSQL for the mail integration tests, and the mail API on
 * top of it. Nothing here reads SUPABASE_DB_URL or any .env value: the cluster
 * lives in the OS temp folder, on a random local port, and is deleted at the
 * end. The mail server is the in-memory fake: no socket to a real IMAP or SMTP
 * server is ever opened.
 *
 * The database holds a minimal stub of the Amani tables the mail module
 * touches (admin_users, roles and permissions, audit_logs, booking_requests,
 * quotations, website_settings) and then the real migration,
 * database/migrations/2026-12-09-mailboxes.sql, applied twice to show it is
 * safe to run again.
 */

const MIGRATION = join(__dirname, '../../../../../database/migrations/2026-12-09-mailboxes.sql');
/** Later mail migrations, applied in order after the first. */
const LATER = ['2026-12-16-mail-signature-card.sql'].map((f) => join(__dirname, '../../../../../database/migrations', f));

const STUB = `
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create type booking_status as enum ('pending', 'confirmed', 'cancelled', 'completed', 'rejected');
create type payment_status as enum ('unpaid', 'partially_paid', 'paid', 'refunded');

create table admin_roles (key text primary key, name text not null, is_system boolean not null default false, sort_order int not null default 0);
insert into admin_roles (key, name, is_system) values
  ('super_admin', 'Super admin', true), ('admin', 'Admin', true), ('booking_manager', 'Reservations', true),
  ('guest_support', 'Guest support', true), ('finance_manager', 'Finance', true), ('viewer', 'Viewer', true);

create table admin_users (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null unique,
  role text not null references admin_roles(key),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table permissions (id uuid primary key default gen_random_uuid(), permission_key text not null unique, description text, created_at timestamptz not null default now());
create table role_permissions (
  id uuid primary key default gen_random_uuid(),
  role text not null references admin_roles(key) on delete cascade,
  permission_key text not null references permissions(permission_key) on delete cascade,
  created_at timestamptz not null default now(),
  unique (role, permission_key)
);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid references admin_users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

create table booking_requests (
  id uuid primary key default gen_random_uuid(),
  booking_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  full_name text not null,
  email text not null,
  phone text,
  message text,
  status booking_status not null default 'pending',
  payment_status payment_status not null default 'unpaid',
  source text not null default 'website_booking_form',
  lead_context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table quotations (
  id uuid primary key default gen_random_uuid(),
  quote_code text unique,
  booking_request_id uuid references booking_requests(id) on delete set null,
  customer_name text,
  customer_email text,
  title text,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table website_settings (
  id uuid primary key default gen_random_uuid(),
  setting_key text not null unique,
  setting_value jsonb not null default '{}'::jsonb,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
insert into website_settings (setting_key, setting_value, is_public) values
  ('company_name', '"Key2africa Tours and Safaris ltd"', true),
  ('contact_email', '"info@key2africa.test"', true);
`;

/** A real `import()` (the compiled CommonJS would otherwise turn it into require, and embedded-postgres is ESM only). */
const importEsm = new Function('s', 'return import(s)') as (s: string) => Promise<{ default: new (o: object) => EmbeddedCluster }>;

interface EmbeddedCluster {
  initialise(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface TestUser {
  id: string;
  email: string;
  role: string;
  name: string;
  token: string;
}

export interface MailTestContext {
  db: Sql;
  fake: FakeProvider;
  keys: MailKeys;
  clock: FixedClock;
  worker: MailWorker;
  pushes: { push: MailPush; key: string }[];
  baseUrl: string;
  /** Every response body seen, to scan for secrets at the end. */
  seen: string[];
  createUser(role: string, name?: string): Promise<TestUser>;
  /** A JSON request to /api/mail as this user (or nobody). */
  api(method: string, path: string, who: TestUser | null, body?: unknown): Promise<{ status: number; json: any; text: string; headers: Headers }>;
  /** A raw request (uploads, attachments). */
  raw(method: string, path: string, who: TestUser | null, init: { body?: BodyInit; headers?: Record<string, string> }): Promise<{ status: number; json: any; text: string; headers: Headers }>;
  /** A sync pass with every mailbox due now. */
  sync(): Promise<void>;
  count(sql: string): Promise<number>;
  close(): Promise<void>;
}

export const NOW = new Date('2026-11-24T09:00:00Z').getTime();

export async function startMailTest(): Promise<MailTestContext> {
  const dir = await mkdtemp(join(tmpdir(), 'amani-mail-pg-'));
  const port = 55000 + Math.floor(Math.random() * 4000);
  const { default: EmbeddedPostgres } = await importEsm('embedded-postgres');
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: 'postgres',
    password: 'postgres',
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  let db: Sql | null = null;
  let server: import('node:http').Server | null = null;
  const stopAll = async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    await db?.end({ timeout: 2 }).catch(() => {});
    await pg.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  };
  try {
    await pg.initialise();
    await pg.start();
    const base = `postgres://postgres:postgres@127.0.0.1:${port}`;
    const admin = createDb(`${base}/postgres`, { max: 1 });
    await admin.unsafe('create database amani_mail_test');
    await admin.end();
    // The migration has its own begin/commit, so it runs on a single connection.
    const setup = createDb(`${base}/amani_mail_test`, { max: 1 });
    try {
      await setup.unsafe(STUB);
      const migration = await readFile(MIGRATION, 'utf8');
      await setup.unsafe(migration);
      await setup.unsafe(migration);
      for (const file of LATER) {
        const later = await readFile(file, 'utf8');
        await setup.unsafe(later);
        await setup.unsafe(later);
      }
    } finally {
      await setup.end();
    }
    db = createDb(`${base}/amani_mail_test`, { max: 6 });

    const keys = mailKeysFrom({ MAIL_SECRET_KEY: randomBytes(32).toString('base64') })!;
    const fake = createFakeProvider();
    const clock = new FixedClock(new Date(NOW));
    const pushes: { push: MailPush; key: string }[] = [];
    const quiet = { info: () => {}, warn: () => {}, error: () => {} };
    const worker = createMailWorker(
      {
        db,
        provider: fake,
        keys,
        clock,
        push: async (push, key) => {
          pushes.push({ push, key });
          return { sent: 1 };
        },
      },
      quiet,
    );

    const users = new Map<string, TestUser>();
    const authenticate: RequestHandler = (req, _res, next) => {
      const header = req.headers.authorization;
      const u = header?.startsWith('Bearer ') ? users.get(header.slice(7)) : undefined;
      if (!u) return next(new AppError('Authentication token is required.', 401));
      req.user = { sub: u.id, email: u.email, role: u.role, name: u.name };
      return next();
    };

    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/mail', createMailRouter({ db: () => db!, provider: fake, keys, clock, kick: (id) => worker.kick(id), authenticate, rateLimits: false }));
    app.use(errorMiddleware);
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/mail`;
    const seen: string[] = [];

    const raw: MailTestContext['raw'] = async (method, path, who, init) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { ...(who ? { authorization: `Bearer ${who.token}` } : {}), ...(init.headers ?? {}) },
        body: init.body,
      });
      const text = await res.text();
      seen.push(text);
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return { status: res.status, json, text, headers: res.headers };
    };

    const ctx: MailTestContext = {
      db,
      fake,
      keys,
      clock,
      worker,
      pushes,
      baseUrl,
      seen,
      async createUser(role, name) {
        const id = randomUUID();
        const email = `${role}-${id.slice(0, 8)}@team.test`;
        const fullName = name ?? `Test ${role.replace(/_/g, ' ')}`;
        await db!`insert into admin_users (id, full_name, email, role) values (${id}, ${fullName}, ${email}, ${role})`;
        const u: TestUser = { id, email, role, name: fullName, token: randomBytes(16).toString('hex') };
        users.set(u.token, u);
        return u;
      },
      api: (method, path, who, body) =>
        raw(method, path, who, body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      raw,
      async sync() {
        await worker.idle();
        await db!`update mail_accounts set next_sync_at = now() where status <> 'paused'`;
        await worker.runOnce();
      },
      async count(sql) {
        return Number((await db!.unsafe(sql))[0]!.n);
      },
      async close() {
        await worker.idle().catch(() => {});
        await stopAll();
      },
    };
    return ctx;
  } catch (e) {
    await stopAll();
    throw e;
  }
}
