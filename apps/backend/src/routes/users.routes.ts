import { Router } from 'express';
import {
  createUser,
  deleteUser,
  getUser,
  listUsers,
  updateUser,
  updateUserPassword,
  updateUserStatus
} from '../controllers/users.controller';
import { createInvite, listInvites, renewInvite, revokeInvite } from '../controllers/invites.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { inviteCreateSchema, inviteResendSchema, userCreateSchema, userPasswordSchema, userStatusSchema, userUpdateSchema } from '../schemas/users.schema';
import { z } from 'zod';

const inviteParams = z.object({ id: z.string().uuid() });

const router = Router();

router.use(authenticate);
router.get('/', requirePermission('admin_users.view'), listUsers);
router.get('/invites', requirePermission('admin_users.view'), listInvites);
router.post('/invites', requirePermission('admin_users.create'), validate({ body: inviteCreateSchema }), createInvite);
router.post('/invites/:id/renew', requirePermission('admin_users.create'), validate({ params: inviteParams, body: inviteResendSchema }), renewInvite);
router.delete('/invites/:id', requirePermission('admin_users.create'), validate({ params: inviteParams }), revokeInvite);
router.get('/:id', requirePermission('admin_users.view'), getUser);
router.post('/', requirePermission('admin_users.create'), validate({ body: userCreateSchema }), createUser);
router.put('/:id/status', requirePermission('admin_users.update'), validate({ body: userStatusSchema }), updateUserStatus);
router.put('/:id/password', requirePermission('admin_users.update'), validate({ body: userPasswordSchema }), updateUserPassword);
router.put('/:id', requirePermission('admin_users.update'), validate({ body: userUpdateSchema }), updateUser);
router.delete('/:id', requirePermission('admin_users.delete'), deleteUser);

export default router;
