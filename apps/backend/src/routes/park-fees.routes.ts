import { Router } from 'express';
import { z } from 'zod';
import { getParkFees, listParkFees, saveParkFees } from '../controllers/park-fees.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { parkFeesSaveSchema } from '../schemas/park-fees.schema';

// Costing data: the same permissions as tour pricing options.
const params = z.object({ destinationId: z.string().uuid() });
const router = Router();

router.use(authenticate);
router.get('/', requirePermission('rates.view'), listParkFees);
router.get('/:destinationId', requirePermission('rates.view'), validate({ params }), getParkFees);
router.put('/:destinationId', requirePermission('rates.update'), validate({ params, body: parkFeesSaveSchema }), saveParkFees);

export default router;
