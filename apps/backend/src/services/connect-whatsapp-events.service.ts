import { supabase } from '../config/supabase';
import { toWaId } from './whatsapp-client.service';
import { findConnectMessage, getConnectCustomerName } from './makutano-connect.service';
import type { ConnectMessage } from './makutano-connect.service';
import { deliveryPatch } from './whatsapp-delivery';
import {
  linkQuotationMentioned,
  notePaymentClaim,
  recordConversationMessage,
  resolveConversation,
  touchConversation,
  upsertContact
} from './whatsapp-inbox.service';

/**
 * WhatsApp chats arriving through Makutano Connect.
 *
 * When the business's number lives in Connect, Meta's webhooks go to Connect,
 * not here. Connect turns them into its own signed events — message.received
 * for a traveller writing in, message.sent/delivered/read/failed for what
 * happened to a message — and this writes them into the same records the
 * direct-from-Meta path writes: whatsapp_contacts, an ai_conversations thread,
 * ai_messages turns and whatsapp_messages transport rows. So the website admin
 * and the phone app show one inbox whichever way the number is connected.
 *
 * Idempotency keys are shared with the direct path wherever the same fact can
 * arrive by both doors (a status is keyed by Meta's wamid either way), so a
 * report delivered twice — or once by each door — is applied once.
 *
 * Returning 'retry' answers Connect with a 503 so it redelivers later. That is
 * reserved for "not yet": a failure to record, Connect not answering a lookup,
 * or a status for a send this site may still be finishing.
 */

export type ConnectEventOutcome = {
  outcome: 'applied' | 'duplicate' | 'ignored' | 'retry';
  detail: string;
};

export type ConnectInbound = {
  kind: 'inbound';
  messageId: string;
  conversationId: string | null;
  customerId: string | null;
  waId: string;
  type: string;
  text: string | null;
  contactName: string | null;
  buttonPayload: string | null;
  waMessageId: string | null;
};

export type DeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed';

export type ConnectStatus = {
  kind: 'status';
  status: DeliveryStatus;
  messageId: string | null;
  conversationId: string | null;
  to: string | null;
  waMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
};

export type ParsedConnectMessageEvent = ConnectInbound | ConnectStatus | { kind: 'invalid'; reason: string };

const STATUS_EVENTS: Record<string, DeliveryStatus> = {
  'message.sent': 'sent',
  'message.delivered': 'delivered',
  'message.read': 'read',
  'message.failed': 'failed'
};

/**
 * How long a status for a message this site has no row for is treated as
 * "the send may still be finishing". A send through Connect records its row
 * the moment Connect answers, and Meta's first report reaches Connect a second
 * or more after that, so a status for one of this site's own sends almost
 * never arrives first — but when it does, Connect's first redelivery (about a
 * minute later) finds the row. Past this window the message is taken to have
 * been sent from Connect itself, and is shown here as such.
 */
export const STATUS_GRACE_MS = 45_000;

export const isConnectMessageEvent = (eventType: string): boolean => eventType.startsWith('message.');

const str = (value: unknown, max: number): string | null => {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw ? raw.slice(0, max) : null;
};

/** A WhatsApp id: the international number as digits, nothing else. */
const waIdOf = (value: unknown): string | null => {
  const digits = typeof value === 'string' || typeof value === 'number' ? toWaId(String(value)) : '';
  return /^\d{7,15}$/.test(digits) ? digits : null;
};

/**
 * Read one of Connect's message events into a shape this site can act on, or
 * say why it cannot. Pure, so what Connect's payload must look like is pinned
 * by tests rather than discovered in production.
 *
 * Fields Connect does not send today (contactName, buttonPayload, waMessageId
 * on message.received) are read when present, so adding them on Connect's side
 * improves this without a change here.
 */
