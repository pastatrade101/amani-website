import app from './app';
import { env } from './config/env';
import { loadRolePermissions, syncPermissionKeys } from './services/permissions.service';
import { startExchangeRateScheduler } from './services/exchange-rate-scheduler.service';
import { startMailWorker } from './mail/startup';

// The business mailboxes' sync and sending (src/mail), started once the API
// listens and stopped on SIGTERM so IMAP connections close cleanly.
let stopMail: (() => Promise<void>) | null = null;

// Start serving immediately so health checks pass even if the database is slow
// or briefly unreachable at boot. The role→permission map uses built-in defaults
// until the background hydration below completes, after which saved permission
// edits take effect.
app.listen(env.PORT, () => {
  console.log(`Tour website API running at http://localhost:${env.PORT}`);
  void startMailWorker()
    .then((stop) => {
      stopMail = stop;
    })
    .catch((error: unknown) => console.error('[mail] Mail sync did not start:', error instanceof Error ? error.message : error));
});

process.once('SIGTERM', () => {
  const done = () => process.exit(0);
  // At most five seconds for the mail worker to close its connections.
  setTimeout(done, 5_000).unref();
  void (stopMail?.() ?? Promise.resolve()).catch(() => {}).finally(done);
});

void syncPermissionKeys().then(loadRolePermissions);
startExchangeRateScheduler();
