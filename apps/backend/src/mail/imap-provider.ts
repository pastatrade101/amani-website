import { ImapFlow, type FetchMessageObject, type MessageStructureObject } from 'imapflow';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { checkPort, MailHostError, resolvePublicHost, type HostResolver } from './hosts';
import {
  MailConnectError,
  MailSendError,
  type DownloadedPart,
  type FolderState,
  type MailConnection,
  type MailProvider,
  type MailSession,
  type RemoteAddress,
  type RemoteFlags,
  type RemoteFolder,
  type RemoteMessage,
  type RemotePart,
  type ServerSettings,
  type SpecialUse,
} from './provider';

/*
 * IMAP (imapflow) to read and change mail, SMTP (nodemailer) to send it.
 *
 * Every connection:
 *   - resolves the host here and refuses private addresses (mail/hosts.ts),
 *     then connects to that checked address with the host name as the TLS
 *     server name, so the certificate is verified against the name and a
 *     second DNS answer cannot redirect the connection;
 *   - uses TLS from the first byte (993/465) or STARTTLS that must succeed
 *     (143/587): a server that drops STARTTLS is refused, never used in clear;
 *   - verifies the certificate (TLS 1.2 or newer), with no switch to skip it;
 *   - logs nothing: both libraries' loggers are off, so no command, password
 *     or message text reaches a log line.
 */

const TIMEOUTS = { connection: 20_000, greeting: 15_000, socket: 120_000 };
const TLS = { rejectUnauthorized: true, minVersion: 'TLSv1.2' as const };

const SPECIAL: Record<string, SpecialUse> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Archive': 'archive',
  '\\Junk': 'junk',
  '\\Trash': 'trash',
  '\\All': 'all',
  '\\Flagged': 'flagged',
};

const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'ERR_TLS_CERT_ALTNAME_INVALID', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_REVOKED',
]);

type Err = Error & { code?: string; authenticationFailed?: boolean; responseText?: string; command?: string; responseCode?: number; response?: string };

/** An error from either library, in words an admin can act on. */
export function describeConnectError(e: unknown, server: ServerSettings, kind: 'incoming' | 'outgoing'): MailConnectError {
  if (e instanceof MailConnectError) return e;
  if (e instanceof MailHostError) return new MailConnectError('address', e.message, false);
  const err = e as Err;
  const where = `${server.host}:${server.port}`;
  const code = err?.code ?? '';
  const msg = String(err?.message ?? '');
  if (err?.authenticationFailed || code === 'EAUTH' || /AUTHENTICATIONFAILED|authentication failed|invalid credentials|535/i.test(msg)) {
    return new MailConnectError(
      'auth',
      `The ${kind} server refused the username or password. Check both; if the mailbox uses two-step sign-in, create an app password for it.`,
      false,
    );
  }
  if (TLS_CODES.has(code) || /certificate|altname/i.test(msg)) {
    return new MailConnectError('tls', `The security certificate of ${server.host} is not valid for that name (${code || 'certificate check failed'}). Use the server name your provider gives.`, false);
  }
  if (code === 'ERR_SSL_WRONG_VERSION_NUMBER' || /wrong version number|ClosedAfterConnectTLS|STARTTLS/i.test(`${code} ${msg}`)) {
    return new MailConnectError(
      'tls',
      `${where} did not start a secure connection with the chosen encryption. Ports 993 and 465 use TLS; 143 and 587 use STARTTLS.`,
      false,
    );
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EDNS') {
    return new MailConnectError('address', `The server name ${server.host} was not found.`, code === 'EAI_AGAIN');
  }
  if (code === 'ECONNREFUSED') return new MailConnectError('connect', `Nothing answered on ${where}. Check the port.`, false);
  if (code === 'CONNECT_TIMEOUT' || code === 'GREETING_TIMEOUT' || code === 'ETIMEDOUT' || code === 'ETIMEOUT' || /timed? ?out/i.test(msg)) {
    return new MailConnectError('connect', `${where} did not answer in time. Check the server name and port, or try again later.`, true);
  }
  if (code === 'ECONNRESET' || code === 'EConnectionClosed' || code === 'NoConnection' || code === 'ECONNECTION' || code === 'EPIPE') {
    return new MailConnectError('connect', `${where} closed the connection. Check the port and encryption, or try again later.`, true);
  }
  // A server's own words, without anything we sent.
  const said = err?.responseText || err?.response;
  return new MailConnectError('protocol', `The ${kind} server answered: ${String(said || msg || 'an unknown error').slice(0, 200)}`, true);
}

