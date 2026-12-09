import { z } from 'zod';
import { hasPermission } from '../config/permissions';
import type { Sql } from './db';
import { maybeOne, one, tx } from './db';
import { audit, type AuditActor } from './audit';
import { BUSINESS_TZ } from './clock';
import { badRequest, conflict, notFound } from './errors';

/*
 * Mail and the business, all by hand or by exact rules, no guessing:
 *
 *   - a conversation is linked to a booking enquiry (booking_requests, the
 *     phone app's "lead" or "booking") or a quotation by a person, never
 *     automatically;
 *   - suggestions are enquiries and quotations whose email address is exactly
 *     one in the conversation;
 *   - an enquiry made from an email starts with only the sender's name,
 *     address and message, as the person confirmed them;
 *   - templates fill a fixed list of placeholders from records, and leave a
 *     placeholder they cannot fill visible rather than invent a value.
 */

/** What a link points at, as stored. */
export const ENTITY_TYPES = ['booking', 'quotation'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/**
 * What a caller may send. The phone app calls an enquiry a "lead"; it is the
 * same booking_requests row, so 'lead' is stored as 'booking'.
 */
export const LINK_INPUT_TYPES = ['booking', 'quotation', 'lead'] as const;
export const entityTypeOf = (t: (typeof LINK_INPUT_TYPES)[number]): EntityType => (t === 'lead' ? 'booking' : t);

/** Enquiries still being worked on: a new one for the same address is a second lead. */
export const OPEN_STATUSES = ['pending', 'confirmed'];

interface Ctx {
  actor: AuditActor;
  userId: string;
  requestId?: string;
  ip?: string;
}

export interface LinkView {
  id: string;
  entityType: EntityType;
  entityId: string;
  label: string;
  detail: string | null;
  /** The booking enquiry the record opens on (a quotation's own enquiry when it has one). */
  leadReference: string | null;
}

/** Labels for links: an enquiry's code, person and status; a quotation's code and status. */
export async function describeLinks(db: Sql, threadIds: string[]): Promise<(LinkView & { threadId: string })[]> {
  if (!threadIds.length) return [];
  return db<(LinkView & { threadId: string })[]>`
    select k.id, k.thread_id, k.entity_type, k.entity_id,
      case k.entity_type
        when 'booking' then (select b.booking_code from booking_requests b where b.id = k.entity_id)
        when 'quotation' then (select coalesce(q.quote_code, q.title, 'Quotation') from quotations q where q.id = k.entity_id)
      end as label,
      case k.entity_type
        when 'booking' then (select b.full_name || ' · ' || replace(b.status::text, '_', ' ') from booking_requests b where b.id = k.entity_id)
        when 'quotation' then (select replace(q.status, '_', ' ') from quotations q where q.id = k.entity_id)
      end as detail,
      case k.entity_type
        when 'booking' then (select b.booking_code from booking_requests b where b.id = k.entity_id)
        when 'quotation' then (select b.booking_code from quotations q join booking_requests b on b.id = q.booking_request_id where q.id = k.entity_id)
      end as lead_reference
    from mail_links k where k.thread_id = any(${threadIds}) order by k.created_at`;
}

/**
 * One address in the conversation that is on file. There is no customers
 * table here: `customerId` is the address itself and `linkedCustomer` is
 * always true, so the phone offers the enquiries, never a "customer" link.
 */
export interface Suggestion {
  customerId: string;
  name: string | null;
  email: string;
  /** Booking enquiries (link them as entity_type "booking"). */
  leads: { id: string; reference: string; status: string }[];
  quotations: { id: string; reference: string; status: string; leadReference: string | null }[];
  /** Always empty: an enquiry and its booking are the same row here. */
  bookings: { id: string; status: string; label: string; leadReference: string }[];
}

/** Enquiries and quotations whose address is exactly one in the conversation (our own mailboxes left out). */
export async function suggestLinks(db: Sql, threadId: string): Promise<Suggestion[]> {
  const rows = await db<{ address: string }[]>`
    select distinct lower(a) as address from (
      select m.from_address as a from mail_messages m where m.thread_id = ${threadId}
      union all
      select e->>'address' from mail_messages m, jsonb_array_elements(m.to_list || m.cc_list || m.reply_to_list) e where m.thread_id = ${threadId}
    ) x where a is not null and lower(a) not in (select email_address from mail_accounts)`;
  const addresses = rows.map((r) => r.address);
  if (!addresses.length) return [];
  const out: Suggestion[] = [];
  for (const email of addresses.slice(0, 5)) {
    const [leads, quotations] = await Promise.all([
      db<{ id: string; reference: string; status: string; name: string }[]>`
        select id, booking_code as reference, status::text as status, full_name as name from booking_requests
        where lower(email) = ${email} and deleted_at is null
        order by (status::text = any(${OPEN_STATUSES})) desc, updated_at desc limit 5`,
      db<{ id: string; reference: string; status: string; leadReference: string | null }[]>`
        select q.id, coalesce(q.quote_code, q.title, 'Quotation') as reference, q.status, b.booking_code as lead_reference
        from quotations q left join booking_requests b on b.id = q.booking_request_id
        where q.deleted_at is null and (lower(q.customer_email) = ${email} or lower(b.email) = ${email})
        order by q.updated_at desc limit 5`,
    ]);
    if (!leads.length && !quotations.length) continue;
    out.push({
      customerId: email,
      name: leads[0]?.name ?? null,
      email,
      leads: leads.map(({ id, reference, status }) => ({ id, reference, status })),
      quotations,
      bookings: [],
    });
  }
  return out;
}

async function entityExists(db: Sql, type: EntityType, id: string): Promise<boolean> {
  const table = { booking: db`booking_requests`, quotation: db`quotations` }[type];
  return !!(await maybeOne(db`select 1 from ${table} where id = ${id} and deleted_at is null`));
}

const NAMES: Record<EntityType, string> = { booking: 'Booking', quotation: 'Quotation' };

/** An enquiry or quotation by its id, or by its code as the CMS shows it (GF-BKG-000123, a quote code). */
export async function resolveEntity(db: Sql, type: EntityType, ref: string): Promise<string> {
  const v = ref.trim();
  if (/^[0-9a-f-]{36}$/i.test(v)) {
    if (!(await entityExists(db, type, v))) throw notFound(NAMES[type]);
    return v;
  }
  const row =
    type === 'booking'
      ? await maybeOne(db<{ id: string }[]>`select id from booking_requests where upper(booking_code) = upper(${v}) and deleted_at is null`)
      : await maybeOne(db<{ id: string }[]>`select id from quotations where upper(quote_code) = upper(${v}) and deleted_at is null`);
  if (!row) throw notFound(NAMES[type]);
  return row.id;
}

export async function linkThread(db: Sql, threadId: string, type: EntityType, entityId: string, ctx: Ctx): Promise<void> {
  await tx(db, async (t) => {
    if (!(await entityExists(t, type, entityId))) throw notFound(NAMES[type]);
    await t`insert into mail_links (thread_id, entity_type, entity_id, created_by) values (${threadId}, ${type}, ${entityId}, ${ctx.userId})
            on conflict (thread_id, entity_type, entity_id) do nothing`;
    await audit(t, { actor: ctx.actor, action: 'mail.linked', entityType: 'mail_thread', entityId: threadId, data: { entity_type: type, entity_id: entityId }, requestId: ctx.requestId, ip: ctx.ip });
  });
}

export async function unlinkThread(db: Sql, threadId: string, linkId: string, ctx: Ctx): Promise<void> {
  await tx(db, async (t) => {
    const r = await maybeOne(t<{ entityType: string; entityId: string }[]>`delete from mail_links where id = ${linkId} and thread_id = ${threadId} returning entity_type, entity_id`);
    if (!r) throw notFound('Link');
    await audit(t, { actor: ctx.actor, action: 'mail.unlinked', entityType: 'mail_thread', entityId: threadId, data: { entity_type: r.entityType, entity_id: r.entityId }, requestId: ctx.requestId, ip: ctx.ip });
  });
}

export const LeadFromEmailInput = z.object({
  fullName: z.string().trim().max(200).default(''),
  email: z.string().trim().toLowerCase().email('Enter the sender’s email address').max(320),
  message: z.string().trim().max(20_000).default(''),
  /** Make the enquiry even though this address already has an open one. */
  allowSecond: z.boolean().default(false),
});
export type LeadFromEmailInput = z.infer<typeof LeadFromEmailInput>;

/** The next booking code in the CMS's own style (GF-BKG-000123), worked out inside the transaction. */
async function nextBookingCode(t: Sql): Promise<string> {
  const r = await one(t<{ n: number }[]>`
    select coalesce(max((substring(booking_code from '^GF-BKG-([0-9]{1,12})$'))::bigint), 0) + 1 as n from booking_requests`);
  return `GF-BKG-${String(r.n).padStart(6, '0')}`;
}

/**
 * A booking enquiry from a conversation, made the way the CMS makes one by
 * hand (status pending, unpaid, source admin_created), holding only what the
 * person confirmed. The conversation is linked to it. If the address has an
 * open enquiry already, 409 open_lead_exists names it, unless allowSecond.
 */
export async function createLeadFromThread(db: Sql, threadId: string, input: LeadFromEmailInput, ctx: Ctx): Promise<{ reference: string; leadId: string }> {
  return tx(db, async (t) => {
    const open = await maybeOne(t<{ id: string; reference: string }[]>`
      select id, booking_code as reference from booking_requests
      where lower(email) = ${input.email} and status::text = any(${OPEN_STATUSES}) and deleted_at is null
      order by updated_at desc limit 1`);
    if (open && !input.allowSecond) {
      throw conflict('open_lead_exists', `${input.email} already has an open enquiry, ${open.reference}. Link this conversation to it instead.`, { reference: open.reference, leadId: open.id });
    }
    const context = { source: 'email', mail_thread_id: threadId, created_by: ctx.userId };
    let lead: { id: string; reference: string } | undefined;
    // Two people making enquiries at the same moment could pick the same code: try the next one.
    for (let attempt = 0; attempt < 3 && !lead; attempt++) {
      const code = await nextBookingCode(t);
      lead = await maybeOne(t<{ id: string; reference: string }[]>`
        insert into booking_requests (booking_code, full_name, email, message, status, payment_status, source, lead_context)
        values (${code}, ${input.fullName || input.email}, ${input.email}, ${input.message || null}, 'pending', 'unpaid', 'admin_created',
                ${t.json(context as never)})
        on conflict (booking_code) do nothing
        returning id, booking_code as reference`);
    }
    if (!lead) throw conflict('booking_code_busy', 'Could not give the enquiry a booking code. Try again.');
    await t`insert into mail_links (thread_id, entity_type, entity_id, created_by) values (${threadId}, 'booking', ${lead.id}, ${ctx.userId}) on conflict do nothing`;
    await audit(t, { actor: ctx.actor, action: 'mail.lead_created', entityType: 'booking_requests', entityId: lead.id, data: { mail_thread_id: threadId }, requestId: ctx.requestId, ip: ctx.ip });
    return { reference: lead.reference, leadId: lead.id };
  });
}

export interface LinkedThread {
  threadId: string;
  accountId: string;
  accountAddress: string;
  subject: string;
  snippet: string;
  messageCount: number;
  unreadCount: number;
  lastMessageAt: Date | null;
  via: EntityType;
}

/** Conversations linked to an enquiry or to its quotations (for the booking page and the phone's booking screen). */
export async function threadsForLead(db: Sql, accountIds: string[], leadId: string): Promise<LinkedThread[]> {
  if (!accountIds.length) return [];
  return db<LinkedThread[]>`
    select distinct on (t.id) t.id as thread_id, t.account_id, a.email_address as account_address, t.subject, t.snippet, t.message_count, t.unread_count, t.last_message_at, k.entity_type as via
    from mail_links k join mail_threads t on t.id = k.thread_id join mail_accounts a on a.id = t.account_id
    where t.account_id = any(${accountIds}) and (
      (k.entity_type = 'booking' and k.entity_id = ${leadId})
      or (k.entity_type = 'quotation' and k.entity_id in (select id from quotations where booking_request_id = ${leadId})))
    order by t.id, (k.entity_type = 'booking') desc`
    .then((rows) => rows.sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0)));
}

