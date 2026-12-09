import { permissionModules, permissions, rolePermissions, type PermissionKey } from '../config/permissions';
import { supabase } from '../config/supabase';
import { asyncHandler } from '../utils/async-handler';
import { AppError, sendSuccess } from '../utils/api-response';
import { safeAudit } from '../services/audit.service';
import { permissionsBeyond, roleKeyFrom, unknownPermissions } from '../services/access.service';
import { listRoleRecords, loadRolePermissions, rolesTableReady } from '../services/permissions.service';

const notReady = () =>
  new AppError('Custom roles are not set up yet. Run database/migrations/2026-12-09-admin-roles-invites.sql.', 503);

const userCounts = async () => {
  const { data } = await supabase.from('admin_users').select('role').is('deleted_at', null);
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as Array<{ role: string }>) counts[row.role] = (counts[row.role] ?? 0) + 1;
  return counts;
};

export const listRoles = asyncHandler(async (_req, res) => {
  const counts = await userCounts();
  const roles = listRoleRecords().map((role) => ({
    ...role,
    role: role.key,
    permissions: rolePermissions[role.key] ?? [],
    user_count: counts[role.key] ?? 0
  }));
  return sendSuccess(res, 'Roles fetched successfully.', roles);
});

export const listPermissions = asyncHandler(async (_req, res) => {
  return sendSuccess(res, 'Permissions fetched successfully.', permissions);
});

export const listModules = asyncHandler(async (_req, res) => {
  return sendSuccess(res, 'Permission modules fetched successfully.', permissionModules);
});

const cleanKeys = (value: unknown): string[] => [...new Set(Array.isArray(value) ? value.map(String) : [])];

const checkGrant = (actorRole: string | undefined, keys: string[]) => {
  const invalid = unknownPermissions(keys);
  if (invalid.length) throw new AppError('Invalid permission keys.', 422, invalid);
  const beyond = permissionsBeyond(actorRole, keys);
  if (beyond.length) throw new AppError('You can only give permissions you have yourself.', 403, beyond);
};

const saveKeys = async (role: string, keys: string[]) => {
  const { error } = await supabase.rpc('set_role_permissions', { p_role: role, p_keys: keys });
  if (error) throw new AppError('Unable to save role permissions.', 500, [error]);
};

export const createRole = asyncHandler(async (req, res) => {
  if (!rolesTableReady()) throw notReady();
  const name = String(req.body.name ?? '').trim();
  const description = String(req.body.description ?? '').trim() || null;
  const keys = cleanKeys(req.body.permissions);
  checkGrant(req.user?.role, keys);

  const base = roleKeyFrom(name);
  let key = base;
  for (let n = 2; Object.hasOwn(rolePermissions, key); n += 1) key = `${base.slice(0, 36)}_${n}`;

  const sort = Math.max(0, ...listRoleRecords().map((r) => r.sort_order)) + 10;
  const { error } = await supabase
    .from('admin_roles')
    .insert({ key, name, description, is_system: false, sort_order: sort, created_by: req.user?.sub ?? null });
  if (error) throw new AppError('Unable to create the role.', 500, [error]);

  await saveKeys(key, keys);
  await loadRolePermissions();
  await safeAudit({ action: 'create', entityType: 'admin_roles', entityId: key, newData: { key, name, description, permissions: keys }, req });

  return sendSuccess(res, 'Role created.', { key, name, description, permissions: keys }, 201);
});

export const updateRole = asyncHandler(async (req, res) => {
  const role = String(req.params.role);
  if (!Object.hasOwn(rolePermissions, role)) throw new AppError('Role not found.', 404);
  if (role === 'super_admin') throw new AppError('The super admin role always has every permission.', 403);
  if (role === req.user?.role && req.user?.role !== 'super_admin') {
    throw new AppError('You cannot change your own role. Ask someone with more access.', 403);
  }

  const previous = { ...listRoleRecords().find((r) => r.key === role), permissions: rolePermissions[role] };
  const keys = req.body.permissions === undefined ? undefined : cleanKeys(req.body.permissions);

  if (keys) {
    checkGrant(req.user?.role, keys);
    // Keys the actor cannot see stay as they were, so editing a role never
    // silently strips permissions the editor could not have granted.
    const kept = permissionsBeyond(req.user?.role, rolePermissions[role] ?? []);
    keys.push(...kept.filter((k) => !keys.includes(k)));
  }

  if (req.body.name !== undefined || req.body.description !== undefined) {
    if (!rolesTableReady()) throw notReady();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (req.body.name !== undefined) patch.name = String(req.body.name).trim();
    if (req.body.description !== undefined) patch.description = String(req.body.description ?? '').trim() || null;
    const { error } = await supabase.from('admin_roles').update(patch).eq('key', role);
    if (error) throw new AppError('Unable to update the role.', 500, [error]);
  }

  if (keys) {
    if (rolesTableReady()) await saveKeys(role, keys);
    else {
      await supabase.from('role_permissions').delete().eq('role', role);
      if (keys.length) {
        const { error } = await supabase.from('role_permissions').insert(keys.map((permission_key) => ({ role, permission_key })));
        if (error) throw new AppError('Unable to update role permissions.', 500, [error]);
      }
    }
  }

  await loadRolePermissions();
  const next = { ...listRoleRecords().find((r) => r.key === role), permissions: rolePermissions[role] as PermissionKey[] };
  await safeAudit({ action: 'update_permissions', entityType: 'role_permissions', entityId: role, oldData: previous, newData: next, req });

  return sendSuccess(res, 'Role saved.', next);
});

/** Kept for older clients: PUT /roles/:role/permissions { permissions }. */
export const updateRolePermissions = updateRole;

export const deleteRole = asyncHandler(async (req, res) => {
  if (!rolesTableReady()) throw notReady();
  const role = String(req.params.role);
  const record = listRoleRecords().find((r) => r.key === role);
  if (!record) throw new AppError('Role not found.', 404);
  if (record.is_system) throw new AppError('Built-in roles cannot be deleted. Take their permissions away instead.', 422);

  const beyond = permissionsBeyond(req.user?.role, rolePermissions[role] ?? []);
  if (beyond.length) throw new AppError('That role can do things you cannot, so you cannot delete it.', 403);

  const counts = await userCounts();
  if (counts[role]) throw new AppError(`Move the ${counts[role]} user(s) with this role to another role first.`, 422);

  const { count } = await supabase
    .from('admin_invites')
    .select('id', { count: 'exact', head: true })
    .eq('role', role)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString());
  if (count) throw new AppError('Cancel the open invitations for this role first.', 422);

  const oldData = { ...record, permissions: rolePermissions[role] };
  // Closed invitations go with the role; removed (soft-deleted) users who had
  // it keep their row as viewers, since their row still names a role.
  await supabase.from('admin_invites').delete().eq('role', role);
  await supabase.from('admin_users').update({ role: 'viewer' }).eq('role', role).not('deleted_at', 'is', null);
  const { error } = await supabase.from('admin_roles').delete().eq('key', role);
  if (error) throw new AppError('Unable to delete the role.', 500, [error]);

  await loadRolePermissions();
  await safeAudit({ action: 'delete', entityType: 'admin_roles', entityId: role, oldData, req });
  return sendSuccess(res, 'Role deleted.');
});
