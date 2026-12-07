import type { Request } from 'express';
import { supabase } from '../config/supabase';
import { safeAudit } from '../services/audit.service';
import { resolveWhatsAppCredentials } from '../services/whatsapp-credentials.service';
import {
  createMetaTemplate,
  listMetaTemplates,
  matchRegistryWithMeta,
  templateNamePrefix,
  validateTemplateDraft
} from '../services/whatsapp-templates.service';
import type { RegistryTemplate } from '../services/whatsapp-templates.service';
import { AppError, sendSuccess } from '../utils/api-response';
import { asyncHandler } from '../utils/async-handler';

/**
 * Template management for the admin and the phone app.
 *
 * The inbox's own `GET /whatsapp/templates` stays as it is: approved templates
 * only, because those are the only ones a reply may use. The routes here show
 * the whole registry, ask Meta where each template stands, and send new ones
 * for review. They read the account id and token from the resolved
 * credentials, on this server, and no response below carries either.
 */

const REGISTRY_COLUMNS =
  'internal_key, meta_template_name, language, category, label, description, variables, body_text, quick_replies, status, updated_at';

type RegistryRow = RegistryTemplate & {
  label: string | null;
  description: string | null;
  updated_at: string | null;
};

const readRegistry = async (): Promise<RegistryRow[]> => {
  const { data, error } = await supabase
    .from('whatsapp_templates')
    .select(REGISTRY_COLUMNS)
    .order('label', { ascending: true, nullsFirst: false })
    .order('internal_key', { ascending: true });
  if (error) throw new AppError('Unable to load templates.', 500, [error]);
  return (data ?? []) as RegistryRow[];
};

/**
 * The account and token templates are managed with, or why there are none.
 *
 * The phone number id is not needed for templates, only the WhatsApp Business
 * account id, which a server-configured number may lack even though it sends.
 */
const templateAccount = async (): Promise<
  { ok: true; wabaId: string; accessToken: string } | { ok: false; reason: string }
> => {
  const credentials = await resolveWhatsAppCredentials();
  if (credentials.unavailableReason && credentials.source !== 'none') {
    return { ok: false, reason: credentials.unavailableReason };
  }
  if (!credentials.accessToken || !credentials.businessAccountId) {
    return {
      ok: false,
      reason:
        "Templates live on the WhatsApp Business account, and this website server has no account id and key for it. Set WHATSAPP_BUSINESS_ACCOUNT_ID and WHATSAPP_ACCESS_TOKEN in the server's settings, or connect the account in the website admin."
    };
  }
  return { ok: true, wabaId: credentials.businessAccountId, accessToken: credentials.accessToken };
};

/** Every registered template, approved or not, and whether this server can manage them. */
export const listManagedTemplates = asyncHandler(async (_req, res) => {
  const [templates, account] = await Promise.all([readRegistry(), templateAccount()]);
  return sendSuccess(res, 'Templates fetched successfully.', {
    templates,
    manageable: account.ok,
    unavailable_reason: account.ok ? null : account.reason,
    name_prefix: templateNamePrefix()
  });
});

/**
 * Ask Meta where every registered template stands, and record the answer.
 *
 * This is how a template sent for review becomes sendable: the inbox offers
 * only rows whose status is 'approved', and only Meta's answer moves a row
 * there. A row Meta does not list keeps its status, and a row whose message
 * differs from WhatsApp's under the same name is not promoted (see
 * matchRegistryWithMeta and shapeMismatch).
 */
export const checkTemplates = asyncHandler(async (req: Request, res) => {
  const account = await templateAccount();
  if (!account.ok) throw new AppError(account.reason, 503);

  const [rows, meta] = await Promise.all([readRegistry(), listMetaTemplates(account.wabaId, account.accessToken)]);
  const { templates, changes } = matchRegistryWithMeta(rows, meta);

  const checkedAt = new Date().toISOString();
  for (const change of changes) {
    const { error } = await supabase
      .from('whatsapp_templates')
      .update({ status: change.status, category: change.category, updated_at: checkedAt })
      .eq('internal_key', change.internal_key);
    if (error) throw new AppError('WhatsApp answered, but the website could not save the new statuses.', 500, [error]);
  }

  if (changes.length) {
    await safeAudit({
      action: 'update',
      entityType: 'whatsapp_templates',
      newData: { checked: rows.length, changed: changes },
      req
    });
  }

  return sendSuccess(res, changes.length ? 'Templates updated from WhatsApp.' : 'Templates checked.', {
    checked_at: checkedAt,
    changed: changes.length,
    templates
  });
});

/**
 * Send a new template to Meta for review and register it.
 *
 * Meta first, registry second: a row for a template Meta refused would only
 * mislead. If Meta accepts and the registry write then fails, the reply says
 * so plainly, because the template now exists on the account either way.
 */
export const createTemplate = asyncHandler(async (req: Request, res) => {
  const draft = validateTemplateDraft((req.body ?? {}) as Record<string, unknown>);

  const { data: existing, error: lookupError } = await supabase
    .from('whatsapp_templates')
    .select('internal_key')
    .or(`internal_key.eq.${draft.name},meta_template_name.eq.${draft.name}`)
    .limit(1);
  if (lookupError) throw new AppError('Unable to check the template name.', 500, [lookupError]);
  if ((existing ?? []).length) {
    throw new AppError(`There is already a template called ${draft.name}. Choose another name.`, 409);
  }

  const account = await templateAccount();
  if (!account.ok) throw new AppError(account.reason, 503);

  const created = await createMetaTemplate(account.wabaId, account.accessToken, draft);

  const row = {
    internal_key: draft.name,
    meta_template_name: draft.name,
    language: draft.language,
    category: created.category ?? draft.category,
    status: created.status,
    label: draft.label,
    description: draft.description,
    variables: draft.variables,
    body_text: draft.footer ? `${draft.body}\n\n${draft.footer}` : draft.body,
    updated_at: new Date().toISOString()
  };
  const { data, error } = await supabase.from('whatsapp_templates').insert(row).select(REGISTRY_COLUMNS).single();
  if (error) {
    throw new AppError(
      `WhatsApp accepted ${draft.name} for review, but the website could not save it. Ask your developer to register it.`,
      500,
      [error]
    );
  }

  await safeAudit({
    action: 'create',
    entityType: 'whatsapp_templates',
    newData: { name: draft.name, language: draft.language, category: row.category, status: row.status },
    req
  });

  return sendSuccess(
    res,
    row.status === 'approved' ? 'WhatsApp approved the template.' : 'Sent to WhatsApp for review.',
    data,
    201
  );
});
