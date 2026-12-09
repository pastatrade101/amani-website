import { AppError } from '../utils/api-response';

/**
 * Makutano Connect — the central WhatsApp/booking infrastructure this site is a
 * tenant of (https://connect.makutano.co.tz).
 *
 * Two integrations live here, both gated by environment so the direct-to-Meta
 * paths remain the instant rollback:
 *
 *   WHATSAPP_TRANSPORT=makutano   outbound WhatsApp goes through Connect's API
 *                                 instead of this server calling Meta itself
 *   MAKUTANO_SYNC_BOOKINGS=on     public booking enquiries are dual-written to
 *                                 Connect (fire-and-forget, never blocks)
 *
 * The API key is server-only. Nothing from this file is importable by the
 * frontend, and the key never appears in a response or a log.
 */

const apiUrl = (): string => (process.env.MAKUTANO_API_URL ?? '').replace(/\/+$/, '');
const apiKey = (): string => process.env.MAKUTANO_API_KEY ?? '';

const configured = (): boolean => Boolean(apiUrl() && apiKey());

/** This site has a Makutano Connect URL and key, whatever it uses them for. */
export const connectConfigured = configured;

/** Outbound WhatsApp routes through Connect only when explicitly switched on. */
export const connectTransportEnabled = (): boolean =>
  configured() && process.env.WHATSAPP_TRANSPORT === 'makutano';

/** Booking enquiries dual-write to Connect only when explicitly switched on. */
export const connectBookingSyncEnabled = (): boolean =>
  configured() && process.env.MAKUTANO_SYNC_BOOKINGS === 'on';

type Envelope<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

const post = async <T>(
  path: string,
  body: unknown,
  { idempotencyKey, timeoutMs = 25_000 }: { idempotencyKey?: string; timeoutMs?: number } = {}
): Promise<T> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiUrl()}/api/v1${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const payload = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!payload) throw new AppError(`Makutano Connect returned a non-JSON response (HTTP ${res.status}).`, 502);
    if (!payload.success) {
      // Shape matches describeSendFailure's expectations: message + a coded first error.
      // Connect refusing THIS SERVER's key is an integration fault, not the
      // admin's session ending: passed through as 401 it would sign the person
      // out of the admin and the phone app for something only the server's
      // configuration can fix.
      const keyRefused = res.status === 401 || res.status === 403;
      throw new AppError(
        keyRefused ? `Makutano Connect refused this website's key: ${payload.error.message}` : payload.error.message,
        keyRefused ? 502 : res.status,
        [{ code: payload.error.code }]
      );
    }
    return payload.data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new AppError(timedOut ? 'Makutano Connect timed out.' : 'Makutano Connect is unreachable.', 504);
  } finally {
    clearTimeout(timer);
  }
};

type ConnectSendResult = { id: string; waMessageId: string; status: string };

type ConnectContent =
  | { type: 'text'; text: string; previewUrl?: boolean }
  | { type: 'template'; templateName: string; language: string; components?: unknown[] };

/**
 * Send one WhatsApp message through Connect, synchronously. dispatch:'sync'
 * makes Connect perform the Meta call inside the request and hand back the real
 * wamid — which the inbox threads statuses on — preserving this codebase's
 * "no message id means the send failed" contract exactly.
 */
export const sendViaConnect = async (
  to: string,
  content: ConnectContent
): Promise<{ waMessageId: string; raw: Record<string, unknown> }> => {
  const result = await post<ConnectSendResult>('/whatsapp/messages', { to, content, dispatch: 'sync' });
  if (!result.waMessageId) throw new AppError('Makutano Connect accepted the send but returned no message id.', 502);
  return { waMessageId: result.waMessageId, raw: result as unknown as Record<string, unknown> };
};

/**
 * Dual-write a stored booking enquiry to Connect. Fire-and-forget: every
 * failure is logged and swallowed, because the local row is already safe and
 * the traveller's submission must never fail on an infrastructure hop.
 *
 * The local row id doubles as the Idempotency-Key, so retries and double
 * invocations cannot create two enquiries in Connect. Connect's own WhatsApp
 * acknowledgement is disabled — this site already sends one.
 */
