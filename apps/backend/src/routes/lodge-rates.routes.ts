import { Router } from 'express';
import { z } from 'zod';
import { getLodgeRates, listLodgeRates, saveLodgeRates } from '../controllers/lodge-rates.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { lodgeRatesSaveSchema } from '../schemas/lodge-rates.schema';

// Supplier costs for lodges: the same permissions as the lodge editor.
const params = z.object({ lodgeId: z.string().uuid() });
const router = Router();

router.use(authenticate);
router.get('/', requirePermission('lodges.view'), listLodgeRates);
router.get('/:lodgeId', requirePermission('lodges.view'), validate({ params }), getLodgeRates);
router.put('/:lodgeId', requirePermission('lodges.update'), validate({ params, body: lodgeRatesSaveSchema }), saveLodgeRates);

export default router;