export const parseConnectMessageEvent = (
  eventType: string,
  data: Record<string, unknown>
): ParsedConnectMessageEvent => {
  if (eventType === 'message.received') {
    const messageId = str(data.messageId ?? data.message_id, 120);
    if (!messageId) return { kind: 'invalid', reason: 'message.received without a message id.' };
    const waId = waIdOf(data.from);
    if (!waId) return { kind: 'invalid', reason: 'message.received without a usable sender number.' };
    return {
      kind: 'inbound',
      messageId,
      conversationId: str(data.conversationId, 120),
      customerId: str(data.customerId, 120),
      waId,
      type: str(data.type, 40) ?? 'text',
      text: str(data.text, 4096),
      contactName: str(data.contactName, 120),
      buttonPayload: str(data.buttonPayload, 256),
      waMessageId: str(data.waMessageId, 200)
    };
  }

  const status = STATUS_EVENTS[eventType];
  if (!status) return { kind: 'invalid', reason: `${eventType} is not a message event this site handles.` };

  return {
    kind: 'status',
    status,
    messageId: str(data.messageId ?? data.message_id, 120),
    conversationId: str(data.conversationId, 120),
    to: waIdOf(data.to),
    waMessageId: str(data.waMessageId, 200),
    errorCode: status === 'failed' ? str(data.errorCode, 60) : null,
    errorMessage: status === 'failed' ? str(data.errorMessage, 500) : null
  };
};

/** What the team reads for an inbound message — the same words the direct path shows. */
export const inboundContent = (type: string, text: string | null): string =>
  text ?? `[${type || 'unsupported'} message]`;

/** What the team reads for a message sent from Connect. Connect stores the rendered words. */
export const outboundContent = (message: Pick<ConnectMessage, 'body' | 'type'>): string =>
  (typeof message.body === 'string' && message.body.trim()) || `[${message.type || 'message'}]`;

/** Whether an event is young enough that a missing row may simply not be written yet. */
export const isWithinGrace = (occurredAt: unknown, now: number, graceMs = STATUS_GRACE_MS): boolean => {
  const at = typeof occurredAt === 'string' ? Date.parse(occurredAt) : NaN;
  // An event that does not say when it happened cannot be waited on for ever.
  if (!Number.isFinite(at)) return false;
  return now - at < graceMs;
};

// ── Writing ─────────────────────────────────────────────────────────────────

/** The same claim table the direct path uses, so both doors share one memory. */
const claim = async (key: string, type: string, payload: Record<string, unknown>): Promise<boolean> => {
  const { error } = await supabase.from('whatsapp_webhook_events').insert({ event_key: key, event_type: type, payload });
  if (error && (error as { code?: string }).code === '23505') return false;
  if (error) throw error;
  return true;
};

const release = async (key: string): Promise<void> => {
  try {
    await supabase.from('whatsapp_webhook_events').delete().eq('event_key', key);
  } catch {
    // A stuck claim only costs the redelivery; it must not mask the real outcome.
  }
};

const retry = (detail: string): ConnectEventOutcome => ({ outcome: 'retry', detail });

