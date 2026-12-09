import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { login, logout, me } from '../controllers/auth.controller';
import { acceptInvite, viewInvite } from '../controllers/invites.controller';
import { authenticate } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { loginSchema } from '../schemas/auth.schema';
import { inviteAcceptSchema } from '../schemas/users.schema';

const router = Router();

/** Invitation links are guessed by nobody, but cap the tries anyway. */
const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Please try again later.', errors: [] }
});

router.post('/login', validate({ body: loginSchema }), login);
router.post('/logout', authenticate, logout);
router.get('/me', authenticate, me);
router.get('/invites/:token', inviteLimiter, viewInvite);
router.post('/invites/:token/accept', inviteLimiter, validate({ body: inviteAcceptSchema }), acceptInvite);

export default router;
