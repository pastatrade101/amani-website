import { feeZoneHint } from '../services/lodge-rates.service';
import { supabase } from '../config/supabase';
import { safeAudit } from '../services/audit.service';
import { currencyService } from '../services/currency.service';
import {
  coverage,
  firstGap,
  lodgeInWindow,
  overlaps,
  seasonWindow,
  servicePriceFor,
  yearWithRates,
  type DatedRange,
  type LodgeRoomRate,
  type LodgeSeason,
  type ServicePrice
} from '../services/rates-hub.service';
import { AppError, sendSuccess } from '../utils/api-response';
import { asyncHandler } from '../utils/async-handler';

/**
 * CMS → Rates. One page over every rate that costs a safari, filtered by the
 * site's seasons: hotel rate sheets, park fees, activity costs, transport and
 * service rates, tour selling prices and the costing defaults, with what is
 * missing for the chosen season. Hotel, park and activity rates are edited on
 * their own pages; service rates and the defaults are edited here. Staff only.
 */

type Row = Record<string, any>;
type Gap = { area: string; level: 'missing' | 'partial' | 'info'; text: string; href?: string; count?: number };

const missing = (error: unknown) => {
  const text = JSON.stringify(error ?? '').toLowerCase();
  return text.includes('42p01') || text.includes('pgrst205') || text.includes('does not exist');
};
const notMigrated = () =>
  new AppError('Service rates are not set up in the database yet. Run database/migrations/2026-12-23-service-rates.sql in Supabase.', 503);

