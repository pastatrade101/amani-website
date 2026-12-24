import { supabase } from '../config/supabase';
import { experienceRateProblems, parkFeeRateProblems, type ExperienceRate, type ParkFeeRate } from '../services/park-fees.service';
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
      .select('id,fee_kind,traveller_category,currency,valid_from,valid_to,min_age,max_age,charging_unit,amount,sort_order')
      .eq('destination_id', destinationId)
      .order('sort_order'),
    ids.length
      ? supabase.from('activities').select('id,name,slug,status').in('id', ids).is('deleted_at', null).order('name')
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? supabase
          .from('activity_cost_rates')
          .select('*')
          .in('activity_id', ids)
          .order('valid_from')
      : Promise.resolve({ data: [], error: null })
  ]);
  const failed = park.error ?? rates.error ?? costs.error;
  if (failed) {
    if (missingTables(failed)) throw notMigrated();
    throw new AppError('Unable to load park fees.', 500, [failed]);
  }
  if (activities.error) throw new AppError('Unable to load the experiences.', 500, [activities.error]);
  const ratesBy = new Map<string, Array<Record<string, unknown>>>();
  for (const row of costs.data ?? []) {
    // This park's own prices and the ones for every place; not another park's.
    if (row.destination_id && String(row.destination_id) !== destinationId) continue;
    const list = ratesBy.get(String(row.activity_id)) ?? [];
    list.push(costRow(row));
    ratesBy.set(String(row.activity_id), list);
  }
  return {
    destination,
    authority: park.data?.authority ?? null,
    source_reference: park.data?.source_reference ?? null,
    updated_at: park.data?.updated_at ?? null,
    rates: (rates.data ?? []).map((row) => ({ ...row, amount: Number(row.amount) })),
    experiences: (activities.data ?? []).map((a) => ({ ...a, rates: ratesBy.get(String(a.id)) ?? [] }))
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

const costRow = (row: Record<string, any>) => ({
  id: String(row.id),
  destination_id: row.destination_id ? String(row.destination_id) : null,
  amount: Number(row.amount),
  child_amount: row.child_amount === null || row.child_amount === undefined ? null : Number(row.child_amount),
  currency: String(row.currency),
  basis: row.basis as ExperienceRate['basis'],
  valid_from: String(row.valid_from),
  valid_to: String(row.valid_to)
});

/** Every activity with where it is done and its dated costs. */
const readActivityCosts = async (id?: string) => {
  let query = supabase.from('activities').select('id,name,slug,status,destination_id').is('deleted_at', null).order('name');
  if (id) query = query.eq('id', id);
  const [activities, links, destinations, costs] = await Promise.all([
    query,
    supabase.from('activity_destinations').select('activity_id,destination_id'),
    supabase.from('destinations').select('id,name').is('deleted_at', null),
    supabase.from('activity_cost_rates').select('*').order('valid_from')
  ]);
  if (costs.error) {
    if (missingTables(costs.error)) throw notMigrated();
    throw new AppError('Unable to load the activity costs.', 500, [costs.error]);
  }
  const failed = activities.error ?? destinations.error;
  if (failed) throw new AppError('Unable to load the activities.', 500, [failed]);
  const names = new Map((destinations.data ?? []).map((d) => [String(d.id), String(d.name)]));
  return (activities.data ?? []).map((a) => {
    const at = new Set((links.data ?? []).filter((l) => l.activity_id === a.id).map((l) => String(l.destination_id)));
    if (a.destination_id) at.add(String(a.destination_id));
    const rates = (costs.data ?? []).filter((r) => r.activity_id === a.id).map(costRow);
    // A priced park stays listed after the activity is unlinked from it, so its price can still be seen and removed.
    for (const r of rates) if (r.destination_id) at.add(r.destination_id);
    return {
      id: String(a.id),
      name: String(a.name),
      slug: a.slug,
      status: a.status,
      places: [...at].filter((d) => names.has(d)).map((d) => ({ id: d, name: names.get(d) as string })).sort((x, y) => x.name.localeCompare(y.name)),
      rates
    };
  });
};

/** GET /rates/activity-costs */
export const listActivityCosts = asyncHandler(async (_req, res) => sendSuccess(res, 'Activity costs fetched successfully.', await readActivityCosts()));

/** PUT /rates/activity-costs/:id — one activity's dated costs, replaced together. The same rows show in Park Fees. */
export const saveActivityCosts = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const [before] = await readActivityCosts(id);
  if (!before) throw new AppError('Activity not found.', 404);
  const rates = (req.body as { rates: Array<Omit<ExperienceRate, 'activity_id'>> }).rates.map((r) => ({
    ...r,
    activity_id: id,
    destination_id: r.destination_id ?? null,
    // A child price only means something when each person pays.
    child_amount: r.basis === 'per_participant' ? (r.child_amount ?? null) : null
  }));
  const places = new Set(before.places.map((p) => p.id));
  if (rates.some((r) => r.destination_id && !places.has(r.destination_id))) throw new AppError(`${before.name}: link it to that park in Activities first.`, 422);
  const problems = experienceRateProblems(rates, new Map([[id, before.name]]));
  if (problems.length) throw new AppError(problems[0], 422, problems.map((message) => ({ message })));
  // Without the new columns the database would drop these parts silently.
  if (rates.some((r) => r.destination_id || r.child_amount !== null)) {
    const { error: columns } = await supabase.from('activity_cost_rates').select('destination_id,child_amount').limit(1);
    if (columns) throw new AppError('Prices per park and per child need database/migrations/2026-12-24-activity-cost-places.sql first.', 503, [columns]);
  }
  const { error } = await supabase.rpc('set_activity_cost_rates', { p_activity_ids: [id], p_rates: rates, p_user: req.user?.sub ?? null });
  if (error) {
    if (missingTables(error) || /set_activity_cost_rates/i.test(error.message ?? '')) throw notMigrated();
    throw new AppError(error.code === '23514' ? error.message : 'Unable to save the activity cost.', error.code === '23514' ? 422 : 500, [error]);
  }
  const [after] = await readActivityCosts(id);
  await safeAudit({ action: 'activity_costs.update', entityType: 'activities', entityId: id, oldData: { rates: before.rates }, newData: { rates: after?.rates ?? [] }, req });
  return sendSuccess(res, 'Activity cost saved.', after);
});
