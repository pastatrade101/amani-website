import { Router } from 'express';
import { createRole, deleteRole, listModules, listPermissions, listRoles, updateRole, updateRolePermissions } from '../controllers/roles.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requireAnyPermission, requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { roleCreateSchema, roleParamsSchema, roleUpdateSchema } from '../schemas/roles.schema';

const router = Router();

router.use(authenticate);
// The Users page lists roles to assign, so user managers may read them too.
router.get('/', requireAnyPermission('roles.view', 'admin_users.view'), listRoles);
router.get('/modules', requireAnyPermission('roles.view', 'admin_users.view'), listModules);
router.get('/permissions', requirePermission('roles.view'), listPermissions);
router.post('/', requirePermission('roles.update'), validate({ body: roleCreateSchema }), createRole);
router.put('/:role', requirePermission('roles.update'), validate({ params: roleParamsSchema, body: roleUpdateSchema }), updateRole);
router.put('/:role/permissions', requirePermission('roles.update'), validate({ params: roleParamsSchema, body: roleUpdateSchema }), updateRolePermissions);
router.delete('/:role', requirePermission('roles.update'), validate({ params: roleParamsSchema }), deleteRole);

export default router;
