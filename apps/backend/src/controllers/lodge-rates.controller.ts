import { supabase } from '../config/supabase';
import { lodgeRateProblems, type LodgeRateSheet } from '../services/lodge-rates.service';
import { safeAudit } from '../services/audit.service';
import { AppError, sendSuccess } from '../utils/api-response';
import { asyncHandler } from '../utils/async-handler';

/**
 * CMS → Hotel Rates. Each lodge or camp can carry a rate sheet: dated seasons,
 * named room types, total nightly room prices by adults in the room and meal
 * plan, and fixed child charges. Staff only; nothing here reaches the public
 * pages (which read lodges and lodge_rooms, never these tables).
 */

const missingTables = (error: unknown) => {
  const text = JSON.stringify(error ?? '').toLowerCase();
  return text.includes('lodge_rate') || text.includes('lodge_room_rates') || text.includes('lodge_child_rates') || text.includes('42p01') || text.includes('pgrst205');
};
const notMigrated = () =>
  new AppError('Hotel rates are not set up in the database yet. Run database/migrations/2026-12-09-lodge-rates.sql in Supabase.', 503);
const fail = (message: string, error: unknown): never => {
  if (missingTables(error)) throw notMigrated();
  throw new AppError(message, 500, [error]);
};

/** GET /lodge-rates — every lodge, with how many seasons and room types its rate sheet has. */
export const listLodgeRates = asyncHandler(async (_req, res) => {
  const { data: lodges, error } = await supabase
    .from('lodges')
    .select('id,name,slug,status,destination_id')
    .is('deleted_at', null)
    .order('name');
  if (error) throw new AppError('Unable to load lodges.', 500, [error]);
  const [destinations, seasons, rooms, sheets] = await Promise.all([
    supabase.from('destinations').select('id,name'),
    supabase.from('lodge_rate_seasons').select('lodge_id,valid_to'),
    supabase.from('lodge_rate_room_types').select('lodge_id'),
    supabase.from('lodge_rate_sheets').select('lodge_id,updated_at')
  ]);
  const err = seasons.error ?? rooms.error ?? sheets.error;
  if (err) fail('Unable to load hotel rates.', err);
  const place = new Map((destinations.data ?? []).map((d) => [String(d.id), String(d.name)]));
  const seasonCount = new Map<string, number>();
  const lastNight = new Map<string, string>();
  for (const s of seasons.data ?? []) {
    const id = String(s.lodge_id);
    seasonCount.set(id, (seasonCount.get(id) ?? 0) + 1);
    if (!lastNight.has(id) || String(s.valid_to) > String(lastNight.get(id))) lastNight.set(id, String(s.valid_to));
  }
  const roomCount = new Map<string, number>();
  for (const r of rooms.data ?? []) roomCount.set(String(r.lodge_id), (roomCount.get(String(r.lodge_id)) ?? 0) + 1);
  const updated = new Map((sheets.data ?? []).map((s) => [String(s.lodge_id), s.updated_at]));
  return sendSuccess(
    res,
    'Hotel rates fetched successfully.',
    (lodges ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      slug: l.slug,
      status: l.status,
      destination: l.destination_id ? (place.get(String(l.destination_id)) ?? null) : null,
      season_count: seasonCount.get(String(l.id)) ?? 0,
      room_type_count: roomCount.get(String(l.id)) ?? 0,
      rates_until: lastNight.get(String(l.id)) ?? null,
      updated_at: updated.get(String(l.id)) ?? null
    }))
  );
});