/** A traveller wrote in. */
const receive = async (event: ConnectInbound): Promise<ConnectEventOutcome> => {
  // Keyed by Meta's own id when Connect passes it on, so a message that also
  // reached this site directly is not recorded twice.
  const key = event.waMessageId ? `msg:${event.waMessageId}` : `connect:msg:${event.messageId}`;
  if (!(await claim(key, 'message', { source: 'makutano_connect', connect_message_id: event.messageId }))) {
    return { outcome: 'duplicate', detail: 'Already recorded.' };
  }

  let contact;
  let conversationId: string;
  let content: string;
  try {
    // Connect's event carries no name, so a new chat would show as a bare
    // number. Ask Connect once — only while this site has no name for them.
    let name = event.contactName;
    if (!name && event.customerId) {
      const { data: known } = await supabase
        .from('whatsapp_contacts')
        .select('profile_name')
        .eq('wa_id', event.waId)
        .maybeSingle();
      if (!known?.profile_name) name = await getConnectCustomerName(event.customerId);
    }

    contact = await upsertContact(event.waId, name ?? undefined, true);
    conversationId = await resolveConversation(contact);
    content = inboundContent(event.type, event.text);

    const aiMessageId = await recordConversationMessage(conversationId, 'user', content, {
      message_type: event.type,
      connect_message_id: event.messageId,
      via: 'makutano_connect',
      ...(event.waMessageId ? { wa_message_id: event.waMessageId } : {})
    });
    // Nothing of the message was kept, so nothing would be shown: give the claim
    // back and have Connect deliver it again.
    if (!aiMessageId) throw new Error('The message could not be recorded.');

    const { error } = await supabase.from('whatsapp_messages').insert({
      // Without Meta's id the transport row needs a stand-in, because the column
      // is NOT NULL UNIQUE. `connect:` cannot collide with a wamid, and an
      // inbound row is never looked up by a status report anyway.
      wa_message_id: event.waMessageId ?? `connect:${event.messageId}`,
      contact_id: contact.id,
      conversation_id: conversationId,
      ai_message_id: aiMessageId,
      direction: 'inbound',
      message_type: event.type,
      status: 'delivered',
      delivered_at: new Date().toISOString(),
      // Where it came from, not what it said: the words are in ai_messages.
      payload: {
        source: 'makutano_connect',
        connect_message_id: event.messageId,
        connect_conversation_id: event.conversationId,
        type: event.type
      }
    });
    if (error && (error as { code?: string }).code !== '23505') {
      console.error('[connect-whatsapp] inbound transport row not written:', (error as { code?: string }).code ?? 'unknown');
    }
  } catch (error) {
    await release(key);
    console.error('[connect-whatsapp] inbound message not recorded:', error instanceof Error ? error.message : 'unknown');
    return retry('The message could not be recorded yet.');
  }

  // Context, best-effort, exactly as the direct path does it.
  await touchConversation(conversationId);
  await linkQuotationMentioned(content, conversationId);
  // Only a tap counts as "I have paid" — the same rule as the direct path,
  // where typing those words is a message, not a claim.
  const tapped = event.type === 'button' || event.type === 'interactive';
  await notePaymentClaim(
    tapped ? { type: event.type, button: { text: event.text ?? undefined, payload: event.buttonPayload ?? undefined } } : { type: event.type },
    contact,
    conversationId
  );

  return { outcome: 'applied', detail: 'Message recorded.' };
};

/**
 * A message the team sent from Connect itself — its inbox, its phone app, or
 * one of its automations. The status says it went out; Connect is asked what
 * it said, and it joins the thread so the website shows both sides.
 */