export const syncBookingToMakutano = async (booking: Record<string, unknown>): Promise<void> => {
  if (!connectBookingSyncEnabled()) return;
  try {
    const fullName = String(booking.full_name ?? '').trim();
    const [firstName, ...rest] = fullName.split(/\s+/);
    const travelDate = String(booking.travel_date ?? '').slice(0, 10);
    const estimated = booking.estimated_amount == null ? null : Number(booking.estimated_amount);

    await post(
      '/booking-requests',
      {
        customer: {
          firstName: firstName || 'Traveller',
          lastName: rest.join(' '),
          email: String(booking.email ?? '') || null,
          phone: String(booking.phone ?? '') || null,
          whatsappPhone: String(booking.phone ?? '') || null
        },
        source: 'WEBSITE',
        currency: String(booking.currency ?? 'USD'),
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(travelDate) ? `${travelDate}T00:00:00.000Z` : null,
        adults: Number(booking.number_of_adults ?? 1) || 1,
        children: Number(booking.number_of_children ?? 0) || 0,
        estimatedTotal: estimated && estimated > 0 ? estimated.toFixed(2) : null,
        notes:
          [String(booking.message ?? ''), String(booking.special_requests ?? '')].filter(Boolean).join('\n\n') || null,
        externalReference: String(booking.booking_code ?? booking.id ?? ''),
        externalSource: 'key2africa',
        metadata: {
          key2africa_booking_id: String(booking.id ?? ''),
          key2africa_source: String(booking.source ?? ''),
          lead_context: (booking.lead_context as Record<string, unknown>) ?? null
        },
        sendAcknowledgement: false
      },
      { idempotencyKey: `gf-booking-${String(booking.id ?? booking.booking_code ?? '')}` }
    );
  } catch (error) {
    console.error('[makutano-connect] booking sync failed (local booking unaffected):', (error as Error).message);
  }
};

/** Quotation mirroring dual-writes only when explicitly switched on. */
/**
 * The source deleted an enquiry — tell Connect.
 *
 * syncBookingToMakutano only ever posts enquiries that EXIST, so without this a
 * deletion here leaves a row on Connect's work list that nothing can clear.
 * Keyed on the same booking_code the create used, since that is what Connect
 * stored as external_reference.
 */
export const deleteBookingFromMakutano = async (booking: Record<string, unknown>): Promise<void> => {
  if (!connectBookingSyncEnabled()) return;
  const reference = String(booking.booking_code ?? booking.id ?? '');
  if (!reference) return;
  try {
    await del(`/booking-requests/mirror/${encodeURIComponent(reference)}`);
  } catch (error) {
    console.error('[makutano-connect] enquiry delete sync failed (local record unaffected):', (error as Error).message);
  }
};

/**
 * A booking changed here — status, money, or an amendment applied to it.
 *
 * syncBookingToMakutano posts the enquiry once, when it is created, and that
 * was the only thing Connect ever heard. Its copy then froze while the real
 * record went on being confirmed, paid and amended.
 *
 * Update-only on Connect's side: a status change for a reference it never
 * mirrored is ignored rather than turning into a new lead in somebody's inbox.
 */
export const syncBookingChangeToMakutano = async (
  booking: Record<string, unknown>,
  amendment?: { summary?: string | null; priceEffect?: string | null; state?: string | null }
): Promise<void> => {
  if (!connectBookingSyncEnabled()) return;
  const reference = String(booking.booking_code ?? booking.id ?? '');
  if (!reference) return;
  try {
    const total = booking.estimated_amount == null ? null : Number(booking.estimated_amount);
    await put('/booking-requests/mirror', {
      externalReference: reference,
      externalSource: 'key2africa',
      status: booking.status ? String(booking.status) : null,
      paymentStatus: booking.payment_status ? String(booking.payment_status) : null,
      estimatedTotal: total && total > 0 ? total.toFixed(2) : null,
      currency: booking.currency ? String(booking.currency) : null,
      amendment: amendment ?? null
    });
  } catch (error) {
    console.error('[makutano-connect] booking change sync failed (local booking unaffected):', (error as Error).message);
  }
};

