import { createHash, randomBytes } from 'node:crypto';
import { hasPermission, permissions as allPermissions, rolePermissions, type PermissionKey } from '../config/permissions';

/**
 * Who may hand out what. Anyone allowed to manage users or roles can only pass
 * on permissions they hold themselves, so an admin can delegate work without
 * being able to create a role (or invite a user) more powerful than they are.
 * Only a super admin can create or grant the super admin role.
 */

/** Keys in `wanted` the actor does not hold. */
export const permissionsBeyond = (actorRole: string | undefined, wanted: readonly string[]): string[] => {
  if (actorRole === 'super_admin') return [];
  return wanted.filter((key) => !hasPermission(actorRole, key as PermissionKey));
};

/** Why the actor may not give `targetRole` to someone, or null when they may. */
export const roleAssignmentProblem = (actorRole: string | undefined, targetRole: string): string | null => {
  if (!Object.hasOwn(rolePermissions, targetRole)) return 'That role does not exist.';
  if (targetRole === 'super_admin') {
    return actorRole === 'super_admin' ? null : 'Only a super admin can give someone the super admin role.';
  }
  const beyond = permissionsBeyond(actorRole, rolePermissions[targetRole] ?? []);
  return beyond.length ? 'That role can do things you cannot, so only someone with more access can give it.' : null;
};

export const unknownPermissions = (keys: readonly string[]) => keys.filter((key) => !allPermissions.includes(key as PermissionKey));

/** A role key from its name: "Rates desk" → "rates_desk". */
export const roleKeyFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'r_$1')
    .slice(0, 40) || 'role';

export const INVITE_TTL_DAYS = 7;

/** A fresh invitation token (in the link) and the hash that is stored. */
export const newInviteToken = () => {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashInviteToken(token) };
};

export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const looksLikeInviteToken = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(token);

export type InviteState = 'pending' | 'accepted' | 'revoked' | 'expired';

export const inviteState = (
  invite: { accepted_at?: string | null; revoked_at?: string | null; expires_at: string },
  now = new Date()
): InviteState => {
  if (invite.accepted_at) return 'accepted';
  if (invite.revoked_at) return 'revoked';
  return new Date(invite.expires_at) <= now ? 'expired' : 'pending';
};
