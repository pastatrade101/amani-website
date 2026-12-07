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
import type { MetaTemplate, RegistryTemplate } from '../services/whatsapp-templates.service';
import {
  connectConfigured,
  listConnectTemplates,
  refreshConnectTemplates
} from '../services/makutano-connect.service';
import type { ConnectTemplate } from '../services/makutano-connect.service';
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
 * Where this site's templates are managed, or why nowhere.
 *
 * Directly on Meta when this server holds the WhatsApp Business account id and
 * key (a connected account, or the environment). Otherwise through Makutano
 * Connect, which holds the account for this site: Connect can list the
 * templates and refresh them from Meta, but new ones are written in Connect's
 * Template Center, because its API does not create them.
 *
 * The phone number id is not needed for templates, only the account id, which a
 * server-configured number may lack even though it sends.
 */
type TemplateAccount =
  | { ok: true; via: 'meta'; wabaId: string; accessToken: string }
  | { ok: true; via: 'connect' }
  | { ok: false; reason: string };

const templateAccount = async (): Promise<TemplateAccount> => {
  const credentials = await resolveWhatsAppCredentials();
  if (credentials.source === 'connected_account' && credentials.unavailableReason) {
    return { ok: false, reason: credentials.unavailableReason };
  }
  if (credentials.accessToken && credentials.businessAccountId) {
    return { ok: true, via: 'meta', wabaId: credentials.businessAccountId, accessToken: credentials.accessToken };
  }
  if (connectConfigured()) return { ok: true, via: 'connect' };
  return {
    ok: false,
    reason:
      "This website server is not linked to Makutano Connect, which holds the WhatsApp account. Add MAKUTANO_API_URL and MAKUTANO_API_KEY (a Connect API key with WhatsApp access) to the server's settings."
  };
};

/** Connect's copy of a template, in the shape the registry check reads. */
const fromConnect = (t: ConnectTemplate): MetaTemplate => ({
  name: t.name,
  language: t.language,
  // Switched off in Connect's Template Center: Connect refuses sends with it.
  status: t.enabled === false ? 'DISABLED' : t.status,
  category: t.category,
  rejectedReason: t.rejectedReason,
  bodyText: t.body,
  footerText: null,
  quickReplies: null,
  valueCount: t.variableCount ?? (Array.isArray(t.variables) ? t.variables.length : undefined)
});

const CONNECT_CREATES =
  'New templates are written in Makutano Connect: open WhatsApp, then Templates, and create it there. Once WhatsApp approves it, press Check here and it is ready to send.';

/** Every registered template, approved or not, and whether this server can manage them. */
export const listManagedTemplates = asyncHandler(async (_req, res) => {
  const [templates, account] = await Promise.all([readRegistry(), templateAccount()]);
  return sendSuccess(res, 'Templates fetched successfully.', {
    templates,
    manageable: account.ok,
    managed_by: account.ok ? account.via : null,
    can_create: account.ok && account.via === 'meta',
    create_hint: account.ok && account.via === 'connect' ? CONNECT_CREATES : null,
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

  let live: Promise<MetaTemplate[]>;
  if (account.via === 'meta') {
    live = listMetaTemplates(account.wabaId, account.accessToken);
  } else {
    // Ask Connect to refresh from Meta, then read its copy. The refresh is a
    // background job, so a template approved this minute may need one more
    // Check; a refresh that cannot be queued does not stop the read.
    await refreshConnectTemplates().catch((error: Error) =>
      console.error('[whatsapp-templates] Connect refresh not queued:', error.message)
    );
    live = listConnectTemplates().then((list) => list.map(fromConnect));
  }
  const [rows, meta] = await Promise.all([readRegistry(), live]);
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
  if (account.via === 'connect') throw new AppError(CONNECT_CREATES, 409, [{ code: 'CREATE_IN_CONNECT' }]);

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