/** Every row of a table, 1000 at a time (the API caps one read at 1000). A table not created yet reads as empty. */
const readAll = async (table: string, columns: string, order: string[], filter?: (q: any) => any) => {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let query: any = supabase.from(table).select(columns);
    if (filter) query = filter(query);
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error) {
      if (missing(error)) return { rows, migrated: false };
      throw new AppError(`Unable to load ${table.replace(/_/g, ' ')}.`, 500, [error]);
    }
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return { rows, migrated: true };
  }
};

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
const groupBy = (rows: Row[], key: string) => {
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const k = String(row[key]);
    map.set(k, [...(map.get(k) ?? []), row]);
  }
  return map;
};
const niceDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const span = (range: DatedRange) => `${niceDate(range.valid_from)} to ${niceDate(range.valid_to)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** GET /rates/overview?season=<id|all>&year=2027 — without a year, the one the rates are for. */
export const ratesOverview = asyncHandler(async (req, res) => {
  const thisYear = new Date().getUTCFullYear();
  const askedYear = Number(req.query.year);
  const validYear = Number.isInteger(askedYear) && askedYear >= thisYear - 2 && askedYear <= thisYear + 5;

  const seasonsRead = await readAll('seasons', 'id,name,start_month,end_month,tone,icon,sort_order', ['sort_order'], (q) =>
    q.is('deleted_at', null).eq('status', 'published')
  );
  const seasons = seasonsRead.rows;
  const season = seasons.find((s) => s.id === String(req.query.season ?? '')) ?? null;

  const [lodges, destinations, sheets, lodgeSeasons, roomRates, parks, parkRates, activities, activityCosts, services, servicePrices, pricingSeasons, tours, settings] =
    await Promise.all([
      readAll('lodges', 'id,name,slug,status,destination_id', ['name'], (q) => q.is('deleted_at', null)),
      readAll('destinations', 'id,name,slug,status', ['name'], (q) => q.is('deleted_at', null)),
      readAll('lodge_rate_sheets', 'lodge_id,currency,updated_at', ['lodge_id']),
      readAll('lodge_rate_seasons', 'id,lodge_id,name,valid_from,valid_to', ['id']),
      readAll('lodge_room_rates', 'season_id,occupancy,meal_plan,amount', ['season_id', 'room_type_id', 'occupancy', 'meal_plan']),
      readAll('park_fee_parks', 'destination_id,authority', ['destination_id']),
      readAll('park_fee_rates', 'id,destination_id,fee_kind,traveller_category,currency,valid_from,valid_to,min_age,max_age,charging_unit,amount', ['id']),
      readAll('activities', 'id,name,slug,status,destination_id', ['name'], (q) => q.is('deleted_at', null)),
      readAll('activity_cost_rates', '*', ['id']),
      readAll('service_rates', 'id,name,category,basis,currency,supplier,notes,auto_fill,sort_order,updated_at', ['category', 'sort_order', 'name'], (q) =>
        q.is('deleted_at', null)
      ),
      readAll('service_rate_prices', 'id,service_rate_id,season_id,amount,child,resident,resident_child,single_supplement', ['id']),
      readAll('tour_pricing_seasons', 'id,tour_id,season_name,safari_style,start_date,end_date,status', ['id']),
      readAll('tours', 'id,title,slug,status', ['title'], (q) => q.is('deleted_at', null)),
      readAll('rate_settings', 'markup_percent,commission_percent,round_to,vehicle_capacity,updated_at', ['id'])
    ]);

  // Contracts and tariffs are entered for the year ahead: open on that year, not on an empty one.
  const year = validYear
    ? askedYear
    : yearWithRates(new Date().toISOString().slice(0, 10), [...lodgeSeasons.rows, ...parkRates.rows, ...activityCosts.rows] as DatedRange[]);
  const window = seasonWindow(season ? { start_month: Number(season.start_month), end_month: Number(season.end_month) } : null, year);

  const destinationName = new Map(destinations.rows.map((d) => [String(d.id), String(d.name)]));
  const gaps: Gap[] = [];

  // Hotels: each lodge's rate seasons against the window.
  const sheetBy = new Map(sheets.rows.map((s) => [String(s.lodge_id), s]));
  const seasonsBy = groupBy(lodgeSeasons.rows, 'lodge_id');
  const ratesBySeason = groupBy(roomRates.rows, 'season_id');
  const hotels = lodges.rows.map((lodge) => {
    const own = (seasonsBy.get(String(lodge.id)) ?? []) as LodgeSeason[];
    const rates = own.flatMap((s) => (ratesBySeason.get(String(s.id)) ?? []) as LodgeRoomRate[]);
    const sheet = sheetBy.get(String(lodge.id));
    return {
      id: lodge.id,
      name: lodge.name,
      lodge_status: lodge.status,
      destination: destinationName.get(String(lodge.destination_id)) ?? null,
      has_sheet: Boolean(sheet),
      currency: sheet?.currency ?? null,
      ...lodgeInWindow(window, own, rates)
    };
  });
  const hotelsNone = hotels.filter((h) => h.status === 'none').length;
  const hotelsPartial = hotels.filter((h) => h.status === 'partial');
  if (hotelsNone) gaps.push({ area: 'hotels', level: 'missing', count: hotelsNone, href: '/admin/lodge-rates', text: `${plural(hotelsNone, 'lodge')} of ${hotels.length} ha${hotelsNone === 1 ? 's' : 've'} no rates for these dates.` });
  for (const h of hotelsPartial.slice(0, 8)) {
    gaps.push({ area: 'hotels', level: 'partial', href: `/admin/lodge-rates?lodge=${h.id}`, text: `${h.name}: no rates from ${h.gap ? span(h.gap) : 'part of the season'}.` });
  }
  if (hotelsPartial.length > 8) gaps.push({ area: 'hotels', level: 'partial', href: '/admin/lodge-rates', text: `${plural(hotelsPartial.length - 8, 'more lodge')} with part of the season unpriced.` });
  const pricedNoRooms = hotels.filter((h) => h.status !== 'none' && h.from_pp === null);
  if (pricedNoRooms.length) gaps.push({ area: 'hotels', level: 'partial', href: '/admin/lodge-rates', text: `${plural(pricedNoRooms.length, 'lodge')} ha${pricedNoRooms.length === 1 ? 's' : 've'} seasons here but no single or double room prices.` });

  // Park fees: every park with fees, and the entry fee for non-residents over the window.
  const parkRatesBy = groupBy(parkRates.rows, 'destination_id');
  const parkIds = new Set([...parks.rows.map((p) => String(p.destination_id)), ...parkRatesBy.keys()]);
  const authorityBy = new Map(parks.rows.map((p) => [String(p.destination_id), p.authority]));
  const parkList = [...parkIds].map((id) => {
    const all = (parkRatesBy.get(id) ?? []) as Row[];
    const entry = all.filter((r) => r.fee_kind === 'entry' && r.traveller_category === 'non_resident') as DatedRange[];
    const cover = coverage(window, entry);
    return {
      id,
      name: destinationName.get(id) ?? 'Unknown destination',
      authority: authorityBy.get(id) ?? null,
      entry: cover,
      entry_gap: firstGap(window, entry),
      rates: all
        .filter((r) => overlaps(window, r as DatedRange))
        .map((r): Row => ({ ...r, amount: num(r.amount) }))
        .sort((a: Row, b: Row) => `${a.fee_kind}${a.traveller_category}${a.min_age}`.localeCompare(`${b.fee_kind}${b.traveller_category}${b.min_age}`))
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  for (const p of parkList) {
    if (p.entry.status === 'none') gaps.push({ area: 'parks', level: 'missing', href: `/admin/park-fees?destination=${p.id}`, text: `${p.name}: no non-resident entry fee for these dates.` });
    else if (p.entry.status === 'partial') gaps.push({ area: 'parks', level: 'partial', href: `/admin/park-fees?destination=${p.id}`, text: `${p.name}: non-resident entry fee missing from ${p.entry_gap ? span(p.entry_gap) : 'part of the season'}.` });
  }
  const withStays = new Set([...lodges.rows.map((l) => String(l.destination_id)), ...activities.rows.map((a) => String(a.destination_id))]);
  const noFees = destinations.rows.filter((d) => withStays.has(String(d.id)) && !parkIds.has(String(d.id)));
  if (noFees.length) gaps.push({ area: 'parks', level: 'info', count: noFees.length, href: '/admin/park-fees', text: `${plural(noFees.length, 'destination')} with lodges or activities ha${noFees.length === 1 ? 's' : 've'} no park fees. Add them for the parks; towns need none.` });

  // Activities: what each costs the company over the window.
  const costsBy = groupBy(activityCosts.rows, 'activity_id');
  const activityList = activities.rows.map((a) => {
    const costs = (costsBy.get(String(a.id)) ?? []) as Row[];
    return {
      id: a.id,
      name: a.name,
      activity_status: a.status,
      destination: destinationName.get(String(a.destination_id)) ?? null,
      destination_id: a.destination_id,
      ...coverage(window, costs as DatedRange[]),
      costs: costs
        .filter((c) => overlaps(window, c as DatedRange))
        .map((c) => ({ ...c, amount: num(c.amount), child_amount: num(c.child_amount), place: destinationName.get(String(c.destination_id)) ?? null }))
    };
  });
  const uncosted = activityList.filter((a) => a.activity_status === 'published' && a.covered < a.total);
  if (uncosted.length) gaps.push({ area: 'activities', level: 'missing', count: uncosted.length, href: '/admin/activity-costs', text: `${plural(uncosted.length, 'published activity', 'published activities')} ha${uncosted.length === 1 ? 's' : 've'} no cost for all of these dates.` });

  // Transport and services: priced per site season, all-year as the fallback.
  const pricesBy = groupBy(servicePrices.rows, 'service_rate_id');
  const serviceList: Row[] = services.rows.map((s) => {
    const prices = ((pricesBy.get(String(s.id)) ?? []) as Row[]).map((p) => ({
      season_id: p.season_id ?? null,
      amount: num(p.amount),
      child: num(p.child),
      resident: num(p.resident),
      resident_child: num(p.resident_child),
      single_supplement: num(p.single_supplement)
    })) as ServicePrice[];
    const chosen = servicePriceFor(prices, season ? String(season.id) : null);
    return { ...s, prices, in_season: chosen };
  });
  if (!services.migrated) {
    gaps.push({ area: 'services', level: 'missing', text: 'Transport and service rates are not set up yet: run the 2026-12-23 service rates migration.' });
  } else {
    for (const [category, label] of [['vehicle', 'safari vehicle'], ['transfer', 'airport transfer'], ['meal', 'lunch box or meal']] as const) {
      if (!serviceList.some((s) => s.category === category)) gaps.push({ area: 'services', level: 'missing', text: `No ${label} rate yet.` });
    }
    const unpriced = serviceList.filter((s) => s.in_season.source === 'none');
    if (unpriced.length) gaps.push({ area: 'services', level: 'missing', count: unpriced.length, text: `${plural(unpriced.length, 'service rate')} ha${unpriced.length === 1 ? 's' : 've'} no price for this season and no all-year price.` });
  }

  // Tour selling prices: seasons with dates can be matched to the site seasons; undated ones apply all year.
  const tourName = new Map(tours.rows.map((t) => [String(t.id), String(t.title)]));
  const activePricing = pricingSeasons.rows.filter((p) => p.status !== 'INACTIVE' && tourName.has(String(p.tour_id)));
  const undated = activePricing.filter((p) => !p.start_date || !p.end_date);
  const datedHere = activePricing.filter((p) => p.start_date && p.end_date && overlaps(window, { valid_from: p.start_date, valid_to: p.end_date }));
  const pricedTours = new Set(activePricing.map((p) => String(p.tour_id)));
  const publishedTours = tours.rows.filter((t) => t.status === 'published');
  const unpricedTours = publishedTours.filter((t) => !pricedTours.has(String(t.id)));
  if (undated.length) gaps.push({ area: 'tours', level: 'info', count: undated.length, href: '/admin/tours', text: `${plural(undated.length, 'tour pricing season')} ha${undated.length === 1 ? 's' : 've'} no dates, so ${undated.length === 1 ? 'it applies' : 'they apply'} all year and can't follow the site seasons.` });
  if (unpricedTours.length) gaps.push({ area: 'tours', level: 'info', count: unpricedTours.length, href: '/admin/tours', text: `${plural(unpricedTours.length, 'published tour')} ha${unpricedTours.length === 1 ? 's' : 've'} no selling prices.` });

  const defaults = settings.rows[0] ?? null;
  if (!settings.migrated) {
    // already reported with the services migration
  } else if (defaults && Number(defaults.markup_percent) === 0) {
    gaps.push({ area: 'settings', level: 'info', text: 'Markup is 0%, so quotes sell at cost until it is set.' });
  }

  return sendSuccess(res, 'Rates fetched successfully.', {
    year,
    season: season ? { id: season.id, name: season.name, start_month: season.start_month, end_month: season.end_month } : null,
    window,
    seasons,
    migrated: services.migrated && settings.migrated,
    hotels,
    parks: parkList,
    activities: activityList,
    services: serviceList,
    tours: {
      published: publishedTours.length,
      priced: [...pricedTours].filter((id) => publishedTours.some((t) => String(t.id) === id)).length,
      undated: undated.length,
      in_window: datedHere.map((p) => ({ id: p.id, tour: tourName.get(String(p.tour_id)), season_name: p.season_name, safari_style: p.safari_style, start_date: p.start_date, end_date: p.end_date }))
    },
    settings: defaults
      ? {
          markup_percent: Number(defaults.markup_percent),
          commission_percent: Number(defaults.commission_percent),
          round_to: Number(defaults.round_to),
          vehicle_capacity: Number(defaults.vehicle_capacity),
          updated_at: defaults.updated_at
        }
      : null,
    gaps
  });
});

