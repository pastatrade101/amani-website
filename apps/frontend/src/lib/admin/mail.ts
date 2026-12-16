/*
 * The business mailboxes in the CMS (CMS → Mail), ported from Zamunda: the
 * shapes the API returns under /api/mail (snake_case, in the usual
 * { success, message, data } envelope), and the small helpers the mail screens
 * share. The calls themselves are `api.mail` in $lib/admin/api/client.
 *
 * Nothing here reads or judges mail content: no AI touches email.
 */

export type Security = 'tls' | 'starttls';
export type SyncWindow = '30d' | '90d' | '365d' | 'all';
export type AccountStatus = 'pending' | 'connected' | 'error' | 'paused';
export type Box = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'flagged' | 'assigned' | 'all';
export type ThreadStatus = 'open' | 'pending' | 'closed';
export type ComposeMode = 'new' | 'reply' | 'reply_all' | 'forward';
export type OutboxStatus = 'draft' | 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled';
export type MailAction = 'read' | 'unread' | 'flag' | 'unflag' | 'archive' | 'trash' | 'delete' | 'move' | 'spam' | 'not_spam';

/** A mailbox as GET /mail/overview gives it (the phone's shape: no server settings). */
export interface MailAccount {
  id: string;
  display_name: string;
  email_address: string;
  status: AccountStatus;
  last_synced_at: string | null;
  last_error: string | null;
  last_error_at?: string | null;
  unread: number;
  can_send: boolean;
  is_default: boolean;
  syncing: boolean;
  signature_text: string;
  /** True when the mailbox sends the designed signature card in place of its plain signature. */
  designed_signature?: boolean;
  /** Only in the CMS shape; read as "done" when absent. */
  backfill_done?: boolean;
  can_manage?: boolean;
}

/** A mailbox with its server settings, for managers (GET /mail/accounts/:id). Never a password. */
export interface MailAccountSettings extends MailAccount {
  signature_card?: SignatureCard | null;
  username: string;
  imap_host: string;
  imap_port: number;
  imap_security: Security;
  smtp_host: string;
  smtp_port: number;
  smtp_security: Security;
  sync_window: SyncWindow;
  sync_since: string | null;
  created_at?: string;
}

export interface MailFolder {
  id: string;
  account_id: string;
  path?: string;
  name: string;
  special_use: string | null;
  total: number;
  unread: number;
}

export interface MailOverview {
  configured: boolean;
  can_send: boolean;
  can_manage?: boolean;
  accounts: MailAccount[];
  folders: MailFolder[];
  outbox: Partial<Record<'queued' | 'sending' | 'failed' | 'draft', number>>;
}

export interface ThreadSummary {
  id: string;
  account_id: string;
  account_address: string;
  account_name: string;
  subject: string;
  snippet: string;
  participants: string[];
  message_count: number;
  unread_count: number;
  flagged: boolean;
  has_attachments: boolean;
  last_message_at: string | null;
  status: ThreadStatus;
  assigned_user_id: string | null;
  assigned_name: string | null;
  links: number;
}

export interface Addr {
  name: string;
  address: string;
}

export interface MailAttachment {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number | null;
  inline: boolean;
}

export interface MessageView {
  id: string;
  rfc_message_id?: string | null;
  from_name: string | null;
  from_address: string | null;
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  reply_to: Addr[];
  subject: string;
  sent_at: string | null;
  received_at: string;
  body_text: string;
  html: string | null;
  remote_images: number;
  images_shown: boolean;
  outbound: boolean;
  auto_generated?: boolean;
  draft: boolean;
  outbox_draft_id: string | null;
  seen: boolean;
  flagged: boolean;
  answered?: boolean;
  folders: { id: string; name: string; special_use: string | null }[];
  attachments: MailAttachment[];
}

export type EntityType = 'booking' | 'quotation';

export interface LinkView {
  id: string;
  entity_type: string;
  entity_id: string;
  label: string;
  detail: string | null;
  lead_reference?: string | null;
}

/** Records on file with exactly one of the conversation's addresses, not linked yet. */
export interface Suggestion {
  customer_id?: string;
  name: string | null;
  email: string;
  linked_customer?: boolean;
  leads?: { id: string; reference: string; status: string }[];
  bookings?: { id: string; reference?: string; label?: string; status: string }[];
  quotations?: { id: string; reference: string; status: string }[];
}

