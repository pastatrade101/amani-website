import { AppError } from '../utils/api-response';
import { graphFailure, whatsappConfig } from './whatsapp-client.service';

/**
 * Message templates, managed from the admin instead of WhatsApp Manager.
 *
 * Two halves live here. The pure half checks a draft against Meta's rules and
 * pairs the website's registry with what Meta reports, so both can be tested
 * without a network. The Graph half creates a template on the WhatsApp
 * Business account and lists the account's templates. It takes the account id
 * and token as arguments: the caller resolves them server-side, and nothing in
 * this file returns, logs or stores either one.
 *
 * Templates are only ever CREATED here, never edited or deleted. The account
 * can be shared with Makutano Connect, and Meta allows one template per
 * name and language on an account. A create with a taken name fails at Meta
 * rather than touching the other app's template. New names also carry this
 * site's prefix, so they never take a name another app is likely to want.
 */

export const TEMPLATE_CATEGORIES = ['UTILITY', 'MARKETING'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** Meta's limits for the parts this admin lets a person write. */
export const TEMPLATE_LIMITS = {
  name: 512,
  label: 80,
  description: 300,
  body: 1024,
  footer: 60,
  variableName: 40,
  example: 200
} as const;

/**
 * The prefix this site's new templates are created under.
 *
 * `gf_` is the registry's existing convention for this site's own templates on
 * the shared account (see 2026-09-07-own-whatsapp-templates.sql). A deployment
 * on an account of its own can change or clear it.
 */
export const templateNamePrefix = (): string => {
  const raw = (process.env.WHATSAPP_TEMPLATE_PREFIX ?? 'gf_').trim().toLowerCase();
  return /^[a-z0-9_]{0,20}$/.test(raw) ? raw : 'gf_';
};

/** "Payment received!" → "gf_payment_received". Meta allows a–z, 0–9 and _. */
export const templateNameFrom = (input: string, prefix = templateNamePrefix()): string => {
  const slug = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) return '';
  const name = prefix && !slug.startsWith(prefix) ? `${prefix}${slug}` : slug;
  return name.slice(0, TEMPLATE_LIMITS.name).replace(/_+$/, '');
};

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** The numbers used as {{n}} in a body, in order of first use. */
export const placeholdersIn = (body: string): number[] => {
  const seen: number[] = [];
  for (const match of body.matchAll(PLACEHOLDER)) {
    const n = Number(match[1]);
    if (Number.isInteger(n) && n > 0 && !seen.includes(n)) seen.push(n);
  }
  return seen;
};

