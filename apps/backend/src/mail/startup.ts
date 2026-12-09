import { env } from '../config/env';
import { supabase } from '../config/supabase';
import { syncBookingToMakutano } from '../services/makutano-connect.service';
import { sendBookingNotification, syncBookingToHubSpot } from '../services/notification.service';
import { systemClock } from './clock';
import { closeMailDb, mailDb, mailDbConfigured } from './db';
import { createFakeProvider, devRoutingProvider, seedDevMailbox } from './fake-provider';
import { createImapProvider } from './imap-provider';
import type { MailProvider } from './provider';
import { noMailPush, type MailPushSender } from './push';
import { createMailRouter } from './routes';
import { mailKeysFrom } from './secrets';
import { createMailWorker, type MailWorker } from './worker';

/*
 * The mail module as the running API uses it: the provider, the keys, the
 * router mounted at /api/mail (app.ts) and the background worker started after
 * listen (server.ts).
 *
 * The worker starts only when all of these hold, and otherwise logs one line
 * and does nothing (no retry loop, no writes):
 *   - MAIL_SYNC is not "off";
 *   - MAIL_SECRET_KEY is set;
 *   - SUPABASE_DB_URL is set and the mail_accounts table exists (a read-only
 *     check, so a database without the mail migration is left alone);
 *   - outside production, the database is on this machine. A development API
 *     pointed at the live database must not sync or send the live mailboxes:
 *     production's own worker does that, and there must be only one.
 */

const keys = mailKeysFrom(env);

/** Development with MAIL_DEV_FAKE: *.fake-mail.test servers answer from memory with sample mail. */
const provider: MailProvider =
  env.NODE_ENV === 'development' && env.MAIL_DEV_FAKE
    ? devRoutingProvider(createImapProvider(), createFakeProvider({ onNewBox: (b, c) => seedDevMailbox(b, c.emailAddress) }))
    : createImapProvider();

let worker: MailWorker | null = null;

/** Logs for the worker: ids and plain messages only, never a query, a parameter or a password. */
const clean = (obj: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, v instanceof Error ? v.message : v && typeof v === 'object' ? '[object]' : v]),
  );
const log = {
  info: (obj: object, msg: string) => console.log(`[mail] ${msg}`, clean(obj)),
  warn: (obj: object, msg: string) => console.warn(`[mail] ${msg}`, clean(obj)),
  error: (obj: object, msg: string) => console.error(`[mail] ${msg}`, clean(obj)),
};

/**
 * "New email" pushes through Makutano Connect. Connect accepts the mail topic,
 * but this site's phones only receive it once device registration asks for
 * it (see the report: SiteAppTopic and pushTopicsFor still need 'mail').
 */
// Off until device registration subscribes phones to the 'mail' topic (pushSiteApp + SiteAppTopic 'mail'
// in services/makutano-connect.service.ts). Then: (push, key) => pushSiteApp(push, key) when connectConfigured().
const connectMailPush: MailPushSender = noMailPush;

/** An enquiry made from an email gets the same CRM, Connect and team-email follow-up as one typed into the CMS. */
async function afterEnquiryCreated(bookingId: string): Promise<void> {
  const { data } = await supabase.from('booking_requests').select('*').eq('id', bookingId).maybeSingle();
  if (!data) return;
  const row = data as Record<string, unknown>;
  void sendBookingNotification(row);
  void syncBookingToHubSpot(row);
  void syncBookingToMakutano(row);
}

export const mailRouter = createMailRouter({
  db: mailDb,
  provider,
  keys,
  clock: systemClock,
  kick: (accountId) => worker?.kick(accountId),
  afterEnquiryCreated: (id) => void afterEnquiryCreated(id).catch(() => {}),
});

const isLocalDatabase = (url: string): boolean => {
  try {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** Starts the mail worker if it should run here; resolves to its stop function (a no-op when it did not start). */
export async function startMailWorker(): Promise<() => Promise<void>> {
  const idle = async () => {};
  if (env.MAIL_SYNC === 'off') {
    console.log('[mail] Sync is off (MAIL_SYNC=off); mailboxes are not read or sent from this process.');
    return idle;
  }
  if (!keys) {
    console.log('[mail] MAIL_SECRET_KEY is not set, so mail sync is off and mailboxes cannot be added.');
    return idle;
  }
  if (!mailDbConfigured()) {
    console.log('[mail] SUPABASE_DB_URL is not set, so mail sync is off.');
    return idle;
  }
  if (env.NODE_ENV !== 'production' && !isLocalDatabase(process.env.SUPABASE_DB_URL ?? '')) {
    console.log('[mail] Mail sync is off here: outside production it only runs against a database on this machine.');
    return idle;
  }
  try {
    const [r] = await mailDb()<{ ready: boolean }[]>`select to_regclass('public.mail_accounts') is not null as ready`;
    if (!r?.ready) {
      console.log('[mail] The mail tables are not in this database yet (2026-12-09-mailboxes.sql), so mail sync is off.');
      return idle;
    }
  } catch (e) {
    console.log(`[mail] The mail database could not be reached (${e instanceof Error ? e.message : 'unknown error'}), so mail sync is off.`);
    return idle;
  }
  worker = createMailWorker(
    { db: mailDb(), provider, keys, clock: systemClock, push: connectMailPush },
    log,
  );
  const stop = worker.start(60_000, { idle: true });
  worker.kick();
  console.log('[mail] Mail sync started.');
  return async () => {
    await stop();
    await worker?.idle().catch(() => {});
    worker = null;
    await closeMailDb().catch(() => {});
  };
}
