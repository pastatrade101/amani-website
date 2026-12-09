import type { Sql } from './db';
import type { MailPushSender } from './push';
import { maybeOne } from './db';
import type { Clock } from './clock';
import { connectionFor } from './accounts';
import { cleanUploads, deliverOutbox, rawForAppend } from './outbox';
import { MailConnectError, type MailProvider } from './provider';
import type { MailKeys } from './secrets';
import { syncAccount, type SyncDeps } from './sync';

/*
 * The mail worker, in the API process (production runs no separate worker):
 *
 *   - every pass: send what is due in the outbox, then sync each account whose
 *     turn has come. An account is claimed with a lease (for update skip
 *     locked), so two processes never sync it at once and a crashed pass is
 *     picked up again when the lease runs out.
 *   - success: next sync in POLL (2 minutes; 10 with IDLE watching the inbox),
 *     sooner when more mail is waiting. Failure: the error is kept for the
 *     admin and the next try backs off (1, 2, 5, 15, 30, 60 minutes); a wrong
 *     password waits for someone to fix it.
 *   - IMAP IDLE: one connection per connected account on its inbox; new,
 *     removed or changed mail triggers a sync of that account. If IDLE drops,
 *     it reconnects with growing gaps and the poll carries on meanwhile.
 *
 * Nothing here reads mail content for anything but storing it: no AI, no
 * classification.
 */

export const POLL_MS = 2 * 60_000;
export const POLL_WITH_IDLE_MS = 10 * 60_000;
export const BACKOFF_MINUTES = [1, 2, 5, 15, 30, 60] as const;
const LEASE = '10 minutes';

interface Log {
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
}

export interface MailWorker {
  /** Run a pass now (sends and due syncs); with an account id, that account is made due first. */
  kick(accountId?: string): void;
  idle(): Promise<void>;
  /** Passes every `ms`, and IDLE watchers when `idle` is true. Returns stop. */
  start(ms: number, o?: { idle?: boolean }): () => Promise<void>;
  /** One complete pass, awaited (tests and the "Sync now" button). */
  runOnce(): Promise<void>;
}

export interface WorkerDeps {
  db: Sql;
  provider: MailProvider;
  keys: MailKeys | null;
  clock: Clock;
  /** Sends "new email" notifications to the team's phones (mail/push.ts); none when left out. */
  push?: MailPushSender | null;
}