export type TemplateDraft = {
  name: string;
  label: string;
  description: string | null;
  category: TemplateCategory;
  language: string;
  body: string;
  footer: string | null;
  variables: string[];
  examples: string[];
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const refuse = (message: string): never => {
  throw new AppError(message, 422);
};

/**
 * A draft as Meta will accept it, or the first reason it would not.
 *
 * The messages are written for the person filling in the form, because they
 * reach the phone unchanged. Each rule here is one Meta enforces at creation;
 * catching it first saves a round trip and gives a clearer reason than Meta's.
 */
export const validateTemplateDraft = (input: Record<string, unknown>, prefix = templateNamePrefix()): TemplateDraft => {
  const label = text(input.label);
  const requestedName = text(input.name) || label;
  const name = templateNameFrom(requestedName, prefix);
  if (!name || name === prefix.replace(/_+$/, '')) refuse('Give the template a name, using letters or numbers.');

  if (label.length > TEMPLATE_LIMITS.label) refuse(`Keep the name under ${TEMPLATE_LIMITS.label} characters.`);
  const description = text(input.description);
  if (description.length > TEMPLATE_LIMITS.description) {
    refuse(`Keep the description under ${TEMPLATE_LIMITS.description} characters.`);
  }

  const category = text(input.category).toUpperCase() || 'UTILITY';
  if (!TEMPLATE_CATEGORIES.includes(category as TemplateCategory)) {
    refuse('Choose Utility (updates about a booking) or Marketing (offers).');
  }

  const language = text(input.language) || 'en';
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) refuse('Choose the language the message is written in.');

  const body = typeof input.body === 'string' ? input.body.replace(/\r\n?/g, '\n').trim() : '';
  if (!body) refuse('Write the message.');
  if (body.length > TEMPLATE_LIMITS.body) refuse(`Keep the message under ${TEMPLATE_LIMITS.body} characters.`);

  for (const match of body.matchAll(PLACEHOLDER)) {
    if (!/^[1-9]\d*$/.test(match[1])) {
      refuse(`"${match[0]}" is not a value WhatsApp understands. Use {{1}}, {{2}} and so on for the parts that change.`);
    }
  }
  if (/\{\{(?![^{}]*\}\})|(?<!\{\{[^{}]*)\}\}/.test(body)) {
    refuse('A value is missing a brace. Write each one as {{1}}, {{2}} and so on.');
  }

  const used = placeholdersIn(body);
  const count = used.length;
  if (used.some((n, i) => n !== i + 1)) {
    refuse('Number the values in the order they appear: {{1}} first, then {{2}}, and so on.');
  }
  if (/^\{\{\d+\}\}/.test(body) || /\{\{\d+\}\}$/.test(body)) {
    refuse('WhatsApp does not allow a message to start or end with a value. Add a word before or after it.');
  }

  const variables = Array.isArray(input.variables) ? input.variables.map(text) : [];
  const examples = Array.isArray(input.examples) ? input.examples.map(text) : [];
  if (variables.length !== count || examples.length !== count) {
    refuse(`The message has ${count} value${count === 1 ? '' : 's'}. Give each one a name and an example.`);
  }
  variables.forEach((variable, i) => {
    if (!variable) refuse(`Name value {{${i + 1}}}, so the team knows what to fill in.`);
    if (variable.length > TEMPLATE_LIMITS.variableName) {
      refuse(`Keep the name of {{${i + 1}}} under ${TEMPLATE_LIMITS.variableName} characters.`);
    }
  });
  examples.forEach((example, i) => {
    if (!example) refuse(`Give an example for {{${i + 1}}}. WhatsApp reviews the message with it.`);
    if (example.length > TEMPLATE_LIMITS.example) {
      refuse(`Keep the example for {{${i + 1}}} under ${TEMPLATE_LIMITS.example} characters.`);
    }
    if (/\n|\t| {5,}/.test(example)) refuse(`The example for {{${i + 1}}} cannot contain line breaks or tabs.`);
  });

  const footer = text(input.footer);
  if (footer.length > TEMPLATE_LIMITS.footer) refuse(`Keep the footer under ${TEMPLATE_LIMITS.footer} characters.`);
  if (footer.includes('{{')) refuse('The footer cannot contain a value. Move it into the message.');

  return {
    name,
    label: label || name,
    description: description || null,
    category: category as TemplateCategory,
    language,
    body,
    footer: footer || null,
    variables,
    examples
  };
};

/** The request Meta's message_templates endpoint takes for a draft. */
export const metaTemplateRequest = (draft: TemplateDraft) => ({
  name: draft.name,
  language: draft.language,
  category: draft.category,
  components: [
    {
      type: 'BODY',
      text: draft.body,
      ...(draft.examples.length ? { example: { body_text: [draft.examples] } } : {})
    },
    ...(draft.footer ? [{ type: 'FOOTER', text: draft.footer }] : [])
  ]
});

/** Meta says APPROVED, PENDING, REJECTED, PAUSED…; the registry stores lower case. */
export const registryStatus = (metaStatus: unknown): string =>
  typeof metaStatus === 'string' && metaStatus.trim() ? metaStatus.trim().toLowerCase() : 'pending';