const flagList = (f: Set<string> | undefined) => [...(f ?? [])];
const big = (v: bigint | number | undefined | null) => (v === undefined || v === null ? null : String(v));
const stripId = (v: string | undefined | null) => {
  const s = v?.trim().replace(/^<|>$/g, '').trim();
  return s ? s : null;
};
const addrs = (list: { name?: string; address?: string }[] | undefined): RemoteAddress[] =>
  (list ?? []).filter((a) => a.address).map((a) => ({ name: (a.name ?? '').trim(), address: a.address!.trim().toLowerCase() }));

/** Unfolded header values by lower-case name, from a raw header block. */
export function parseHeaderBlock(raw: Buffer | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw) return out;
  const text = raw.toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    if (!out.has(k)) out.set(k, line.slice(i + 1).trim());
  }
  return out;
}

/** Message-ids in a References or In-Reply-To value, without angle brackets. */
export function messageIds(v: string | undefined | null): string[] {
  return [...(v ?? '').matchAll(/<([^<>\s]+)>/g)].map((m) => m[1]!);
}

/** The leaves of a MIME tree; an attached message (message/rfc822) is one leaf, not opened. */
export function leafParts(node: MessageStructureObject | undefined): RemotePart[] {
  const out: RemotePart[] = [];
  const walk = (n: MessageStructureObject) => {
    const type = (n.type ?? 'application/octet-stream').toLowerCase();
    if (n.childNodes?.length && type !== 'message/rfc822') {
      for (const c of n.childNodes) walk(c);
      return;
    }
    const filename = n.dispositionParameters?.filename ?? n.parameters?.name ?? null;
    const disposition = n.disposition?.toLowerCase();
    out.push({
      part: n.part ?? '1',
      contentType: type,
      filename: filename ? String(filename).slice(0, 255) : type === 'message/rfc822' ? 'attached-message.eml' : null,
      size: n.size ?? null,
      contentId: stripId(n.id),
      disposition: disposition === 'inline' || disposition === 'attachment' ? disposition : null,
    });
  };
  if (node) walk(node);
  return out;
}

function toMessage(m: FetchMessageObject): RemoteMessage {
  const env = m.envelope ?? {};
  const h = parseHeaderBlock(m.headers);
  const auto = h.get('auto-submitted');
  const date = env.date ? new Date(env.date) : null;
  return {
    uid: m.uid,
    flags: flagList(m.flags),
    modseq: big(m.modseq),
    internalDate: m.internalDate ? new Date(m.internalDate) : null,
    size: m.size ?? null,
    messageId: stripId(env.messageId),
    inReplyTo: messageIds(env.inReplyTo)[0] ?? stripId(env.inReplyTo),
    references: messageIds(h.get('references')),
    date: date && !Number.isNaN(date.getTime()) ? date : null,
    subject: (env.subject ?? '').trim(),
    from: addrs(env.from),
    to: addrs(env.to),
    cc: addrs(env.cc),
    bcc: addrs(env.bcc),
    replyTo: addrs(env.replyTo),
    autoGenerated: (!!auto && auto.toLowerCase() !== 'no') || h.has('x-autoreply') || h.has('x-autorespond') || /^(auto_reply|bulk|junk)$/i.test(h.get('precedence') ?? ''),
    parts: leafParts(m.bodyStructure),
  };
}

class ImapSession implements MailSession {
  constructor(
    private readonly client: ImapFlow,
    readonly capabilities: string[],
  ) {}

  private async select(path: string) {
    if (this.client.mailbox && this.client.mailbox.path === path) return this.client.mailbox;
    return this.client.mailboxOpen(path);
  }

  async listFolders(): Promise<RemoteFolder[]> {
    const list = await this.client.list();
    return list.map((f) => ({
      path: f.path,
      name: f.name,
      delimiter: f.delimiter ?? null,
      specialUse: f.path.toUpperCase() === 'INBOX' ? 'inbox' : (f.specialUse && SPECIAL[f.specialUse]) || null,
      selectable: !f.flags.has('\\Noselect') && !f.flags.has('\\NonExistent'),
      subscribed: f.subscribed !== false, // DreamHost does not report it; a listed folder counts as subscribed
    }));
  }