// ---------------------------------------------------------------- shared-inbox basics

export async function addNote(db: Sql, threadId: string, body: string, ctx: Ctx): Promise<string> {
  const text = body.trim();
  if (!text) throw badRequest('empty_note', 'Write the note first');
  const r = await one(db<{ id: string }[]>`insert into mail_notes (thread_id, author_id, body) values (${threadId}, ${ctx.userId}, ${text.slice(0, 5000)}) returning id`);
  await audit(db, { actor: ctx.actor, action: 'mail.note_added', entityType: 'mail_thread', entityId: threadId, requestId: ctx.requestId, ip: ctx.ip });
  return r.id;
}

export async function notesOf(db: Sql, threadId: string) {
  return db<{ id: string; body: string; authorName: string | null; authorId: string | null; createdAt: Date }[]>`
    select n.id, n.body, u.full_name as author_name, n.author_id, n.created_at from mail_notes n left join admin_users u on u.id = n.author_id
    where n.thread_id = ${threadId} order by n.created_at`;
}

export const ThreadUpdate = z.object({
  status: z.enum(['open', 'pending', 'closed']).optional(),
  assignedUserId: z.string().uuid().nullable().optional(),
});

/** Active team members whose role can read mail (people a conversation can be given to). */
async function mailPeople(db: Sql): Promise<{ userId: string; fullName: string }[]> {
  const rows = await db<{ userId: string; fullName: string; role: string }[]>`
    select id as user_id, full_name, role from admin_users where is_active and deleted_at is null order by full_name`;
  return rows.filter((u) => hasPermission(u.role, 'mail.view')).map(({ userId, fullName }) => ({ userId, fullName }));
}

