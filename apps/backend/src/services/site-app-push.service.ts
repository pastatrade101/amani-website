import { hasPermission, type PermissionKey } from '../config/permissions';
import { supabase } from '../config/supabase';
import type { AdminRole } from '../types';
import {
  connectConfigured,
  connectTransportEnabled,
  pushSiteApp,
  type SiteAppPush,
  type SiteAppTopic
} from './makutano-connect.service';
import { buildLeadFromBooking } from './notification.service';

/**
 * Notifications on the Makutano Sites phones of this website's team.
 *
 * A phone registers its push token here (POST /api/devices); this site hands it
 * to Makutano Connect, which keeps it and does the sending, so the Firebase key
 * never lives on this server. This file asks Connect to push when something
 * happens on the website:
 *
 *   a new enquiry (booking form, Plan My Trip, travel advisor)  → opens the lead
 *   a quotation opened, accepted, declined or sent back for changes → opens the quote
 *
 * WhatsApp chats are pushed by Connect itself when a message lands there, which
 * is why the chats topic is only asked for while WhatsApp runs through Connect.
 *
 * Everything here is best effort and never throws: the enquiry or the answer is
 * already stored, and a phone that misses a push still shows it in the app.
 */

const can = (role: AdminRole, permission: PermissionKey): boolean => hasPermission(role, permission);

/** What a person's phone may be told about, from their role's permissions. */
export const pushTopicsFor = (role: AdminRole): SiteAppTopic[] => {
  const topics: SiteAppTopic[] = [];
  if (can(role, 'bookings.view')) topics.push('enquiries', 'quotes');
  if (connectTransportEnabled() && can(role, 'ai_conversations.view')) topics.push('chats');
  // New email in a mailbox they may read (mail/push.ts narrows each push to the mailbox's members).
  if (can(role, 'mail.view')) topics.push('mail');
  return topics;
};

/**
 * Who hears, decided at the moment of sending: active admins whose role can see
 * bookings. Someone deactivated, or moved to a role without bookings, goes quiet
 * at once even if their phone never signed out.
 */
export const pushAudience = async (): Promise<string[]> => {
  const { data, error } = await supabase.from('admin_users').select('id,role,is_active').eq('is_active', true);
  if (error || !data) return [];
  return (data as { id: string; role: AdminRole }[]).filter((u) => can(u.role, 'bookings.view')).map((u) => String(u.id));
};

const send = async (push: SiteAppPush, key: string): Promise<void> => {
  if (!connectConfigured()) return;
  const audience = await pushAudience();
  if (!audience.length) return;
  await pushSiteApp({ ...push, siteUserIds: audience }, key);
};

const text = (value: unknown): string => (value == null ? '' : String(value)).replace(/\s+/g, ' ').trim();

const PLACEHOLDER_EMAIL = 'pending@key2africa.local';

/** A new enquiry, as stored in booking_requests. */
export const pushNewEnquiry = async (booking: Record<string, unknown>): Promise<void> => {
  if (!connectConfigured()) return;
  try {
    const id = text(booking.id);
    if (!id) return;
    const lead = buildLeadFromBooking(booking);
    let trip = text(lead.tripTitle);
    if (!trip && booking.tour_id) {
      const { data: tour } = await supabase.from('tours').select('title').eq('id', String(booking.tour_id)).maybeSingle();
      trip = text((tour as { title?: string } | null)?.title);
    }
    const email = text(booking.email);
    const who = text(lead.fullName) || (email && email !== PLACEHOLDER_EMAIL ? email : '') || 'A website visitor';
    const advisor = text(booking.source) === 'ai_travel_advisor';
    await send(
      {
        topic: 'enquiries',
        title: advisor ? 'New enquiry from the travel advisor' : 'New enquiry',
        body: `${who} · ${trip || 'General enquiry'}`,
        target: { type: 'lead', id },
        tag: `lead-${id}`
      },
      `k2a-push-enquiry-${id}`
    );
  } catch (error) {
    console.warn('[site-app-push] enquiry push not sent:', (error as Error).message);
  }
};

export type QuoteEvent = 'viewed' | 'accepted' | 'declined' | 'changes_requested';

const QUOTE_TITLE: Record<QuoteEvent, string> = {
  viewed: 'Quote opened',
  accepted: 'Quote accepted',
  declined: 'Quote declined',
  changes_requested: 'Changes requested on a quote'
};

/**
 * A traveller acting on their quotation link. One push per revision and event;
 * `nonce` tells apart answers that may come more than once.
 */
export const pushQuoteEvent = async (quotation: Record<string, unknown>, event: QuoteEvent, nonce?: string): Promise<void> => {
  if (!connectConfigured()) return;
  try {
    const id = text(quotation.id);
    if (!id) return;
    const who = text(quotation.customer_name) || 'A traveller';
    const what = text(quotation.title) || text(quotation.quote_code) || 'Quotation';
    const revision = Number(quotation.revision ?? 1) || 1;
    await send(
      {
        topic: 'quotes',
        title: QUOTE_TITLE[event],
        body: `${who} · ${what}`,
        target: { type: 'quote', id },
        tag: `quote-${id}`
      },
      `k2a-push-quote-${id}-r${revision}-${event}${nonce ? `-${nonce}` : ''}`
    );
  } catch (error) {
    console.warn('[site-app-push] quote push not sent:', (error as Error).message);
  }
};

/** The first open of a quotation link, where the page only knows the token. */
export const pushQuoteViewed = async (token: string): Promise<void> => {
  if (!connectConfigured()) return;
  try {
    const { data } = await supabase.from('quotations').select('*').eq('public_token', token).is('deleted_at', null).maybeSingle();
    if (data) await pushQuoteEvent(data as Record<string, unknown>, 'viewed');
  } catch (error) {
    console.warn('[site-app-push] quote push not sent:', (error as Error).message);
  }
};
