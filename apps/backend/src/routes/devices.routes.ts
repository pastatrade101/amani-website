import { Router } from 'express';
import { registerDevice, removeDevice } from '../controllers/devices.controller';
import { authenticate } from '../middleware/auth.middleware';
import { deviceRegistrationLimiter } from '../middleware/rate-limit.middleware';
import { validate } from '../middleware/validate.middleware';
import { registerDeviceSchema, removeDeviceSchema } from '../schemas/devices.schema';

/** Notifications for the Makutano Sites phone app (controllers/devices.controller.ts). */
const router = Router();

router.post('/', deviceRegistrationLimiter, authenticate, validate({ body: registerDeviceSchema }), registerDevice);
router.delete('/', deviceRegistrationLimiter, validate({ body: removeDeviceSchema }), removeDevice);

export default router;