export interface ThreadNote {
  id: string;
  body: string;
  author_name: string | null;
  author_id?: string | null;
  created_at: string;
}

export interface ThreadOutboxRow {
  id: string;
  status: OutboxStatus;
  subject: string;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}

export interface ThreadDetail {
  thread: {
    id: string;
    account_id: string;
    account_address: string;
    account_name: string;
    subject: string;
    status: ThreadStatus;
    assigned_user_id: string | null;
    assigned_name: string | null;
    messages: MessageView[];
  };
  links: LinkView[];
  notes: ThreadNote[];
  outbox: ThreadOutboxRow[];
  can_send: boolean;
  suggestions: Suggestion[];
}

export interface MailUpload {
  id: string;
  filename: string;
  size_bytes: number;
  content_type?: string;
}

export interface OutboxItem {
  id: string;
  account_id: string;
  account_address: string;
  mode: ComposeMode;
  thread_id: string | null;
  reply_to_message_id: string | null;
  to_list: Addr[];
  cc_list: Addr[];
  bcc_list: Addr[];
  subject: string;
  body_text: string;
  upload_ids: string[];
  forward_attachment_ids: string[];
  status: OutboxStatus;
  attempts: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  next_attempt_at: string | null;
  uploads: MailUpload[];
}

export interface MailTemplate {
  id: string;
  name: string;
  subject: string;
  body_text: string;
  updated_at?: string;
}

export interface MailContact {
  name: string | null;
  address: string;
  source?: string;
}

export interface MailAssignee {
  user_id: string;
  full_name: string;
}

export interface LinkedThread {
  thread_id: string;
  account_address: string;
  subject: string;
  snippet: string;
  message_count: number;
  unread_count: number;
  last_message_at: string | null;
  via?: string;
}

export interface MailSetup {
  configured: boolean;
  site_mailboxes: { kind: string; address: string }[];
  windows: { value: SyncWindow; label: string }[];
}

export interface ConnectionTest {
  incoming: { ok: boolean; message: string };
  outgoing: { ok: boolean; message: string };
}

export interface MailMembers {
  members: { user_id: string; full_name?: string; email?: string; can_send: boolean }[];
  candidates: { user_id: string; full_name: string; email: string }[];
}

/** What POST /mail/send and /mail/drafts take (Zamunda's ComposeInput, snake_case). */
export interface ComposeBody {
  account_id: string;
  idempotency_key: string;
  mode: ComposeMode;
  reply_to_message_id?: string;
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  subject: string;
  body_text: string;
  upload_ids: string[];
  forward_attachment_ids: string[];
  draft_id?: string;
}

/** The mailbox fields the Mailboxes form sends. A password only when one was typed. */
export interface AccountBody {
  display_name: string;
  email_address: string;
  username: string;
  password?: string;
  imap_host: string;
  imap_port: number;
  imap_security: Security;
  smtp_host: string;
  smtp_port: number;
  smtp_security: Security;
  sync_window: SyncWindow;
  signature_text: string;
  /** The designed signature; null removes it. */
  signature_card?: SignatureCard | null;
}

// ── errors ──────────────────────────────────────────────────────────────────

type ErrorLike = { message?: unknown; status?: unknown; errors?: unknown };

/** The status of a failed API call, or 0 when it never reached the API. */
export const errorStatus = (e: unknown): number => {
  const s = (e as ErrorLike | null)?.status;
  return typeof s === 'number' ? s : 0;
};

/** The first machine-readable code the API sent with an error (open_lead_exists, maybe_sent …). */
export const errorCode = (e: unknown): string | null => {
  const list = (e as ErrorLike | null)?.errors;
  if (!Array.isArray(list)) return null;
  for (const item of list) {
    const code = (item as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && code) return code;
  }
  return null;
};

/** The first error item that carries this key, for details like the open enquiry's reference. */
export const errorDetail = (e: unknown): Record<string, unknown> | null => {
  const list = (e as ErrorLike | null)?.errors;
  if (!Array.isArray(list)) return null;
  const first = list.find((item) => item && typeof item === 'object');
  return (first as Record<string, unknown> | undefined) ?? null;
};

export const errorText = (e: unknown, fallback = 'That did not work. Check your connection and try again.'): string => {
  if (errorStatus(e) === 413) return 'That file is too large.';
  const m = (e as ErrorLike | null)?.message;
  return typeof m === 'string' && m && m !== 'API request failed.' ? m : fallback;
};