export const connectQuotationSyncEnabled = (): boolean =>
  configured() && process.env.MAKUTANO_SYNC_QUOTATIONS === 'on';

/**
 * DELETE, checked the same way post/put are.
 *
 * Deliberately not fire-and-forget: an unchecked write is what created this
 * problem in the first place. A 404, a 401 or an expired key must not read as
 * success — syncQuotationToMakutano's catch logs whatever this throws.
 */
const del = async (path: string): Promise<void> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${apiUrl()}/api/v1${path}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey()}` },
      signal: controller.signal
    });
    const payload = (await res.json().catch(() => null)) as Envelope<unknown> | null;
    if (!payload) throw new AppError(`Makutano Connect returned a non-JSON response (HTTP ${res.status}).`, 502);
    if (!payload.success) throw new AppError(payload.error.message, res.status, [{ code: payload.error.code }]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new AppError(timedOut ? 'Makutano Connect timed out.' : 'Makutano Connect is unreachable.', 504);
  } finally {
    clearTimeout(timer);
  }
};

const put = async <T>(path: string, body: unknown): Promise<T> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${apiUrl()}/api/v1${path}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const payload = (await res.json().catch(() => null)) as
      | { success: true; data: T }
      | { success: false; error: { code: string; message: string } }
      | null;
    if (!payload) throw new AppError(`Makutano Connect returned a non-JSON response (HTTP ${res.status}).`, 502);
    if (!payload.success) throw new AppError(payload.error.message, res.status, [{ code: payload.error.code }]);
    return payload.data;
  } finally {
    clearTimeout(timer);
  }
};

/** Map this codebase's quotation statuses onto Connect's vocabulary. */
const QUOTATION_STATUS_MAP: Record<string, 'DRAFT' | 'SENT' | 'VIEWED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED'> = {
  draft: 'DRAFT',
  sent: 'SENT',
  viewed: 'VIEWED',
  // Connect has no vocabulary for the negotiation loop. Both states are mapped
  // to the nearest truthful one it does understand rather than being invented
  // on its side: a quotation awaiting our revision has been seen, and one we
  // have revised but not yet sent is a draft again.
  changes_requested: 'VIEWED',
  revised: 'DRAFT',
  accepted: 'ACCEPTED',
  declined: 'DECLINED',
  expired: 'EXPIRED'
};

/**
 * Mirror a quotation's CURRENT state to Makutano Connect. Fire-and-forget from every
 * lifecycle point (create, update, send, view, accept, decline, admin override): the
 * endpoint upserts by quote_code, so ordering and replays are harmless. Failures are
 * logged and swallowed — the quotation's real lifecycle must never depend on the hop.
 */
export const syncQuotationToMakutano = async (quotation: Record<string, unknown>): Promise<void> => {
  if (!connectQuotationSyncEnabled()) return;
  try {
    // A deleted quotation is mirrored AS DELETED, not skipped.
    //
    // Skipping meant Connect was only ever told about quotations that still
    // existed, so deleting sixteen here left sixteen on Connect's work list
    // with nothing able to clear them. Reachable only because deleteQuotation
    // now calls this — the guard alone was dead code.
    if (quotation.deleted_at) {
      await del(`/quotations/mirror/${encodeURIComponent(String(quotation.quote_code ?? quotation.id))}`);
      return;
    }
    const status = QUOTATION_STATUS_MAP[String(quotation.status ?? 'draft')] ?? 'DRAFT';
    const [firstName, ...rest] = String(quotation.customer_name ?? '').trim().split(/\s+/);
    const items = Array.isArray(quotation.items) ? (quotation.items as Array<Record<string, unknown>>) : [];

    await put('/quotations/mirror', {
      externalReference: String(quotation.quote_code ?? quotation.id),
      externalSource: 'key2africa',
      customer: {
        firstName: firstName || 'Traveller',
        lastName: rest.join(' '),
        email: String(quotation.customer_email ?? '') || null,
        phone: String(quotation.customer_phone ?? '') || null,
        whatsappPhone: String(quotation.customer_phone ?? '') || null
      },
      legacyBookingRequestId: quotation.booking_request_id ? String(quotation.booking_request_id) : null,
      title: String(quotation.title ?? '') || null,
      status,
      currency: String(quotation.currency ?? 'USD'),
      total: Number(quotation.total_amount ?? 0).toFixed(2),
      items: items.map((i) => ({ label: String(i.label ?? ''), amount: Number(i.amount ?? 0) })),
      adults: Number(quotation.adults ?? 1) || 1,
      children: Number(quotation.children ?? 0) || 0,
      travelDate: quotation.travel_date ? String(quotation.travel_date) : null,
      validUntil: quotation.valid_until ? String(quotation.valid_until) : null,
      notes: String(quotation.notes ?? '') || null,
      sentAt: quotation.sent_at ? String(quotation.sent_at) : null,
      viewedAt: quotation.viewed_at ? String(quotation.viewed_at) : null,
      acceptedAt: quotation.accepted_at ? String(quotation.accepted_at) : null,
      declinedAt: quotation.declined_at ? String(quotation.declined_at) : null,
      declineReason: String(quotation.decline_reason ?? '') || null,
      createdAt: quotation.created_at ? String(quotation.created_at) : null
    });
  } catch (error) {
    console.error('[makutano-connect] quotation sync failed (local quotation unaffected):', (error as Error).message);
  }
};

// ── Templates ───────────────────────────────────────────────────────────────

/** GET, checked the same way post is; a refused key is 502, never the admin's 401. */
const get = async <T>(path: string, { timeoutMs = 25_000 }: { timeoutMs?: number } = {}): Promise<T> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiUrl()}/api/v1${path}`, {
      headers: { Authorization: `Bearer ${apiKey()}` },
      signal: controller.signal
    });
    const payload = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!payload) throw new AppError(`Makutano Connect returned a non-JSON response (HTTP ${res.status}).`, 502);
    if (!payload.success) {
      const keyRefused = res.status === 401 || res.status === 403;
      throw new AppError(
        keyRefused ? `Makutano Connect refused this website's key: ${payload.error.message}` : payload.error.message,
        keyRefused ? 502 : res.status,
        [{ code: payload.error.code }]
      );
    }
    return payload.data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new AppError(timedOut ? 'Makutano Connect timed out.' : 'Makutano Connect is unreachable.', 504);
  } finally {
    clearTimeout(timer);
  }
};

