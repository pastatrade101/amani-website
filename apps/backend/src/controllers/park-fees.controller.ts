import { supabase } from '../config/supabase';
import { parkFeeRateProblems, type ParkFeeRate } from '../services/park-fees.service';
import { safeAudit } from '../services/audit.service';
import { AppError, sendSuccess } from '../utils/api-response';
import { asyncHandler } from '../utils/async-handler';

/**
 * CMS → Park Fees. Each destination can carry park fees (entry, camping,
 * concession) and its linked activities ("experiences") an internal cost rate.
 * Staff only; nothing here reaches the public pages.
 */

const missingTables = (error: unknown) => {
  const text = JSON.stringify(error ?? '').toLowerCase();
  return text.includes('park_fee') || text.includes('activity_cost_rates') || text.includes('42p01') || text.includes('pgrst205');
};
const notMigrated = () =>
  new AppError('Park fees are not set up in the database yet. Run database/migrations/2026-12-08-park-fees.sql in Supabase.', 503);

/** Activities done in this destination: its primary destination or any linked one. */
const experienceIds = async (destinationId: string): Promise<string[]> => {
  const [primary, linked] = await Promise.all([
    supabase.from('activities').select('id').eq('destination_id', destinationId).is('deleted_at', null),
    supabase.from('activity_destinations').select('activity_id').eq('destination_id', destinationId)
  ]);
  if (primary.error) throw new AppError('Unable to load the experiences.', 500, [primary.error]);
  const ids = new Set((primary.data ?? []).map((row) => String(row.id)));
  if (!linked.error) for (const row of linked.data ?? []) ids.add(String(row.activity_id));
  return [...ids];
};

/** GET /park-fees — every destination, with how many rates and experience rates it has. */
export const listParkFees = asyncHandler(async (_req, res) => {
  const { data: destinations, error } = await supabase
    .from('destinations')
    .select('id,name,slug,region,status')
    .is('deleted_at', null)
    .order('name');
  if (error) throw new AppError('Unable to load destinations.', 500, [error]);
  const [parks, rates] = await Promise.all([
    supabase.from('park_fee_parks').select('destination_id,authority,updated_at'),
    supabase.from('park_fee_rates').select('destination_id')
  ]);
  if (parks.error || rates.error) {
    if (missingTables(parks.error ?? rates.error)) throw notMigrated();
    throw new AppError('Unable to load park fees.', 500, [parks.error ?? rates.error]);
  }
  const counts = new Map<string, number>();
  for (const row of rates.data ?? []) counts.set(String(row.destination_id), (counts.get(String(row.destination_id)) ?? 0) + 1);
  const byPark = new Map((parks.data ?? []).map((row) => [String(row.destination_id), row]));
  return sendSuccess(
    res,
    'Park fees fetched successfully.',
    (destinations ?? []).map((d) => ({
      ...d,
      authority: byPark.get(String(d.id))?.authority ?? null,
      updated_at: byPark.get(String(d.id))?.updated_at ?? null,
      rate_count: counts.get(String(d.id)) ?? 0
    }))
  );
});