/**
 * The API is there but mail is not (yet): no route (404) or no tables or
 * service (503). The screens then show a calm "not set up yet" state instead
 * of an error.
 */
export const isNotSetUp = (e: unknown) => [404, 503].includes(errorStatus(e));

// ── views ───────────────────────────────────────────────────────────────────

export const BOXES: { box: Box; label: string }[] = [
  { box: 'inbox', label: 'Inbox' },
  { box: 'flagged', label: 'Flagged' },
  { box: 'assigned', label: 'Assigned to me' },
  { box: 'drafts', label: 'Drafts' },
  { box: 'sent', label: 'Sent' },
  { box: 'archive', label: 'Archive' },
  { box: 'junk', label: 'Junk' },
  { box: 'trash', label: 'Trash' },
  { box: 'all', label: 'All mail' }
];

export const THREAD_STATUS: Record<ThreadStatus, string> = { open: 'Open', pending: 'Waiting', closed: 'Done' };

export const formatAddr = (a: Addr) => (a.name ? `${a.name} <${a.address}>` : a.address);
export const shortAddr = (a: Addr) => a.name || a.address;

/** "10:42", "Tue", "3 Nov", "3 Nov 2025": short, in the reader's time zone. */
export function shortWhen(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (d.toDateString() === now.toDateString()) return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(d);
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 6 && days > 0) return new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(d);
  if (d.getFullYear() === now.getFullYear()) return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(d);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export const longWhen = (iso: string | null | undefined) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
    : '';