export type MetaTemplate = {
  name: string;
  language: string;
  status: string;
  category: string | null;
  rejectedReason: string | null;
  /** The BODY and FOOTER text, and how many quick-reply buttons it has. */
  bodyText: string | null;
  footerText: string | null;
  /** Quick-reply buttons, or null when the source does not say (Makutano Connect). */
  quickReplies: number | null;
  /**
   * How many values the template takes, when the source counts them itself.
   * Connect keeps readable names ({{first_name}}) for templates written in its
   * Template Center, which placeholdersIn would not count.
   */
  valueCount?: number;
};

export type RegistryTemplate = {
  internal_key: string;
  meta_template_name: string;
  language: string;
  status: string;
  category: string | null;
  variables?: unknown;
  body_text?: string | null;
  quick_replies?: unknown;
  [column: string]: unknown;
};

export type CheckedTemplate<T extends RegistryTemplate> = T & {
  live: {
    found: boolean;
    status: string | null;
    category: string | null;
    rejected_reason: string | null;
    /** Why WhatsApp's template under this name is not the one the website sends. */
    mismatch: string | null;
  };
};

/** Same words, ignoring spacing and how each value is named ({{1}} or {{first_name}}). */
const sameText = (a: string, b: string): boolean => {
  const flat = (t: string) => t.replace(PLACEHOLDER, '{{}}').replace(/\s+/g, ' ').trim();
  return flat(a) === flat(b);
};

/**
 * Whether WhatsApp's template under this name is the one the website sends.
 *
 * On a shared account another app can own a template with the same name and a
 * different message. Approving the row on the name alone would send this
 * site's values into that other message, or fail at Meta with a count
 * mismatch. So a row is only ever PROMOTED to approved when its shape matches,
 * and a row with no stored shape to compare is left for a person to approve,
 * as it was before this check existed.
 */
export const shapeMismatch = (row: RegistryTemplate, meta: MetaTemplate): string | null => {
  const variables = Array.isArray(row.variables) ? row.variables : [];
  const body = typeof row.body_text === 'string' && row.body_text.trim() ? row.body_text : null;
  if (!variables.length && !body) {
    return "The website has no copy of this template's message to compare with WhatsApp's, so a person needs to approve it.";
  }
  const values = meta.valueCount ?? placeholdersIn(meta.bodyText ?? '').length;
  if (variables.length !== values) {
    return `WhatsApp's template has ${values} value${values === 1 ? '' : 's'}; the website fills in ${variables.length}.`;
  }
  if (body && meta.bodyText != null) {
    const withFooter = meta.footerText ? `${meta.bodyText}\n\n${meta.footerText}` : meta.bodyText;
    if (!sameText(body, meta.bodyText) && !sameText(body, withFooter)) {
      return "The wording on WhatsApp is different from the website's copy of this template.";
    }
  }
  const buttons = Array.isArray(row.quick_replies) ? row.quick_replies.length : 0;
  if (meta.quickReplies !== null && buttons > meta.quickReplies) {
    return `The website sends ${buttons} reply button${buttons === 1 ? '' : 's'}, but WhatsApp's template has ${meta.quickReplies}.`;
  }
  return null;
};

/**
 * Pair each registry row with Meta's answer for the same name AND language.
 *
 * A row Meta does not list is reported as not found and keeps its status.
 * That covers a placeholder name never created, and an account id that points
 * at a different account than the one the templates live on. Neither is a
 * reason to stop sending a template that works today.
 */