  async openFolder(path: string): Promise<FolderState> {
    const mb = await this.client.mailboxOpen(path);
    return { uidValidity: Number(mb.uidValidity), uidNext: mb.uidNext, highestModseq: mb.noModseq ? null : big(mb.highestModseq), exists: mb.exists };
  }

  async searchUids(path: string, q: { since?: Date; uids?: string; header?: [string, string] }): Promise<number[]> {
    await this.select(path);
    const query: Record<string, unknown> = {};
    if (q.since) query.since = q.since;
    if (q.uids) query.uid = q.uids;
    if (q.header) query.header = { [q.header[0]]: q.header[1] };
    if (!Object.keys(query).length) query.all = true;
    const r = await this.client.search(query, { uid: true });
    return (r || []).sort((a, b) => a - b);
  }

  async fetchMessages(path: string, uids: number[]): Promise<RemoteMessage[]> {
    if (!uids.length) return [];
    await this.select(path);
    const rows = await this.client.fetchAll(
      uids.join(','),
      {
        uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true,
        headers: ['references', 'auto-submitted', 'x-autoreply', 'x-autorespond', 'precedence'],
      },
      { uid: true },
    );
    return rows.map(toMessage);
  }

  async fetchFlags(path: string, uids: string, changedSince?: string | null): Promise<RemoteFlags[]> {
    await this.select(path);
    const rows = await this.client.fetchAll(uids, { uid: true, flags: true }, { uid: true, ...(changedSince ? { changedSince: BigInt(changedSince) } : {}) });
    return rows.map((m) => ({ uid: m.uid, flags: flagList(m.flags), modseq: big(m.modseq) }));
  }

  async download(path: string, uid: number, part: string, maxBytes: number): Promise<DownloadedPart | null> {
    await this.select(path);
    const d = await this.client.download(String(uid), part, { uid: true, maxBytes });
    if (!d.content) return null;
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const c of d.content) {
        const b = c as Buffer;
        size += b.length;
        chunks.push(b);
        if (size >= maxBytes) break;
      }
    } catch (e) {
      if ((e as Err)?.code !== 'DownloadOverflow') throw e;
    }
    const content = Buffer.concat(chunks).subarray(0, maxBytes);
    return {
      content,
      contentType: d.meta.contentType ?? 'application/octet-stream',
      filename: d.meta.filename ?? null,
      truncated: size >= maxBytes && (d.meta.expectedSize ?? Infinity) > maxBytes,
    };
  }

  async addFlags(path: string, uids: number[], flags: string[]) {
    if (!uids.length) return;
    await this.select(path);
    await this.client.messageFlagsAdd(uids.join(','), flags, { uid: true });
  }

  async removeFlags(path: string, uids: number[], flags: string[]) {
    if (!uids.length) return;
    await this.select(path);
    await this.client.messageFlagsRemove(uids.join(','), flags, { uid: true });
  }

  async move(path: string, uids: number[], destination: string) {
    if (!uids.length) return null;
    await this.select(path);
    const r = await this.client.messageMove(uids.join(','), destination, { uid: true });
    return r && r.uidMap ? r.uidMap : null;
  }

  async expunge(path: string, uids: number[]) {
    if (!uids.length) return;
    await this.select(path);
    await this.client.messageDelete(uids.join(','), { uid: true });
  }

  async append(path: string, raw: Buffer, flags: string[], date?: Date) {
    const r = await this.client.append(path, raw, flags, date);
    return { uid: r && r.uid ? r.uid : null, uidValidity: r && r.uidValidity ? Number(r.uidValidity) : null };
  }

  async close() {
    try {
      await this.client.logout();
    } catch {
      this.client.close();
    }
  }
}

