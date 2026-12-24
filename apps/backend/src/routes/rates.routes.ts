import { Router } from 'express';
import { z } from 'zod';
import { createServiceRate, deleteServiceRate, ratesCatalog, ratesOverview, saveRateSettings, updateServiceRate } from '../controllers/rates.controller';
import { listActivityCosts, saveActivityCosts } from '../controllers/park-fees.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { activityCostsSaveSchema } from '../schemas/park-fees.schema';
import { rateSettingsSchema, serviceRateSaveSchema } from '../schemas/rates.schema';

// CMS → Rates: the same permissions as Hotel Rates and Park Fees.
const params = z.object({ id: z.string().uuid() });
const router = Router();

router.use(authenticate);
router.get('/overview', requirePermission('rates.view'), ratesOverview);
// The quotation builder prices from these; anyone who can edit quotations may read them.
router.get('/catalog', requirePermission('quotations.update'), ratesCatalog);
router.get('/activity-costs', requirePermission('rates.view'), listActivityCosts);
router.put('/activity-costs/:id', requirePermission('rates.update'), validate({ params, body: activityCostsSaveSchema }), saveActivityCosts);
router.post('/services', requirePermission('rates.update'), validate({ body: serviceRateSaveSchema }), createServiceRate);
router.put('/services/:id', requirePermission('rates.update'), validate({ params, body: serviceRateSaveSchema }), updateServiceRate);
router.delete('/services/:id', requirePermission('rates.update'), validate({ params }), deleteServiceRate);
router.put('/settings', requirePermission('rates.update'), validate({ body: rateSettingsSchema }), saveRateSettings);

export default router;
