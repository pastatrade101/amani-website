import { Router } from 'express';
import { z } from 'zod';
import { getParkFees, listParkFees, saveExperienceRates, saveParkFees } from '../controllers/park-fees.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { experienceRatesSaveSchema, parkFeesSaveSchema } from '../schemas/park-fees.schema';

// Costing data: the same permissions as tour pricing options.
const params = z.object({ destinationId: z.string().uuid() });
const router = Router();

router.use(authenticate);
router.get('/', requirePermission('tours.view'), listParkFees);
router.get('/:destinationId', requirePermission('tours.view'), validate({ params }), getParkFees);
router.put('/:destinationId', requirePermission('tours.update'), validate({ params, body: parkFeesSaveSchema }), saveParkFees);
router.put('/:destinationId/experiences', requirePermission('tours.update'), validate({ params, body: experienceRatesSaveSchema }), saveExperienceRates);

export default router;