const readService = async (id: string) => {
  const { data, error } = await supabase
    .from('service_rates')
    .select('id,name,category,basis,currency,supplier,notes,auto_fill,sort_order,updated_at,service_rate_prices(season_id,amount,child,resident,resident_child,single_supplement)')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) {
    if (missing(error)) throw notMigrated();
    throw new AppError('Unable to load the rate.', 500, [error]);
  }
  return data;
};

const saveService = async (id: string | null, body: Row, userId: string | null) => {
  const { prices, ...rate } = body;
  const { data, error } = await supabase.rpc('set_service_rate', { p_id: id, p_rate: rate, p_prices: prices, p_user: userId });
  if (error) {
    if (missing(error) || /set_service_rate/i.test(error.message ?? '')) throw notMigrated();
    if (error.code === 'P0002') throw new AppError('Rate not found.', 404);
    if (error.code === '23503') throw new AppError('One of the seasons no longer exists. Reload the page.', 422, [error]);
    throw new AppError('Unable to save the rate.', 500, [error]);
  }
  return String(data);
};

/** POST /rates/services */
export const createServiceRate = asyncHandler(async (req, res) => {
  const id = await saveService(null, req.body, req.user?.sub ?? null);
  const after = await readService(id);
  await safeAudit({ action: 'service_rates.create', entityType: 'service_rates', entityId: id, newData: after, req });
  return sendSuccess(res, 'Rate saved.', after, 201);
});

