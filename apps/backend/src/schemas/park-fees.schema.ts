import { z } from 'zod';
import { CHARGING_UNITS, EXPERIENCE_BASES, FEE_KINDS, TRAVELLER_CATEGORIES } from '../services/park-fees.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a full date.');
const age = z.coerce.number().int().min(0).max(120);
const money = z.coerce
  .number()
  .min(0)
  .max(100_000_000)
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use at most two decimals.');
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.');

export const parkFeeRateSchema = z.object({
  fee_kind: z.enum(FEE_KINDS),
  traveller_category: z.enum(TRAVELLER_CATEGORIES),
  currency,
  valid_from: isoDate,
  valid_to: isoDate,
  min_age: age,
  max_age: age,
  charging_unit: z.enum(CHARGING_UNITS),
  amount: money
});

/** PUT /park-fees/:destinationId — the park's details and every rate, replaced together. */
export const parkFeesSaveSchema = z.object({
  authority: z.string().trim().max(120).optional().nullable(),
  source_reference: z.string().trim().max(500).optional().nullable(),
  rates: z.array(parkFeeRateSchema).max(300)
});

const activityRate = z.object({ amount: money, currency, basis: z.enum(EXPERIENCE_BASES), valid_from: isoDate, valid_to: isoDate });

/** PUT /park-fees/:destinationId/experiences — every dated rate of the activities done here, replaced together. */
export const experienceRatesSaveSchema = z.object({ rates: z.array(activityRate.extend({ activity_id: z.string().uuid() })).max(500) });

/** PUT /rates/activity-costs/:id — one activity's dated rates, replaced together. */
export const activityCostsSaveSchema = z.object({ rates: z.array(activityRate).max(100) });
