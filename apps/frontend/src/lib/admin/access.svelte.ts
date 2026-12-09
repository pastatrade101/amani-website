import type { SessionUser } from '$lib/admin/api/client';

/**
 * The signed-in admin's role and permissions, from /auth/me. The CMS hides
 * menu items and pages the role cannot use; the API enforces the same keys.
 */
export const session = $state<{ user: SessionUser | null }>({ user: null });

export const can = (permission: string | undefined) => {
  if (!permission) return true;
  const user = session.user;
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  // Older API without permissions in /auth/me: show everything, as before.
  if (!user.permissions) return true;
  return user.permissions.includes(permission);
};