export async function updateThread(db: Sql, threadId: string, input: z.infer<typeof ThreadUpdate>, ctx: Ctx): Promise<void> {
  await tx(db, async (t) => {
    if (input.assignedUserId) {
      const ok = (await mailPeople(t)).some((p) => p.userId === input.assignedUserId);
      if (!ok) throw badRequest('unknown_user', 'That person cannot be assigned');
    }
    const set: Record<string, unknown> = {};
    if (input.status) set.status = input.status;
    if (input.assignedUserId !== undefined) set.assigned_user_id = input.assignedUserId;
    if (!Object.keys(set).length) return;
    await t`update mail_threads set ${t(set as never)} where id = ${threadId}`;
    await audit(t, { actor: ctx.actor, action: 'mail.thread_updated', entityType: 'mail_thread', entityId: threadId, data: { status: input.status ?? null, assigned_user_id: input.assignedUserId ?? null }, requestId: ctx.requestId, ip: ctx.ip });
  });
}

/** Team members a conversation can be assigned to: people who can read mail. */
export async function assignees(db: Sql) {
  return mailPeople(db);
}

// ---------------------------------------------------------------- templates

export const PLACEHOLDERS = ['customer_name', 'first_name', 'lead_reference', 'my_name', 'mailbox_name', 'company_name', 'today'] as const;