/** PUT /rates/services/:id */
export const updateServiceRate = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const before = await readService(id);
  if (!before) throw new AppError('Rate not found.', 404);
  await saveService(id, req.body, req.user?.sub ?? null);
  const after = await readService(id);
  await safeAudit({ action: 'service_rates.update', entityType: 'service_rates', entityId: id, oldData: before, newData: after, req });
  return sendSuccess(res, 'Rate saved.', after);
});

/** DELETE /rates/services/:id — kept in the table, hidden from the hub. */
export const deleteServiceRate = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const before = await readService(id);
  if (!before) throw new AppError('Rate not found.', 404);
  const { error } = await supabase.from('service_rates').update({ deleted_at: new Date().toISOString(), auto_fill: false }).eq('id', id);
  if (error) throw new AppError('Unable to delete the rate.', 500, [error]);
  await safeAudit({ action: 'service_rates.delete', entityType: 'service_rates', entityId: id, oldData: before, req });
  return sendSuccess(res, 'Rate deleted.', { id });
});

/** PUT /rates/settings */
export const saveRateSettings = asyncHandler(async (req, res) => {
  const { data: before, error: readError } = await supabase.from('rate_settings').select('*').eq('id', 1).maybeSingle();
  if (readError) {
    if (missing(readError)) throw notMigrated();
    throw new AppError('Unable to load the costing defaults.', 500, [readError]);
  }
  const { data, error } = await supabase
    .from('rate_settings')
    .upsert({ id: 1, ...req.body, updated_by: req.user?.sub ?? null, updated_at: new Date().toISOString() })
    .select('markup_percent,commission_percent,round_to,vehicle_capacity,updated_at')
    .single();
  if (error) throw new AppError('Unable to save the costing defaults.', 500, [error]);
  await safeAudit({ action: 'rate_settings.update', entityType: 'rate_settings', entityId: '1', oldData: before, newData: data, req });
  return sendSuccess(res, 'Costing defaults saved.', data);
});

