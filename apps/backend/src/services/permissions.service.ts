import {
  applyRolePermissions,
  forgetRole,
  isKnownRole,
  permissions as allPermissions,
  rolePermissions,
  systemRoleKeys,
  systemRoles,
  type PermissionKey
} from '../config/permissions';
import { supabase } from '../config/supabase';

export type RoleRecord = {
  key: string;
  name: string;
  description: string | null;
  is_system: boolean;
  sort_order: number;
};

let roleRecords: RoleRecord[] | null = null;

/** Roles as the database knows them, or the built-ins before the migration. */
export const listRoleRecords = (): RoleRecord[] =>
  roleRecords ??
  systemRoleKeys.map((key, i) => ({
    key,
    name: systemRoles[key].name,
    description: systemRoles[key].description,
    is_system: true,
    sort_order: i
  }));

export const rolesTableReady = () => roleRecords !== null;

/**
 * Loads admin_roles and role_permissions into the in-memory map the
 * permission middleware reads. The database is the truth for every role it
 * lists, so a role saved with no permissions really has none. Before the
 * 2026-12-09 migration (no admin_roles table) the built-ins stay as they are.
 */
export const loadRolePermissions = async (): Promise<void> => {
  try {
    const roles = await supabase.from('admin_roles').select('key,name,description,is_system,sort_order').order('sort_order');
    if (roles.error || !roles.data) return;

    const rows = await supabase.from('role_permissions').select('role,permission_key');
    if (rows.error || !rows.data) return;

    const byRole = new Map<string, PermissionKey[]>();
    for (const row of rows.data as Array<{ role: string; permission_key: string }>) {
      if (!allPermissions.includes(row.permission_key as PermissionKey)) continue; // stale key
      byRole.set(row.role, [...(byRole.get(row.role) ?? []), row.permission_key as PermissionKey]);
    }

    roleRecords = roles.data as RoleRecord[];
    const keep = new Set(roleRecords.map((r) => r.key));
    for (const role of Object.keys(rolePermissions)) if (!keep.has(role)) forgetRole(role);
    for (const role of roleRecords) {
      applyRolePermissions(role.key, role.key === 'super_admin' ? [...allPermissions] : (byRole.get(role.key) ?? []));
    }
  } catch {
    // keep what we have
  }
};

/** Every key the code knows exists in `permissions`, so role_permissions can reference it. */
export const syncPermissionKeys = async (): Promise<void> => {
  try {
    await supabase
      .from('permissions')
      .upsert(allPermissions.map((permission_key) => ({ permission_key })), { onConflict: 'permission_key', ignoreDuplicates: true });
  } catch {
    // best effort
  }
};

export const roleExists = (role: string) => isKnownRole(role);
