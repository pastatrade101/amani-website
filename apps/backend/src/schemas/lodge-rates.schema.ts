import { z } from 'zod';
import { FEE_ZONES, MEAL_PLANS } from '../services/lodge-rates.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a full date.');
const money = z.coerce
  .number()
  .min(0)
  .max(100_000_000)
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use at most two decimals.');
const key = z.string().trim().min(1).max(64);
const childAge = z.coerce.number().int().min(0).max(17);
const adults = z.coerce.number().int().min(1).max(4);

/** PUT /lodge-rates/:lodgeId — the lodge's whole rate sheet, saved together. */
export const lodgeRatesSaveSchema = z.object({
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.'),
  source_reference: z.string().trim().max(500).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  // Where the lodge stands and which nightly fee applies (see the lodge fee zone migration).
  fee_zone: z.enum(FEE_ZONES).optional().nullable(),
  fee_destination_id: z.string().uuid().optional().nullable(),
  fee_service_rate_id: z.string().uuid().optional().nullable(),
  fees_included: z.boolean().optional(),
  room_types: z.array(z.object({ key, name: z.string().trim().min(1, 'Name every room type.').max(120) })).max(50),
  seasons: z
    .array(z.object({ key, name: z.string().trim().min(1, 'Name every season.').max(120), valid_from: isoDate, valid_to: isoDate }))
    .max(60),
  rates: z.array(z.object({ season: key, room: key, occupancy: adults, meal_plan: z.enum(MEAL_PLANS), amount: money })).max(12_000),
  child_rates: z
    .array(
      z.object({
        season: key,
        room: key,
        min_age: childAge,
        max_age: childAge,
        adults_sharing: adults,
        meal_plan: z.enum(MEAL_PLANS),
        amount: money
      })
    )
    .max(3_000)
});
