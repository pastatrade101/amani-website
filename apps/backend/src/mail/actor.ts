import { hasPermission, type PermissionKey } from '../config/permissions';

/**
 * The person a mail request acts for: the signed-in admin, with their role's
 * mail permissions read from the live role map at the moment of the request
 * (a role edited in the CMS takes effect at once).
 */
export interface Actor {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  permissions: ReadonlySet<string>;
}

const MAIL_PERMISSIONS: PermissionKey[] = ['mail.view', 'mail.send', 'mail.manage'];

export function actorFor(user: { sub: string; email: string; role: string; name?: string | null }): Actor {
  return {
    userId: user.sub,
    email: user.email,
    fullName: user.name?.trim() || user.email,
    role: user.role,
    permissions: new Set(MAIL_PERMISSIONS.filter((p) => hasPermission(user.role, p))),
  };
}