const readPark = async (destinationId: string) => {
  const { data: destination, error } = await supabase
    .from('destinations')
    .select('id,name,slug,region,status')
    .eq('id', destinationId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new AppError('Unable to load the destination.', 500, [error]);
  if (!destination) throw new AppError('Destination not found.', 404);

  const ids = await experienceIds(destinationId);
  const [park, rates, activities, costs] = await Promise.all([
    supabase.from('park_fee_parks').select('authority,source_reference,updated_at').eq('destination_id', destinationId).maybeSingle(),
    supabase
      .from('park_fee_rates')
      .select('id,fee_kind,traveller_category,currency,valid_from,valid_to,min_age,max_age,amount,sort_order')
      .eq('destination_id', destinationId)
      .order('sort_order'),
    ids.length
      ? supabase.from('activities').select('id,name,slug,status').in('id', ids).is('deleted_at', null).order('name')
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? supabase.from('activity_cost_rates').select('activity_id,amount,currency,basis,updated_at').in('activity_id', ids)
      : Promise.resolve({ data: [], error: null })
  ]);
  const failed = park.error ?? rates.error ?? costs.error;
  if (failed) {
    if (missingTables(failed)) throw notMigrated();
    throw new AppError('Unable to load park fees.', 500, [failed]);
  }
  if (activities.error) throw new AppError('Unable to load the experiences.', 500, [activities.error]);
  const costBy = new Map((costs.data ?? []).map((row) => [String(row.activity_id), row]));
  return {
    destination,
    authority: park.data?.authority ?? null,
    source_reference: park.data?.source_reference ?? null,
    updated_at: park.data?.updated_at ?? null,
    rates: (rates.data ?? []).map((row) => ({ ...row, amount: Number(row.amount) })),
    experiences: (activities.data ?? []).map((a) => {
      const cost = costBy.get(String(a.id));
      return {
        ...a,
        amount: cost ? Number(cost.amount) : null,
        currency: cost?.currency ?? 'USD',
        basis: cost?.basis ?? 'per_participant'
      };
    })
  };
};

/** GET /park-fees/:destinationId */
export const getParkFees = asyncHandler(async (req, res) => {
  return sendSuccess(res, 'Park fees fetched successfully.', await readPark(String(req.params.destinationId)));
});

/** PUT /park-fees/:destinationId — authority, source and every rate, replaced together. */
export const saveParkFees = asyncHandler(async (req, res) => {
  const destinationId = String(req.params.destinationId);
  const body = req.body as { authority?: string | null; source_reference?: string | null; rates: ParkFeeRate[] };
  const problems = parkFeeRateProblems(body.rates);
  if (problems.length) throw new AppError(problems[0], 422, problems.map((message) => ({ message })));

  const before = await readPark(destinationId);
  const { error } = await supabase.rpc('set_park_fees', {
    p_destination_id: destinationId,
    p_authority: body.authority ?? null,
    p_source: body.source_reference ?? null,
    p_rates: body.rates,
    p_user: req.user?.sub ?? null
  });
  if (error) {
    if (missingTables(error) || /set_park_fees/i.test(error.message ?? '')) throw notMigrated();
    throw new AppError(error.code === '23514' ? error.message : 'Unable to save the park fees.', error.code === '23514' ? 422 : 500, [error]);
  }
  const after = await readPark(destinationId);
  await safeAudit({
    action: 'park_fees.update',
    entityType: 'destinations',
    entityId: destinationId,
    oldData: { authority: before.authority, source_reference: before.source_reference, rates: before.rates },
    newData: { authority: after.authority, source_reference: after.source_reference, rates: after.rates },
    req
  });
  return sendSuccess(res, 'Park fees saved.', after);
});

/** PUT /park-fees/:destinationId/experiences — the cost of each activity done here. */
export const saveExperienceRates = asyncHandler(async (req, res) => {
  const destinationId = String(req.params.destinationId);
  const { experiences } = req.body as {
    experiences: Array<{ activity_id: string; amount: number | null; currency: string; basis: string }>;
  };
  const allowed = new Set(await experienceIds(destinationId));
  const stray = experiences.find((row) => !allowed.has(row.activity_id));
  if (stray) throw new AppError('An experience is not linked to this destination.', 422);

  const set = experiences.filter((row) => row.amount !== null);
  const cleared = experiences.filter((row) => row.amount === null).map((row) => row.activity_id);
  if (set.length) {
    const { error } = await supabase.from('activity_cost_rates').upsert(
      set.map((row) => ({
        activity_id: row.activity_id,
        amount: row.amount,
        currency: row.currency,
        basis: row.basis,
        updated_by: req.user?.sub ?? null,
        updated_at: new Date().toISOString()
      })),
      { onConflict: 'activity_id' }
    );
    if (error) {
      if (missingTables(error)) throw notMigrated();
      throw new AppError('Unable to save the experience rates.', 500, [error]);
    }
  }
  if (cleared.length) {
    const { error } = await supabase.from('activity_cost_rates').delete().in('activity_id', cleared);
    if (error) throw new AppError('Unable to save the experience rates.', 500, [error]);
  }
  await safeAudit({ action: 'experience_rates.update', entityType: 'destinations', entityId: destinationId, newData: { experiences }, req });
  return sendSuccess(res, 'Experience rates saved.', await readPark(destinationId));
});