const readSheet = async (lodgeId: string) => {
  const { data: lodge, error } = await supabase
    .from('lodges')
    .select('id,name,slug,status,destination_id')
    .eq('id', lodgeId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new AppError('Unable to load the lodge.', 500, [error]);
  if (!lodge) throw new AppError('Lodge not found.', 404);

  const [sheet, roomTypes, seasons, publicRooms] = await Promise.all([
    supabase.from('lodge_rate_sheets').select('currency,source_reference,notes,updated_at').eq('lodge_id', lodgeId).maybeSingle(),
    supabase.from('lodge_rate_room_types').select('id,name').eq('lodge_id', lodgeId).order('sort_order'),
    supabase.from('lodge_rate_seasons').select('id,name,valid_from,valid_to').eq('lodge_id', lodgeId).order('valid_from'),
    supabase.from('lodge_rooms').select('name').eq('lodge_id', lodgeId).order('sort_order')
  ]);
  const err = sheet.error ?? roomTypes.error ?? seasons.error;
  if (err) fail('Unable to load the rate sheet.', err);
  const seasonIds = (seasons.data ?? []).map((s) => String(s.id));
  const [rates, children] = seasonIds.length
    ? await Promise.all([
        supabase.from('lodge_room_rates').select('season_id,room_type_id,occupancy,meal_plan,amount').in('season_id', seasonIds),
        supabase
          .from('lodge_child_rates')
          .select('season_id,room_type_id,min_age,max_age,adults_sharing,meal_plan,amount')
          .in('season_id', seasonIds)
          .order('sort_order')
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (rates.error || children.error) fail('Unable to load the rate sheet.', rates.error ?? children.error);

  return {
    lodge: { id: lodge.id, name: lodge.name, slug: lodge.slug, status: lodge.status },
    currency: sheet.data?.currency ?? 'USD',
    source_reference: sheet.data?.source_reference ?? null,
    notes: sheet.data?.notes ?? null,
    updated_at: sheet.data?.updated_at ?? null,
    room_types: (roomTypes.data ?? []).map((r) => ({ key: String(r.id), name: r.name })),
    seasons: (seasons.data ?? []).map((s) => ({ key: String(s.id), name: s.name, valid_from: s.valid_from, valid_to: s.valid_to })),
    rates: (rates.data ?? []).map((r) => ({
      season: String(r.season_id),
      room: String(r.room_type_id),
      occupancy: Number(r.occupancy),
      meal_plan: r.meal_plan,
      amount: Number(r.amount)
    })),
    child_rates: (children.data ?? []).map((c) => ({
      season: String(c.season_id),
      room: String(c.room_type_id),
      min_age: Number(c.min_age),
      max_age: Number(c.max_age),
      adults_sharing: Number(c.adults_sharing),
      meal_plan: c.meal_plan,
      amount: Number(c.amount)
    })),
    // Names of the rooms on the lodge's public page, offered as room types.
    lodge_rooms: [...new Set((publicRooms.data ?? []).map((r) => String(r.name)).filter(Boolean))]
  };
};

/** GET /lodge-rates/:lodgeId */
export const getLodgeRates = asyncHandler(async (req, res) => {
  return sendSuccess(res, 'Rate sheet fetched successfully.', await readSheet(String(req.params.lodgeId)));
});

/** PUT /lodge-rates/:lodgeId — the whole rate sheet, replaced together. */
export const saveLodgeRates = asyncHandler(async (req, res) => {
  const lodgeId = String(req.params.lodgeId);
  const sheet = req.body as LodgeRateSheet;
  const problems = lodgeRateProblems(sheet);
  if (problems.length) throw new AppError(problems[0], 422, problems.map((message) => ({ message })));

  const before = await readSheet(lodgeId);
  const { error } = await supabase.rpc('set_lodge_rates', {
    p_lodge_id: lodgeId,
    p_sheet: {
      currency: sheet.currency,
      source_reference: sheet.source_reference ?? null,
      notes: sheet.notes ?? null,
      room_types: sheet.room_types,
      seasons: sheet.seasons,
      rates: sheet.rates,
      child_rates: sheet.child_rates
    },
    p_user: req.user?.sub ?? null
  });
  if (error) {
    if (missingTables(error) || /set_lodge_rates/i.test(error.message ?? '')) throw notMigrated();
    throw new AppError(error.code === '23514' ? error.message : 'Unable to save the rate sheet.', error.code === '23514' ? 422 : 500, [error]);
  }
  const after = await readSheet(lodgeId);
  const { lodge_rooms: _a, ...oldData } = before;
  const { lodge_rooms: _b, ...newData } = after;
  await safeAudit({ action: 'lodge_rates.update', entityType: 'lodges', entityId: lodgeId, oldData, newData, req });
  return sendSuccess(res, 'Rate sheet saved.', after);
});
