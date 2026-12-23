import { z } from 'zod';
import { SERVICE_BASES, SERVICE_CATEGORIES } from '../services/rates-hub.service';

const money = z.coerce
  .number()
  .min(0)
  .max(100_000_000)
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use at most two decimals.');
const optionalMoney = z.preprocess((v) => (v === '' || v === undefined ? null : v), money.nullable());
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.');
const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), z.string().trim().max(max).nullable().optional());

const priceSchema = z
  .object({
    season_id: z.string().uuid().nullable(),
    amount: optionalMoney,
    child: optionalMoney,
    resident: optionalMoney,
    resident_child: optionalMoney,
    single_supplement: optionalMoney
  })
  .refine(
    (p) => [p.amount, p.child, p.resident, p.resident_child, p.single_supplement].some((v) => v !== null),
    'A season price needs at least one amount.'
  );

/** POST /rates/services and PUT /rates/services/:id — a rate and every season price, replaced together. */
export const serviceRateSaveSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the rate.').max(160),
    category: z.enum(SERVICE_CATEGORIES),
    basis: z.enum(SERVICE_BASES),
    currency,
    supplier: optionalText(160),
    notes: optionalText(1000),
    auto_fill: z.boolean().default(false),
    sort_order: z.coerce.number().int().min(0).max(10_000).default(0),
    prices: z.array(priceSchema).max(24)
  })
  .refine((r) => new Set(r.prices.map((p) => p.season_id ?? 'all')).size === r.prices.length, 'Each season can have one price.');

/** PUT /rates/settings — what a new quote starts with. */
export const rateSettingsSchema = z.object({
  markup_percent: z.coerce.number().min(0).max(300),
  commission_percent: z.coerce.number().min(0).max(90),
  round_to: z.coerce.number().min(1).max(1000),
  vehicle_capacity: z.coerce.number().int().min(1).max(20)
});