/**
 * GET /rates/catalog — every rate the quotation builder can price from: lodges
 * with their rate seasons, room types, room and child rates; parks with fees;
 * activities with cost versions; service rates with season prices; the site
 * seasons and the costing defaults. Lodges without a rate sheet are listed too,
 * so they can still be picked and priced by hand.
 */
export const ratesCatalog = asyncHandler(async (_req, res) => {
  const [seasons, settings, lodges, destinations, sheets, lodgeSeasons, roomTypes, roomRates, childRates, parks, parkRates, activities, activityCosts, services, servicePrices] =
    await Promise.all([
      readAll('seasons', 'id,name,start_month,end_month', ['sort_order'], (q) => q.is('deleted_at', null).eq('status', 'published')),
      readAll('rate_settings', 'markup_percent,commission_percent,round_to,vehicle_capacity', ['id']),
      readAll('lodges', 'id,name,destination_id,park_area', ['name'], (q) => q.is('deleted_at', null)),
      readAll('destinations', 'id,name', ['name'], (q) => q.is('deleted_at', null)),
      readAll('lodge_rate_sheets', 'lodge_id,currency', ['lodge_id']),
      readAll('lodge_rate_seasons', 'id,lodge_id,name,valid_from,valid_to', ['valid_from', 'id']),
      readAll('lodge_rate_room_types', 'id,lodge_id,name,sort_order', ['sort_order', 'id']),
      readAll('lodge_room_rates', 'season_id,room_type_id,occupancy,meal_plan,amount', ['season_id', 'room_type_id', 'occupancy', 'meal_plan']),
      readAll('lodge_child_rates', 'season_id,room_type_id,min_age,max_age,meal_plan,amount', ['id']),
      readAll('park_fee_parks', 'destination_id', ['destination_id']),
      readAll('park_fee_rates', 'destination_id,fee_kind,traveller_category,currency,valid_from,valid_to,min_age,max_age,charging_unit,amount', ['id']),
      readAll('activities', 'id,name,destination_id', ['name'], (q) => q.is('deleted_at', null)),
      readAll('activity_cost_rates', '*', ['valid_from', 'id']),
      readAll('service_rates', 'id,name,category,basis,currency,auto_fill', ['category', 'sort_order', 'name'], (q) => q.is('deleted_at', null)),
      readAll('service_rate_prices', 'service_rate_id,season_id,amount,child,resident,resident_child,single_supplement', ['id'])
    ]);

  const destinationName = new Map(destinations.rows.map((d) => [String(d.id), String(d.name)]));
  const sheetBy = new Map(sheets.rows.map((s) => [String(s.lodge_id), s]));
  // Where each lodge stands; empty until the fee zone migration has run.
  const feeRows = await readAll('lodge_rate_sheets', 'lodge_id,fee_zone,fee_destination_id,fee_service_rate_id,fees_included', ['lodge_id']).catch(() => ({ rows: [] as Row[], migrated: false }));
  const feeBy = new Map(feeRows.rows.map((s) => [String(s.lodge_id), s]));
  const seasonsBy = groupBy(lodgeSeasons.rows, 'lodge_id');
  const roomsBy = groupBy(roomTypes.rows, 'lodge_id');
  const ratesBySeason = groupBy(roomRates.rows, 'season_id');
  const childBySeason = groupBy(childRates.rows, 'season_id');
  const parkRatesBy = groupBy(parkRates.rows, 'destination_id');
  // Every destination can be picked as a park, so a quote can be laid out before its fees are entered
  // (the row then says the fee is missing and links to Park Fees).
  const parkIds = new Set([...parks.rows.map((p) => String(p.destination_id)), ...parkRatesBy.keys(), ...destinations.rows.map((d) => String(d.id))]);
  const costsBy = groupBy(activityCosts.rows, 'activity_id');
  const pricesBy = groupBy(servicePrices.rows, 'service_rate_id');
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const s0 = settings.rows[0];
  // Fees can be in shillings while the quote is in dollars: the builder converts with these.
  const latest = await currencyService.getLatestRates();

  return sendSuccess(res, 'Rate catalog fetched successfully.', {
    seasons: seasons.rows.map((s) => ({ id: s.id, name: s.name, start_month: Number(s.start_month), end_month: Number(s.end_month) })),
    exchange: {
      base: latest.baseCurrency,
      as_of: latest.lastUpdated,
      rates: Object.fromEntries(Object.entries(latest.rates).map(([code, rate]) => [code, Number(rate)]))
    },
    settings: {
      markup_percent: Number(s0?.markup_percent ?? 0),
      commission_percent: Number(s0?.commission_percent ?? 0),
      round_to: Number(s0?.round_to ?? 1),
      vehicle_capacity: Number(s0?.vehicle_capacity ?? 6)
    },
    lodges: lodges.rows.map((l) => {
      const own = seasonsBy.get(String(l.id)) ?? [];
      return {
        id: l.id,
        name: l.name,
        destination: destinationName.get(String(l.destination_id)) ?? null,
        currency: sheetBy.get(String(l.id))?.currency ?? null,
        fee_zone: feeBy.get(String(l.id))?.fee_zone ?? null,
        fee_destination_id: feeBy.get(String(l.id))?.fee_destination_id ?? null,
        fee_service_rate_id: feeBy.get(String(l.id))?.fee_service_rate_id ?? null,
        fees_included: Boolean(feeBy.get(String(l.id))?.fees_included),
        fee_hint: feeZoneHint(l.park_area as string | null, destinationName.get(String(l.destination_id))),
        room_types: (roomsBy.get(String(l.id)) ?? []).map((r) => ({ id: r.id, name: r.name })),
        seasons: own.map((s) => ({ id: s.id, name: s.name, valid_from: s.valid_from, valid_to: s.valid_to })),
        rates: own.flatMap((s) => (ratesBySeason.get(String(s.id)) ?? []).map((r) => ({ ...r, occupancy: Number(r.occupancy), amount: Number(r.amount) }))),
        child_rates: own.flatMap((s) =>
          (childBySeason.get(String(s.id)) ?? []).map((r) => ({ ...r, min_age: Number(r.min_age), max_age: Number(r.max_age), amount: Number(r.amount) }))
        )
      };
    }),
    parks: [...parkIds]
      .map((id) => ({
        id,
        name: destinationName.get(id) ?? 'Unknown destination',
        rates: (parkRatesBy.get(id) ?? []).map((r) => ({
          fee_kind: r.fee_kind,
          traveller_category: r.traveller_category,
          currency: r.currency,
          valid_from: r.valid_from,
          valid_to: r.valid_to,
          min_age: Number(r.min_age),
          max_age: Number(r.max_age),
          charging_unit: r.charging_unit,
          amount: Number(r.amount)
        }))
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    destinations: destinations.rows.map((d) => ({ id: d.id, name: d.name })),
    activities: activities.rows.map((a) => ({
      id: a.id,
      name: a.name,
      destination_id: a.destination_id ?? null,
      destination: destinationName.get(String(a.destination_id)) ?? null,
      costs: (costsBy.get(String(a.id)) ?? []).map((c) => ({ destination_id: c.destination_id ?? null, amount: Number(c.amount), child_amount: n(c.child_amount), currency: c.currency, basis: c.basis, valid_from: c.valid_from, valid_to: c.valid_to }))
    })),
    services: services.rows.map((s) => ({
      ...s,
      prices: (pricesBy.get(String(s.id)) ?? []).map((p) => ({
        season_id: p.season_id ?? null,
        amount: n(p.amount),
        child: n(p.child),
        resident: n(p.resident),
        resident_child: n(p.resident_child),
        single_supplement: n(p.single_supplement)
      }))
    }))
  });
});