export type ConnectTemplate = {
  name: string;
  language: string;
  category: string | null;
  status: string;
  enabled?: boolean;
  variables?: string[];
  variableCount?: number;
  body: string | null;
  rejectedReason: string | null;
  lastSyncedAt: string | null;
};

/**
 * The templates on this site's WhatsApp account, as Makutano Connect holds
 * them. Connect owns the account and its token; this site only reads.
 */
export const listConnectTemplates = (): Promise<ConnectTemplate[]> => get<ConnectTemplate[]>('/whatsapp/templates');

/**
 * Ask Connect to refresh its copy from Meta. Connect runs it as a background
 * job, so what listConnectTemplates returns right after may still be the
 * previous copy; Meta's status webhooks keep that copy current in between.
 */
export const refreshConnectTemplates = async (): Promise<void> => {
  await post('/whatsapp/templates', {});
};

// ── Chats ───────────────────────────────────────────────────────────────────

/**
 * Whether this site can take Connect's signed events: a signing secret is set.
 * Without it the webhook refuses everything, so travellers' messages that
 * reach Connect would never be shown here.
 */
export const connectWebhookConfigured = (): boolean => Boolean(process.env.CONNECT_WEBHOOK_SECRET);

export type ConnectConnection = {
  connected: boolean;
  connection: {
    status: string;
    displayPhoneNumber: string | null;
    businessName: string | null;
    connectedAt: string | null;
    lastWebhookAt: string | null;
    lastSuccessfulSendAt: string | null;
    lastErrorAt: string | null;
    lastErrorCode: string | null;
  } | null;
};

/** The number Connect sends from for this site, with nothing secret in it. */
export const getConnectConnection = (timeoutMs = 8_000): Promise<ConnectConnection> =>
  get<ConnectConnection>('/whatsapp/connection', { timeoutMs });

