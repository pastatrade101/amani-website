import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import { isOriginAllowed } from '../config/env';
import { supabase } from '../config/supabase';
import { asyncHandler } from '../utils/async-handler';
import { AppError, sendSuccess } from '../utils/api-response';
import { safeAudit } from '../services/audit.service';
import {
  INVITE_TTL_DAYS,
  hashInviteToken,
  inviteState,
  looksLikeInviteToken,
  newInviteToken,
  roleAssignmentProblem
} from '../services/access.service';
import { issueSession } from '../services/auth.service';
import { escapeHtml, emailDetails, emailLayout, isEmailConfigured, loadEmailBrand, sendEmail } from '../services/email.service';
import { listRoleRecords, rolesTableReady } from '../services/permissions.service';

/*
 * Invitations to the CMS. An admin picks a role and gets a one-time link (and
 * can have it emailed). The person opens it, sets their name and password, and
 * is signed in with that role. Only a SHA-256 of the token is stored; the link
 * is shown once, when it is made or renewed.
 */

const notReady = () => new AppError('Invitations are not set up yet. Run database/migrations/2026-12-09-admin-roles-invites.sql.', 503);

const select = 'id,email,full_name,role,note,invited_by,expires_at,accepted_at,accepted_user_id,revoked_at,created_at';

type InviteRow = {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  note: string | null;
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  accepted_user_id: string | null;
  revoked_at: string | null;
  created_at: string;
};

const roleName = (key: string) => listRoleRecords().find((r) => r.key === key)?.name ?? key;

/** The address the link opens: the CMS the admin is using, or the public site. */
const linkBase = async (origin: unknown) => {
  const asked = typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
  if (asked && isOriginAllowed(asked)) return asked;
  return (await loadEmailBrand()).siteUrl;
};

const expiry = () => new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString();

const emailInvite = async (invite: InviteRow, link: string, inviterName: string) => {
  if (!isEmailConfigured()) return false;
  const brand = await loadEmailBrand();
  const site = brand.siteName || brand.companyName || 'the website';
  const hello = invite.full_name ? `Hello ${escapeHtml(invite.full_name.split(' ')[0])},` : 'Hello,';
  const body = `
    <p>${hello}</p>
    <p>${escapeHtml(inviterName)} has invited you to work in the ${escapeHtml(site)} CMS as <strong>${escapeHtml(roleName(invite.role))}</strong>.
    Open the link to set your password. It works once and expires in ${INVITE_TTL_DAYS} days.</p>
    ${invite.note ? emailDetails([{ label: 'Note', value: invite.note }]) : ''}`;
  return sendEmail({
    to: invite.email,
    subject: `Your ${site} CMS invitation`,
    html: await emailLayout('You are invited to the CMS', body, { label: 'Accept the invitation', url: link }, { audience: 'staff', preheader: `Set your password to start as ${roleName(invite.role)}.` }),
    text: `${inviterName} has invited you to the ${site} CMS as ${roleName(invite.role)}. Set your password here (expires in ${INVITE_TTL_DAYS} days): ${link}`
  });
};

const shape = (row: InviteRow, inviters: Record<string, string> = {}) => ({
  ...row,
  role_name: roleName(row.role),
  state: inviteState(row),
  invited_by_name: row.invited_by ? (inviters[row.invited_by] ?? null) : null
});

const assertCanInviteTo = (req: Request, role: string) => {
  const problem = roleAssignmentProblem(req.user?.role, role);
  if (problem) throw new AppError(problem, 403);
};

export const listInvites = asyncHandler(async (_req, res) => {
  if (!rolesTableReady()) return sendSuccess(res, 'Invitations fetched.', []);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await supabase.from('admin_invites').select(select).gte('created_at', since).order('created_at', { ascending: false }).limit(200);
  if (error) throw new AppError('Unable to load invitations.', 500, [error]);
  const rows = (data ?? []) as InviteRow[];
  const ids = [...new Set(rows.map((r) => r.invited_by).filter(Boolean))] as string[];
  const inviters: Record<string, string> = {};
  if (ids.length) {
    const { data: people } = await supabase.from('admin_users').select('id,full_name').in('id', ids);
    for (const p of (people ?? []) as Array<{ id: string; full_name: string }>) inviters[p.id] = p.full_name;
  }
  return sendSuccess(res, 'Invitations fetched.', rows.map((r) => shape(r, inviters)));
});

export const createInvite = asyncHandler(async (req, res) => {
  if (!rolesTableReady()) throw notReady();
  const { email, full_name, role, note, send_email, origin } = req.body as {
    email: string; full_name?: string | null; role: string; note?: string | null; send_email: boolean; origin?: string;
  };
  assertCanInviteTo(req, role);

  const { data: existing } = await supabase.from('admin_users').select('id,deleted_at').eq('email', email).maybeSingle();
  if (existing && !existing.deleted_at) throw new AppError('Someone with that email already has a CMS account.', 409);

  // A new invitation replaces any open one for the same address.
  await supabase.from('admin_invites').update({ revoked_at: new Date().toISOString() }).eq('email', email).is('accepted_at', null).is('revoked_at', null);

  const { token, hash } = newInviteToken();
  const { data, error } = await supabase
    .from('admin_invites')
    .insert({ email, full_name: full_name || null, role, note: note || null, token_hash: hash, invited_by: req.user?.sub ?? null, expires_at: expiry() })
    .select(select)
    .single();
  if (error) throw new AppError('Unable to create the invitation.', 500, [error]);

  const link = `${await linkBase(origin)}/admin/invite/${token}`;
  const emailed = send_email ? await emailInvite(data as InviteRow, link, req.user?.name ?? 'An admin') : false;

  await safeAudit({ action: 'invite', entityType: 'admin_invites', entityId: data.id, newData: { email, role, emailed }, req });
  return sendSuccess(res, emailed ? 'Invitation created and emailed.' : 'Invitation created.', { invite: shape(data as InviteRow), link, emailed }, 201);
});