export const matchRegistryWithMeta = <T extends RegistryTemplate>(
  rows: T[],
  meta: MetaTemplate[]
): { templates: CheckedTemplate<T>[]; changes: Array<{ internal_key: string; status: string; category: string | null }> } => {
  const byKey = new Map(meta.map((m) => [`${m.name}\u0000${m.language}`, m]));
  const changes: Array<{ internal_key: string; status: string; category: string | null }> = [];

  const templates = rows.map((row) => {
    const found = byKey.get(`${row.meta_template_name}\u0000${row.language}`);
    if (!found) {
      return { ...row, live: { found: false, status: null, category: null, rejected_reason: null, mismatch: null } };
    }
    const metaStatus = registryStatus(found.status);
    const mismatch = metaStatus === 'approved' ? shapeMismatch(row, found) : null;
    const live = {
      found: true,
      status: metaStatus,
      category: found.category,
      // Meta reports 'NONE' for a template that was not rejected.
      rejected_reason: found.rejectedReason && found.rejectedReason !== 'NONE' ? found.rejectedReason : null,
      mismatch
    };
    // A promotion waits for a matching shape. Anything else Meta says (paused,
    // rejected, disabled, back to pending) applies as it stands: it concerns
    // the template a send by this name reaches, whoever made it.
    if (mismatch && row.status !== 'approved') return { ...row, live };

    const status = metaStatus;
    const category = found.category ?? row.category;
    if (status !== row.status || category !== row.category) {
      changes.push({ internal_key: row.internal_key, status, category });
    }
    return { ...row, status, category, live };
  });

  return { templates, changes };
};

// ── Graph ───────────────────────────────────────────────────────────────────

const graphBase = (): string => `https://graph.facebook.com/${whatsappConfig().graphVersion}`;

/** Send a draft to Meta for review. Returns Meta's id and first status. */
export const createMetaTemplate = async (
  wabaId: string,
  accessToken: string,
  draft: TemplateDraft
): Promise<{ id: string | null; status: string; category: string | null }> => {
  let response: Response;
  try {
    response = await fetch(`${graphBase()}/${encodeURIComponent(wabaId)}/message_templates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(metaTemplateRequest(draft))
    });
  } catch {
    throw new AppError('Could not reach WhatsApp to create the template.', 502);
  }
  // No retry: a create that timed out may still have gone through, and a
  // second attempt would only come back as "name already taken".
  if (!response.ok) throw await graphFailure(response);

  const body = (await response.json().catch(() => ({}))) as { id?: string; status?: string; category?: string };
  return { id: body.id ?? null, status: registryStatus(body.status), category: body.category ?? null };
};

const MAX_PAGES = 20;

/** Every template on the account, as Meta reports it now. */
export const listMetaTemplates = async (wabaId: string, accessToken: string): Promise<MetaTemplate[]> => {
  const first = new URL(`${graphBase()}/${encodeURIComponent(wabaId)}/message_templates`);
  first.searchParams.set('fields', 'name,language,status,category,rejected_reason,components');
  first.searchParams.set('limit', '100');

  const found: MetaTemplate[] = [];
  let next: string | null = first.toString();
  for (let page = 0; next && page < MAX_PAGES; page += 1) {
    let response: Response;
    try {
      response = await fetch(next, { headers: { authorization: `Bearer ${accessToken}` } });
    } catch {
      throw new AppError('Could not reach WhatsApp to check the templates.', 502);
    }
    if (!response.ok) throw await graphFailure(response);

    const body = (await response.json().catch(() => ({}))) as {
      data?: Array<{
        name?: string;
        language?: string;
        status?: string;
        category?: string;
        rejected_reason?: string;
        components?: Array<{ type?: string; text?: string; buttons?: Array<{ type?: string }> }>;
      }>;
      paging?: { next?: string };
    };
    for (const t of body.data ?? []) {
      if (!t.name || !t.language) continue;
      const part = (type: string) => (t.components ?? []).find((c) => (c.type ?? '').toUpperCase() === type);
      found.push({
        name: t.name,
        language: t.language,
        status: t.status ?? 'PENDING',
        category: t.category ?? null,
        rejectedReason: t.rejected_reason ?? null,
        bodyText: part('BODY')?.text ?? null,
        footerText: part('FOOTER')?.text ?? null,
        quickReplies: (part('BUTTONS')?.buttons ?? []).filter((b) => (b.type ?? '').toUpperCase() === 'QUICK_REPLY').length
      });
    }
    // Meta's next link points back at graph.facebook.com; anything else is not
    // followed, so a token is never sent to another host.
    const link = body.paging?.next ?? null;
    next = link && new URL(link).hostname === 'graph.facebook.com' ? link : null;
  }
  return found;
};