/**
 * The name Connect holds for a contact, or null. WhatsApp profile names reach
 * Connect but are not in its message event, so this is the only way to show a
 * new chat under a name rather than a bare number. Best-effort by design: a
 * slow or refused lookup costs the name, never the message.
 */
export const getConnectCustomerName = async (customerId: string): Promise<string | null> => {
  try {
    const customer = await get<{ firstName?: string | null; lastName?: string | null }>(
      `/customers/${encodeURIComponent(customerId)}`,
      { timeoutMs: 4_000 }
    );
    const name = [customer?.firstName, customer?.lastName]
      .map((part) => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean)
      .join(' ');
    return name || null;
  } catch {
    return null;
  }
};

export type ConnectMessage = {
  id: string;
  direction: string;
  type: string | null;
  body: string | null;
  toAddress: string | null;
  waMessageId: string | null;
  /** Set when a person typed it in Connect; null for automated and API sends. */
  sentByUserId: string | null;
  createdAt: string | null;
};

/**
 * One message from a Connect conversation — used for a reply the team sent
 * from Connect's own inbox, whose status event says it went out but not what
 * it said. Looks only at the newest page: such an event is about a message
 * sent moments ago. Throws when Connect cannot be asked, so the caller can
 * have the event redelivered rather than record a reply with no words in it.
 */
export const findConnectMessage = async (conversationId: string, messageId: string): Promise<ConnectMessage | null> => {
  const items = await get<ConnectMessage[]>(
    `/conversations/${encodeURIComponent(conversationId)}/messages?limit=50`,
    { timeoutMs: 5_000 }
  );
  return (Array.isArray(items) ? items : []).find((message) => message?.id === messageId) ?? null;
};

// ── Makutano Sites app notifications ─────────────────────────────────────────
//
// The phone app's push tokens live in Connect, which also holds the Firebase
// key and does the sending; this site registers its staff's phones and asks
// Connect to push when something happens here (site-app-push.service.ts).

export type SiteAppTopic = 'enquiries' | 'quotes' | 'chats' | 'mail';

export type SiteAppDevice = {
  token: string;
  platform: 'android' | 'ios';
  deviceName?: string | null;
  /** This site's own admin_users id for the person signed in on the phone. */
  siteUserId: string;
  topics: SiteAppTopic[];
};

export type SiteAppPush = {
  topic: SiteAppTopic;
  title: string;
  body: string;
  /** What a tap opens in the app. */
  target: { type: 'lead' | 'quote' | 'chat' | 'mail_thread' | 'mail_inbox'; id: string };
  /** Only these people's phones. */
  siteUserIds?: string[];
  /** A later push with the same tag replaces this one on the phone. */
  tag?: string;
};

export const registerSiteAppDevice = (device: SiteAppDevice): Promise<{ topics: SiteAppTopic[] }> =>
  post<{ topics: SiteAppTopic[] }>('/site-app/devices', device, { timeoutMs: 8_000 });

export const removeSiteAppDevice = async (token: string): Promise<boolean> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(`${apiUrl()}/api/v1/site-app/devices`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller.signal
    });
    const payload = (await res.json().catch(() => null)) as Envelope<{ removed: boolean }> | null;
    if (!payload) throw new AppError(`Makutano Connect returned a non-JSON response (HTTP ${res.status}).`, 502);
    if (!payload.success) throw new AppError(payload.error.message, res.status >= 500 ? 502 : res.status, [{ code: payload.error.code }]);
    return Boolean(payload.data.removed);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new AppError(timedOut ? 'Makutano Connect timed out.' : 'Makutano Connect is unreachable.', 504);
  } finally {
    clearTimeout(timer);
  }
};

/** Send with an Idempotency-Key, so a retry never buzzes a phone twice. */
export const pushSiteApp = (push: SiteAppPush, idempotencyKey: string): Promise<{ devices: number; sent: number; pruned: number }> =>
  post<{ devices: number; sent: number; pruned: number }>('/site-app/push', push, { idempotencyKey, timeoutMs: 20_000 });