const openInvite = async (id: string) => {
  const { data } = await supabase.from('admin_invites').select(select).eq('id', id).maybeSingle();
  if (!data) throw new AppError('Invitation not found.', 404);
  return data as InviteRow;
};

/** A fresh link and expiry for an invitation that has not been used. */
export const renewInvite = asyncHandler(async (req, res) => {
  if (!rolesTableReady()) throw notReady();
  const invite = await openInvite(req.params.id);
  if (invite.accepted_at) throw new AppError('This invitation has already been used.', 422);
  assertCanInviteTo(req, invite.role);

  if (invite.revoked_at) {
    // Reopening: make sure no other open invitation for the address exists.
    await supabase.from('admin_invites').update({ revoked_at: new Date().toISOString() }).eq('email', invite.email).is('accepted_at', null).is('revoked_at', null);
  }

  const { token, hash } = newInviteToken();
  const { data, error } = await supabase
    .from('admin_invites')
    .update({ token_hash: hash, expires_at: expiry(), revoked_at: null })
    .eq('id', invite.id)
    .is('accepted_at', null)
    .select(select)
    .single();
  if (error) throw new AppError('Unable to renew the invitation.', 500, [error]);

  const link = `${await linkBase(req.body?.origin)}/admin/invite/${token}`;
  const emailed = req.body?.send_email ? await emailInvite(data as InviteRow, link, req.user?.name ?? 'An admin') : false;

  await safeAudit({ action: 'invite_renew', entityType: 'admin_invites', entityId: invite.id, newData: { email: invite.email, emailed }, req });
  return sendSuccess(res, emailed ? 'New link made and emailed.' : 'New link made. The old one no longer works.', { invite: shape(data as InviteRow), link, emailed });
});

export const revokeInvite = asyncHandler(async (req, res) => {
  if (!rolesTableReady()) throw notReady();
  const invite = await openInvite(req.params.id);
  if (invite.accepted_at) throw new AppError('This invitation has already been used.', 422);
  assertCanInviteTo(req, invite.role);
  const { error } = await supabase.from('admin_invites').update({ revoked_at: new Date().toISOString() }).eq('id', invite.id);
  if (error) throw new AppError('Unable to cancel the invitation.', 500, [error]);
  await safeAudit({ action: 'invite_revoke', entityType: 'admin_invites', entityId: invite.id, oldData: { email: invite.email }, req });
  return sendSuccess(res, 'Invitation cancelled. The link no longer works.');
});

/* Public: the invitation page. Every failure looks the same from outside. */

const gone = () => new AppError('This invitation link is not valid any more. Ask whoever invited you for a new one.', 404);

const inviteByToken = async (token: unknown) => {
  if (!rolesTableReady() || !looksLikeInviteToken(token)) throw gone();
  const { data } = await supabase.from('admin_invites').select(select).eq('token_hash', hashInviteToken(token)).maybeSingle();
  if (!data || inviteState(data as InviteRow) !== 'pending') throw gone();
  return data as InviteRow;
};

export const viewInvite = asyncHandler(async (req, res) => {
  const invite = await inviteByToken(req.params.token);
  const brand = await loadEmailBrand();
  return sendSuccess(res, 'Invitation found.', {
    email: invite.email,
    full_name: invite.full_name,
    role_name: roleName(invite.role),
    expires_at: invite.expires_at,
    site_name: brand.siteName || brand.companyName
  });
});

export const acceptInvite = asyncHandler(async (req, res) => {
  const invite = await inviteByToken(req.params.token);
  const { full_name, password, phone } = req.body as { full_name: string; password: string; phone?: string | null };

  // Claim the invitation first, so the same link cannot make two accounts.
  const claimedAt = new Date().toISOString();
  const { data: claimed } = await supabase
    .from('admin_invites')
    .update({ accepted_at: claimedAt })
    .eq('id', invite.id)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();
  if (!claimed) throw gone();

  const release = () => supabase.from('admin_invites').update({ accepted_at: null }).eq('id', invite.id);

  try {
    const password_hash = await bcrypt.hash(password, 12);
    const { data: existing } = await supabase.from('admin_users').select('id,deleted_at').eq('email', invite.email).maybeSingle();
    if (existing && !existing.deleted_at) throw new AppError('An account with this email already exists. Sign in instead.', 409);

    const row = { full_name, email: invite.email, phone: phone || null, role: invite.role, is_active: true, password_hash, deleted_at: null };
    const result = existing
      ? await supabase.from('admin_users').update(row).eq('id', existing.id).select('id,email,full_name,role').single()
      : await supabase.from('admin_users').insert(row).select('id,email,full_name,role').single();
    if (result.error || !result.data) throw new AppError('Unable to create your account.', 500, [result.error]);

    await supabase.from('admin_invites').update({ accepted_user_id: result.data.id }).eq('id', invite.id);
    await safeAudit({ action: 'invite_accept', entityType: 'admin_users', entityId: result.data.id, newData: { email: invite.email, role: invite.role }, req });

    return sendSuccess(res, 'Welcome. Your account is ready.', await issueSession(result.data), 201);
  } catch (err) {
    await release();
    throw err;
  }
});