export function fileSize(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Attachments the API refuses (Zamunda's list); checked here too, so the person hears it before uploading. */
export const BLOCKED_FILES = /\.(exe|bat|cmd|com|scr|pif|msi|vbs|vbe|js|jse|wsf|wsh|ps1|jar|hta|cpl|reg|lnk)$/i;
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_MESSAGE_BYTES = 20 * 1024 * 1024;

/** A failed send whose delivery is unknown: retrying needs the person's confirmation. */
export const maybeSent = (error: string | null | undefined) => /may or may not/i.test(error ?? '');

/**
 * The document for a message's sandboxed frame: the HTML the API already
 * sanitised, under a policy that allows no scripts, no connections, and
 * pictures from the web only when the reader asked for them.
 */
export function frameDocument(html: string, remoteImages: boolean): string {
  const img = remoteImages ? 'data: https: http:' : 'data:';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'"><base target="_blank"><style>
html,body{margin:0;padding:0;background:#fff}
body{display:flow-root;font:14px/1.55 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#2b2722;overflow-wrap:anywhere;word-break:break-word}
img{max-width:100%;height:auto}
table{max-width:100%}
a{color:#39332b}
blockquote{margin:.5em 0;padding-left:.8em;border-left:2px solid #e2ddd2;color:#6b6358}
pre{white-space:pre-wrap}
</style></head><body>${html}</body></html>`;
}

/** Plain text split into what was written and the quoted part below it ("> " lines and "On … wrote:"). */
export function splitQuoted(text: string): { body: string; quoted: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const next = lines.slice(i + 1).filter((x) => x.trim());
    if (/^On .{6,200} wrote:\s*$/.test(l) && next.length && next.every((x) => x.startsWith('>'))) {
      cut = i;
      break;
    }
    if (l.startsWith('>') && lines.slice(i).filter((x) => x.trim()).every((x) => x.startsWith('>'))) {
      cut = i;
      break;
    }
  }
  return { body: lines.slice(0, cut).join('\n').trimEnd(), quoted: lines.slice(cut).join('\n').trim() };
}

export const replySubject = (s: string) => (/^re\s*:/i.test(s.trim()) ? s.trim() : `Re: ${s.trim()}`);
export const forwardSubject = (s: string) => `Fwd: ${s.trim().replace(/^((re|fwd?|aw|sv|wg)\s*:\s*)+/i, '')}`;

/** The signature block the composer puts under new text, with the quoted message under it. */
export const signatureBlock = (signature: string | null | undefined) => (signature?.trim() ? `\n\n-- \n${signature.trim()}` : '');

/** A username that cannot be a full address, for hosts whose username is the address (section 14 of the brief). */
export function usernameWarning(username: string, presetNeedsAddress: boolean): string | null {
  const u = username.trim();
  if (!u) return null;
  if (/\s/.test(u)) return 'A username has no spaces. This looks like a display name; use the full email address.';
  if (presetNeedsAddress && !u.includes('@')) return 'For this host the username is the full email address, including the @ and the domain.';
  return null;
}

/** Verified server settings for hosts we know (checked against the host's own documentation; never guessed). */
export const PRESETS = [
  {
    key: 'dreamhost',
    label: 'DreamHost',
    imap_host: 'imap.dreamhost.com',
    imap_port: 993,
    imap_security: 'tls' as Security,
    smtp_host: 'smtp.dreamhost.com',
    smtp_port: 465,
    smtp_security: 'tls' as Security,
    usernameIsAddress: true,
    note: "Mailboxes on key2africasafaris.com are hosted at DreamHost (the domain's MX records point to MailChannels, DreamHost's mail relay)."
  }
] as const;

export type PresetKey = (typeof PRESETS)[number]['key'] | 'custom';

/** The preset whose servers these are, or "custom". */
export function presetFor(s: Pick<MailAccountSettings, 'imap_host' | 'imap_port' | 'imap_security' | 'smtp_host' | 'smtp_port' | 'smtp_security'>): PresetKey {
  const p = PRESETS.find(
    (x) =>
      x.imap_host === s.imap_host.trim().toLowerCase() &&
      x.imap_port === Number(s.imap_port) &&
      x.imap_security === s.imap_security &&
      x.smtp_host === s.smtp_host.trim().toLowerCase() &&
      x.smtp_port === Number(s.smtp_port) &&
      x.smtp_security === s.smtp_security
  );
  return p?.key ?? 'custom';
}

export const SECURITY_LABEL: Record<Security, string> = { tls: 'SSL/TLS', starttls: 'STARTTLS' };

export const WINDOW_LABEL: Record<SyncWindow, string> = {
  '30d': 'the last 30 days',
  '90d': 'the last 90 days',
  '365d': 'the last 12 months',
  all: 'everything'
};

export const DEFAULT_WINDOWS: MailSetup['windows'] = [
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '365d', label: 'Last 12 months' },
  { value: 'all', label: 'Everything' }
];

// ── designed signature ──────────────────────────────────────────────────────

/** The branded card sent under mail from a mailbox. The API builds its HTML; links must be full https addresses. */
export interface SignatureCard {
  name: string;
  role: string;
  logo_url: string;
  website_url: string;
  whatsapp_url: string;
  reviews_url: string;
  plan_url: string;
  packages_url: string;
  countries: string;
  banner_text: string;
  banner_link_text: string;
  banner_url: string;
  office_address: string;
  directions_url: string;
  instagram_url: string;
  facebook_url: string;
}

const SITE = 'https://www.key2africasafaris.com';
const WHATSAPP = 'https://wa.me/255743900014';

/** A new card, filled with Key2africa's own links (Settings → Contact and Social, the site's pages). */
export const defaultSignatureCard = (name = ''): SignatureCard => ({
  name,
  role: 'Key2africa Safaris',
  logo_url: 'https://media.key2africasafaris.com/media/b532014b-2672-455e-8306-28d5ad5d0a06.png',
  website_url: SITE,
  whatsapp_url: WHATSAPP,
  reviews_url: 'https://www.tripadvisor.com/Attraction_Review-g297913-d26997963-Reviews-Key2Africa_Safaris-Arusha_Arusha_Region.html',
  plan_url: `${SITE}/plan-my-trip`,
  packages_url: `${SITE}/tours`,
  countries: 'Tanzania • Kenya • Uganda • Rwanda • Zanzibar',
  banner_text: 'Now planning 2027/28 Great Migration Safaris',
  banner_link_text: 'Ask us',
  banner_url: `${WHATSAPP}?text=${encodeURIComponent('Hello, I would like to ask about a 2027/28 Great Migration safari.')}`,
  office_address: 'House 01, Miami Road, Sanawari\nArusha 23101, Tanzania',
  directions_url: 'https://www.google.com/maps/search/?api=1&query=House+01+Miami+Road+Sanawari+Arusha+Tanzania',
  instagram_url: 'https://www.instagram.com/key2africasafaris/',
  facebook_url: 'https://www.facebook.com/key2africasafaris/'
});