const mirrorConnectSend = async (event: ConnectStatus, statusKey: string): Promise<ConnectEventOutcome> => {
  if (!event.messageId || !event.conversationId || !event.waMessageId) {
    return { outcome: 'ignored', detail: 'Not a message this site sent, and not enough to show it.' };
  }

  const key = `connect:out:${event.messageId}`;
  if (!(await claim(key, 'outbound_mirror', { source: 'makutano_connect', connect_message_id: event.messageId }))) {
    // Another report for the same message is writing it right now. This one
    // is applied on redelivery, once that row exists.
    await release(statusKey);
    return retry('The message is being recorded by another report.');
  }

  let message: ConnectMessage | null;
  try {
    message = await findConnectMessage(event.conversationId, event.messageId);
  } catch {
    await release(key);
    await release(statusKey);
    return retry('Makutano Connect could not be asked what the message said.');
  }

  if (!message || String(message.direction).toUpperCase() !== 'OUTBOUND') {
    return { outcome: 'ignored', detail: 'Connect no longer lists this message.' };
  }

  const waId = waIdOf(message.toAddress) ?? event.to;
  if (!waId) return { outcome: 'ignored', detail: 'The message has no recipient number.' };

  try {
    const contact = await upsertContact(waId);
    const conversationId = await resolveConversation(contact);
    // A person typed it, or Connect sent it on its own — the inbox says which.
    const role = message.sentByUserId ? 'agent' : 'assistant';
    const aiMessageId = await recordConversationMessage(conversationId, role, outboundContent(message), {
      wa_message_id: event.waMessageId,
      connect_message_id: event.messageId,
      via: 'makutano_connect',
      sent_from: 'makutano_connect'
    });
    if (!aiMessageId) throw new Error('The reply could not be recorded.');

    const sentAt = message.createdAt ? new Date(message.createdAt) : new Date();
    const { error } = await supabase.from('whatsapp_messages').insert({
      wa_message_id: event.waMessageId,
      contact_id: contact.id,
      conversation_id: conversationId,
      ai_message_id: aiMessageId,
      direction: 'outbound',
      message_type: message.type ?? 'text',
      status: 'accepted',
      sent_at: Number.isNaN(sentAt.getTime()) ? new Date().toISOString() : sentAt.toISOString(),
      payload: { source: 'makutano_connect', connect_message_id: event.messageId, sent_from: 'makutano_connect' },
      ...(deliveryPatch('accepted', event.status, new Date(), {
        code: event.errorCode,
        message: event.errorMessage
      }) ?? {})
    });
    if (error && (error as { code?: string }).code !== '23505') throw error;

    await touchConversation(conversationId);
  } catch (error) {
    await release(key);
    await release(statusKey);
    console.error('[connect-whatsapp] Connect reply not recorded:', error instanceof Error ? error.message : 'unknown');
    return retry('The reply could not be recorded yet.');
  }

  return { outcome: 'applied', detail: 'Reply sent from Connect recorded.' };
};

/** What happened to a message. */
const applyStatus = async (event: ConnectStatus, occurredAt: unknown, now: number): Promise<ConnectEventOutcome> => {
  // A send that failed before Meta issued an id has no row to move: this
  // site's own sends record that failure themselves, at the moment of sending.
  if (!event.waMessageId) return { outcome: 'ignored', detail: 'No WhatsApp message id to match.' };

  // The same key the direct path uses, so a report that reaches this site by
  // both doors is applied once.
  const key = `status:${event.waMessageId}:${event.status}`;
  if (!(await claim(key, 'status', { source: 'makutano_connect', status: event.status }))) {
    return { outcome: 'duplicate', detail: 'Already applied.' };
  }

  const { data: existing, error } = await supabase
    .from('whatsapp_messages')
    .select('id, status')
    .eq('wa_message_id', event.waMessageId)
    .maybeSingle();
  if (error) {
    await release(key);
    return retry('Could not look the message up.');
  }

  if (!existing) {
    if (isWithinGrace(occurredAt, now)) {
      await release(key);
      return retry('Not recorded here yet; a send from this site may still be finishing.');
    }
    return mirrorConnectSend(event, key);
  }

  const patch = deliveryPatch(existing.status as string | null, event.status, new Date(), {
    code: event.errorCode,
    message: event.errorMessage
  });
  if (!patch) return { outcome: 'applied', detail: 'Already further along.' };

  const { error: updateError } = await supabase.from('whatsapp_messages').update(patch).eq('id', existing.id);
  if (updateError) {
    await release(key);
    return retry('Could not update the message.');
  }
  return { outcome: 'applied', detail: `Marked ${event.status}.` };
};

/** One message event from Connect, already authenticated by the caller. */
export const handleConnectMessageEvent = async (
  eventType: string,
  data: Record<string, unknown>,
  occurredAt: unknown,
  now = Date.now()
): Promise<ConnectEventOutcome> => {
  const event = parseConnectMessageEvent(eventType, data);
  if (event.kind === 'invalid') return { outcome: 'ignored', detail: event.reason };
  try {
    return event.kind === 'inbound' ? await receive(event) : await applyStatus(event, occurredAt, now);
  } catch (error) {
    // A claim that could not even be written: nothing was recorded, so ask again.
    console.error('[connect-whatsapp] event not processed:', error instanceof Error ? error.message : 'unknown');
    return retry('Could not be processed yet.');
  }
};