export function createImapProvider(resolve: HostResolver = resolvePublicHost): MailProvider {
  async function open(c: MailConnection, opts: { idle?: boolean } = {}): Promise<ImapFlow> {
    try {
      checkPort(c.imap.port);
      const r = await resolve(c.imap.host);
      const client = new ImapFlow({
        host: r.address,
        port: c.imap.port,
        servername: r.host,
        secure: c.imap.security === 'tls',
        ...(c.imap.security === 'starttls' ? { doSTARTTLS: true } : {}),
        auth: { user: c.username, pass: c.password },
        tls: TLS,
        logger: false,
        emitLogs: false,
        clientInfo: { name: 'Key2africa CMS' },
        disableAutoIdle: !opts.idle,
        connectionTimeout: TIMEOUTS.connection,
        greetingTimeout: TIMEOUTS.greeting,
        socketTimeout: opts.idle ? 35 * 60_000 : TIMEOUTS.socket,
      });
      // An error after connect would otherwise be an unhandled 'error' event.
      client.on('error', () => {});
      await client.connect();
      return client;
    } catch (e) {
      throw describeConnectError(e, c.imap, 'incoming');
    }
  }

  const capabilitiesOf = (client: ImapFlow) => [...(client.capabilities?.keys?.() ?? [])].map(String).sort();

  function transport(c: MailConnection, address: string, servername: string) {
    // nodemailer 6 reads `servername` (the TLS name checked against the
    // certificate, since we connect to the checked address) but its typings
    // leave it out.
    const options: SMTPTransport.Options & { servername: string } = {
      host: address,
      port: c.smtp.port,
      secure: c.smtp.security === 'tls',
      requireTLS: c.smtp.security === 'starttls',
      servername,
      tls: { ...TLS, servername },
      auth: { user: c.username, pass: c.password },
      connectionTimeout: TIMEOUTS.connection,
      greetingTimeout: TIMEOUTS.greeting,
      socketTimeout: 60_000,
      logger: false,
      debug: false,
    };
    return nodemailer.createTransport(options);
  }

  return {
    kind: 'imap',
    async connect(c) {
      const client = await open(c);
      return new ImapSession(client, capabilitiesOf(client));
    },
    async testIncoming(c) {
      const client = await open(c);
      try {
        const folders = await client.list();
        return { capabilities: capabilitiesOf(client), folders: folders.length };
      } catch (e) {
        throw describeConnectError(e, c.imap, 'incoming');
      } finally {
        await client.logout().catch(() => client.close());
      }
    },
    async testOutgoing(c) {
      try {
        checkPort(c.smtp.port);
        const r = await resolve(c.smtp.host);
        const t = transport(c, r.address, r.host);
        try {
          await t.verify();
        } finally {
          t.close();
        }
      } catch (e) {
        throw describeConnectError(e, c.smtp, 'outgoing');
      }
    },
    async send(c, envelope, raw) {
      let r;
      try {
        checkPort(c.smtp.port);
        r = await resolve(c.smtp.host);
      } catch (e) {
        throw new MailSendError(describeConnectError(e, c.smtp, 'outgoing').message, true, false);
      }
      const t = transport(c, r.address, r.host);
      try {
        const info = await t.sendMail({ envelope, raw });
        return {
          response: String(info.response ?? '').slice(0, 300),
          accepted: (info.accepted ?? []).map(String),
          rejected: (info.rejected ?? []).map(String),
        };
      } catch (e) {
        const err = e as Err;
        const described = describeConnectError(e, c.smtp, 'outgoing');
        if (typeof err.responseCode === 'number') {
          // The server answered with a refusal: the message was not accepted.
          const temporary = err.responseCode >= 400 && err.responseCode < 500;
          const why = described.stage === 'auth' ? described.message : `The outgoing server refused the message: ${String(err.response ?? err.message).slice(0, 200)}`;
          throw new MailSendError(why, true, temporary);
        }
        if (err.command === 'DATA' || err.command === 'API') {
          // Cut off while the message itself was going out: the server may have it.
          throw new MailSendError(`The connection broke while the message was being sent, so it may or may not have gone out (${described.message})`, false, false);
        }
        // Before the message was sent: connecting, securing or signing in.
        throw new MailSendError(described.message, true, described.retryable);
      } finally {
        t.close();
      }
    },
    async watch(c, path, onChange, onClose) {
      const client = await open(c, { idle: true });
      let stopped = false;
      client.on('exists', onChange);
      client.on('expunge', onChange);
      client.on('flags', onChange);
      client.on('close', () => {
        if (!stopped) onClose(null);
      });
      try {
        await client.mailboxOpen(path);
      } catch (e) {
        await client.logout().catch(() => client.close());
        throw describeConnectError(e, c.imap, 'incoming');
      }
      return async () => {
        stopped = true;
        await client.logout().catch(() => client.close());
      };
    },
  };
}
