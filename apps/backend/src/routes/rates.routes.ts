import { Router } from 'express';
import { z } from 'zod';
import { createServiceRate, deleteServiceRate, ratesOverview, saveRateSettings, updateServiceRate } from '../controllers/rates.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { rateSettingsSchema, serviceRateSaveSchema } from '../schemas/rates.schema';

// CMS → Rates: the same permissions as Hotel Rates and Park Fees.
const params = z.object({ id: z.string().uuid() });
const router = Router();

router.use(authenticate);
router.get('/overview', requirePermission('rates.view'), ratesOverview);
router.post('/services', requirePermission('rates.update'), validate({ body: serviceRateSaveSchema }), createServiceRate);
router.put('/services/:id', requirePermission('rates.update'), validate({ params, body: serviceRateSaveSchema }), updateServiceRate);
router.delete('/services/:id', requirePermission('rates.update'), validate({ params }), deleteServiceRate);
router.put('/settings', requirePermission('rates.update'), validate({ body: rateSettingsSchema }), saveRateSettings);

export default router;
