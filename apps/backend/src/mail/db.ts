import postgres from 'postgres';

/**
 * The mail module's own database client.
 *
 * The rest of the backend talks to Supabase over its REST API. Mail needs real
 * transactions and row locks (the sync worker leases mailboxes with
 * `for update skip locked`), so it opens a small postgres.js pool on the
 * Supabase session pooler (`SUPABASE_DB_URL`) instead. Columns come back in
 * camelCase, like the Zamunda engine this module was ported from.
 */

/** A connection pool or a transaction: mail services accept either. */
export type Sql = postgres.Sql<Record<string, unknown>>;

/**
 * TLS unless the database is on this machine. An explicit `sslmode` in the
 * URL always wins.
 */
export function defaultSsl(url: string): 'require' | undefined {
  try {
    const u = new URL(url);
    if (u.searchParams.has('sslmode')) return undefined;
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname) ? undefined : 'require';
  } catch {
    return undefined;
  }
}

export function createDb(url: string, opts: { max?: number; onnotice?: (n: unknown) => void } = {}): Sql {
  const ssl = defaultSsl(url);
  return postgres(url, {
    ...(ssl ? { ssl } : {}),
    max: opts.max ?? 4,
    // The Supabase pooler does not keep prepared statements between clients.
    prepare: false,
    idle_timeout: 30,
    connect_timeout: 15,
    // snake_case columns to camelCase properties, column names only: jsonb
    // values are left exactly as stored.
    // undefined: null, because a mail host may leave out a value Zamunda's host always sends
    // (DreamHost's first sync stopped on UNDEFINED_VALUE); the engine treats a missing value as null.
    transform: { undefined: null, column: { from: postgres.toCamel, to: postgres.fromCamel } },
    onnotice: opts.onnotice ?? (() => {}),
    types: {
      // int8 (sizes, uids, counts) as plain numbers.
      bigint: {
        to: 20,
        from: [20],
        serialize: (x: number | bigint) => x.toString(),
        parse: (x: string) => {
          const n = Number(x);
          if (!Number.isSafeInteger(n)) throw new Error(`int8 value ${x} exceeds the safe integer range`);
          return n;
        },
      },
      // date: keep 'YYYY-MM-DD' strings; a JS Date would shift by timezone.
      date: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
  }) as unknown as Sql;
}

let shared: Sql | null = null;

/**
 * The shared pool, opened on first use. Nothing connects at import time, so
 * the API starts (and its tests run) without a database URL.
 */
export function mailDb(): Sql {
  if (shared) return shared;
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error('SUPABASE_DB_URL is not set, so mail cannot reach the database.');
  shared = createDb(url, { max: 4 });
  return shared;
}

export const mailDbConfigured = (): boolean => !!process.env.SUPABASE_DB_URL;

/** Close the shared pool (shutdown). */
export async function closeMailDb(): Promise<void> {
  const db = shared;
  shared = null;
  if (db) await db.end({ timeout: 5 });
}

/** Run `fn` in a transaction, or inside the caller's transaction if already in one. */
export async function tx<T>(db: Sql, fn: (t: Sql) => Promise<T>): Promise<T> {
  const maybeTx = db as Sql & { savepoint?: unknown };
  if (typeof maybeTx.savepoint === 'function') return fn(db);
  return db.begin((t) => fn(t as unknown as Sql)) as Promise<T>;
}

/** The single row a query must return (insert … returning, aggregates). */
export async function one<T>(rows: PromiseLike<readonly T[]>): Promise<T> {
  const r = (await rows)[0];
  if (r === undefined) throw new Error('Expected exactly one row, got none');
  return r;
}

/** The first row, or undefined. */
export async function maybeOne<T>(rows: PromiseLike<readonly T[]>): Promise<T | undefined> {
  return (await rows)[0];
}