export function createMailWorker(deps: WorkerDeps, log: Log): MailWorker {
  let running: Promise<void> | null = null;
  let again = false;
  const kicks = new Set<Promise<void>>();
  const watchers = new Map<string, { stop: () => Promise<void>; retry: number }>();
  let watching = false;
  let refreshTimer: NodeJS.Timeout | null = null;
  const debounce = new Map<string, NodeJS.Timeout>();

  const syncDeps = (keys: MailKeys): SyncDeps => ({
    db: deps.db,
    provider: deps.provider,
    keys,
    clock: deps.clock,
    log,
    push: deps.push ?? null,
    rawFor: (id, session, o) => rawForAppend({ db: deps.db, keys, provider: deps.provider, clock: deps.clock, log }, id, session, o),
  });

  async function claimAccount(): Promise<string | undefined> {
    const r = await maybeOne(deps.db<{ id: string }[]>`
      update mail_accounts set sync_lease_until = now() + ${LEASE}::interval
      where id = (select id from mail_accounts
                  where status <> 'paused' and next_sync_at <= now() and (sync_lease_until is null or sync_lease_until < now())
                  order by next_sync_at limit 1 for update skip locked)
      returning id`);
    return r?.id;
  }

  async function syncOne(keys: MailKeys, id: string): Promise<void> {
    try {
      const report = await syncAccount(syncDeps(keys), id);
      const gap = report.more ? 5_000 : watchers.has(id) ? POLL_WITH_IDLE_MS : POLL_MS;
      await deps.db`update mail_accounts set status = 'connected', last_synced_at = now(), last_error = null, last_error_at = null, failures = 0,
                      next_sync_at = now() + ${`${gap / 1000} seconds`}::interval, sync_lease_until = null where id = ${id}`;
      if (watching && !watchers.has(id)) void watch(keys, id);
    } catch (e) {
      const message = e instanceof MailConnectError ? e.message : `Sync stopped: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`;
      const auth = e instanceof MailConnectError && (e.stage === 'auth' || e.stage === 'tls' || e.stage === 'address');
      const row = await maybeOne(deps.db<{ failures: number }[]>`select failures from mail_accounts where id = ${id}`);
      const n = (row?.failures ?? 0) + 1;
      // A setting to fix (password, certificate, server name) is tried rarely until someone changes it.
      const minutes = auth ? 60 : BACKOFF_MINUTES[Math.min(n - 1, BACKOFF_MINUTES.length - 1)]!;
      await deps.db`update mail_accounts set status = 'error', last_error = ${message}, last_error_at = now(), failures = ${n},
                      next_sync_at = now() + ${`${minutes} minutes`}::interval, sync_lease_until = null where id = ${id}`;
      log.warn({ account: id, err: message }, 'mail sync failed');
    }
  }

  async function pass(): Promise<void> {
    const keys = deps.keys;
    if (!keys) return;
    const sent = await deliverOutbox({ db: deps.db, keys, provider: deps.provider, clock: deps.clock, log });
    // An account that just sent has a copy to save in Sent: its turn comes now.
    if (sent.accounts.length) await deps.db`update mail_accounts set next_sync_at = now() where id = any(${sent.accounts}) and status <> 'paused'`;
    for (let n = 0; n < 20; n++) {
      const id = await claimAccount();
      if (!id) break;
      await syncOne(keys, id);
    }
    await cleanUploads(deps.db);
  }

  const run = (): Promise<void> =>
    pass()
      .catch((err: unknown) => log.error({ err }, 'mail pass failed'))
      .then(() => {
        if (again) {
          again = false;
          return run();
        }
        return undefined;
      });

  function kickNow() {
    if (running) {
      again = true;
      return;
    }
    running = run().finally(() => {
      running = null;
    });
  }

  async function watch(keys: MailKeys, id: string): Promise<void> {
    if (!deps.provider.watch || watchers.has(id)) return;
    const entry = { stop: async () => {}, retry: watchers.get(id)?.retry ?? 0 };
    watchers.set(id, entry);
    try {
      const conn = await connectionFor(deps.db, keys, id);
      const inbox = await maybeOne(deps.db<{ path: string }[]>`select path from mail_folders where account_id = ${id} and special_use = 'inbox' limit 1`);
      entry.stop = await deps.provider.watch(
        conn,
        inbox?.path ?? 'INBOX',
        () => {
          // Several events arrive together (EXISTS then FETCH): one sync for the burst.
          clearTimeout(debounce.get(id));
          debounce.set(id, setTimeout(() => worker.kick(id), 1500).unref());
        },
        () => {
          watchers.delete(id);
          if (watching) setTimeout(() => void watch(keys, id), Math.min(30_000 * 2 ** entry.retry, 10 * 60_000)).unref();
          entry.retry++;
        },
      );
      entry.retry = 0;
    } catch (e) {
      watchers.delete(id);
      log.warn({ account: id, err: e instanceof Error ? e.message : String(e) }, 'mail IDLE not started');
    }
  }

  async function refreshWatchers(): Promise<void> {
    const keys = deps.keys;
    if (!keys || !watching) return;
    const rows = await deps.db<{ id: string }[]>`select id from mail_accounts where status = 'connected'`;
    const want = new Set(rows.map((r) => r.id));
    for (const [id, w] of watchers) {
      if (!want.has(id)) {
        watchers.delete(id);
        await w.stop().catch(() => {});
      }
    }
    for (const id of want) if (!watchers.has(id)) void watch(keys, id);
  }

  const worker: MailWorker = {
    kick(accountId) {
      if (accountId) {
        const p: Promise<void> = deps.db`update mail_accounts set next_sync_at = now() where id = ${accountId} and status <> 'paused'`
          .then(() => kickNow(), () => kickNow())
          .finally(() => kicks.delete(p));
        kicks.add(p);
        return;
      }
      kickNow();
    },
    idle: async () => {
      while (kicks.size || running) {
        await Promise.all([...kicks]);
        if (running) await running;
      }
    },
    async runOnce() {
      // Through the same queue as kicks, so two passes never overlap.
      await worker.idle();
      kickNow();
      await worker.idle();
    },
    start(ms, o = {}) {
      const timer = setInterval(kickNow, ms);
      timer.unref();
      if (o.idle) {
        watching = true;
        refreshTimer = setInterval(() => void refreshWatchers().catch(() => {}), 5 * 60_000);
        refreshTimer.unref();
        setTimeout(() => void refreshWatchers().catch(() => {}), 15_000).unref();
      }
      return async () => {
        clearInterval(timer);
        watching = false;
        if (refreshTimer) clearInterval(refreshTimer);
        for (const t of debounce.values()) clearTimeout(t);
        await Promise.all([...watchers.values()].map((w) => w.stop().catch(() => {})));
        watchers.clear();
      };
    },
  };
  return worker;
}