export const TemplateInput = z.object({
  name: z.string().trim().min(1, 'Give the template a name').max(120),
  subject: z.string().trim().max(300).default(''),
  bodyText: z.string().min(1, 'Write the template text').max(20_000),
});

export async function listTemplates(db: Sql) {
  return db<{ id: string; name: string; subject: string; bodyText: string; updatedAt: Date }[]>`select id, name, subject, body_text, updated_at from mail_templates order by name`;
}

export async function saveTemplate(db: Sql, id: string | null, input: z.infer<typeof TemplateInput>, ctx: Ctx): Promise<string> {
  try {
    const r = id
      ? await maybeOne(db<{ id: string }[]>`update mail_templates set name = ${input.name}, subject = ${input.subject}, body_text = ${input.bodyText} where id = ${id} returning id`)
      : await maybeOne(db<{ id: string }[]>`insert into mail_templates (name, subject, body_text, created_by) values (${input.name}, ${input.subject}, ${input.bodyText}, ${ctx.userId}) returning id`);
    if (!r) throw notFound('Template');
    await audit(db, { actor: ctx.actor, action: id ? 'mail.template_updated' : 'mail.template_created', entityType: 'mail_template', entityId: r.id, requestId: ctx.requestId, ip: ctx.ip });
    return r.id;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw conflict('template_exists', 'A template with that name exists already');
    throw e;
  }
}

export async function deleteTemplate(db: Sql, id: string, ctx: Ctx): Promise<void> {
  const r = await db`delete from mail_templates where id = ${id} returning id`;
  if (!r.length) throw notFound('Template');
  await audit(db, { actor: ctx.actor, action: 'mail.template_deleted', entityType: 'mail_template', entityId: id, requestId: ctx.requestId, ip: ctx.ip });
}

/** The company's name from Settings (company_name, else site_name); null when neither is set. */
async function companyName(db: Sql): Promise<string | null> {
  try {
    const rows = await db<{ settingKey: string; value: string | null }[]>`
      select setting_key, setting_value #>> '{}' as value from website_settings
      where setting_key in ('company_name', 'site_name') and deleted_at is null`;
    const by = new Map(rows.map((r) => [r.settingKey, r.value?.trim() || null]));
    return by.get('company_name') ?? by.get('site_name') ?? null;
  } catch {
    return null;
  }
}

/** A template with its placeholders filled from records; a value that is not known leaves its placeholder as it was. */
export async function renderTemplate(db: Sql, id: string, o: { threadId?: string | null; accountId: string; userName: string; now: Date }) {
  const tpl = await maybeOne(db<{ subject: string; bodyText: string }[]>`select subject, body_text from mail_templates where id = ${id}`);
  if (!tpl) throw notFound('Template');
  const acc = await maybeOne(db<{ displayName: string }[]>`select display_name from mail_accounts where id = ${o.accountId}`);
  let customerName: string | null = null;
  let leadRef: string | null = null;
  if (o.threadId) {
    const linked = await maybeOne(db<{ name: string | null; reference: string | null }[]>`
      select b.full_name as name, b.booking_code as reference
      from mail_links k join booking_requests b on k.entity_type = 'booking' and b.id = k.entity_id
      where k.thread_id = ${o.threadId} order by k.created_at desc limit 1`);
    leadRef = linked?.reference ?? null;
    // An enquiry made from an email with no name holds the address as its name: not a name to greet.
    customerName = linked?.name && !linked.name.includes('@') ? linked.name : null;
    if (!customerName) {
      const sender = await maybeOne(db<{ name: string | null }[]>`
        select from_name as name from mail_messages where thread_id = ${o.threadId} and not outbound and from_name is not null and from_name <> ''
        order by received_at desc limit 1`);
      customerName = sender?.name ?? null;
    }
  }
  const values: Record<(typeof PLACEHOLDERS)[number], string | null> = {
    customer_name: customerName,
    first_name: customerName ? customerName.split(/\s+/)[0]! : null,
    lead_reference: leadRef,
    my_name: o.userName || null,
    mailbox_name: acc?.displayName ?? null,
    company_name: await companyName(db),
    today: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: BUSINESS_TZ }).format(o.now),
  };
  const fill = (s: string) => s.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k: string) => (k in values && values[k as keyof typeof values] ? values[k as keyof typeof values]! : m));
  return { subject: fill(tpl.subject), bodyText: fill(tpl.bodyText), missing: PLACEHOLDERS.filter((k) => !values[k] && (tpl.subject + tpl.bodyText).includes(`{{${k}}}`)) };
}
