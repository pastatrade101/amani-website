/**
 * The quotation builder's pricing engine. A quote holds one or more options,
 * each a list of days; each day a list of cost lines that point at a rate in
 * CMS → Rates (a lodge, a park, an activity, a service) or carry their own
 * price. Each day's date picks the rate in force that day: the lodge season
 * covering the night, the park fee valid that day, the activity cost version,
 * and for services the site season's price (all-year as the fallback). The
 * group (adults, children, single rooms, residency) sets the quantities.
 *
 * Costs are split into what each adult pays, what each child pays, what is
 * shared by the whole group (vehicles, guides, fixed fees) and single room
 * supplements, so the selling price comes out per adult, per child and per
 * single supplement, after markup and agent commission, rounded up.
 */

export type Residency = 'non_resident' | 'resident' | 'citizen';
export const RESIDENCY_LABEL: Record<Residency, string> = { non_resident: 'Non-residents', resident: 'Residents', citizen: 'East African citizens' };
export type FeeZone = 'national_park' | 'conservation_area' | 'wma' | 'outside';
export const FEE_ZONE_LABEL: Record<FeeZone, string> = {
  national_park: 'Inside a national park or reserve',
  conservation_area: 'Inside a conservation area (Ngorongoro)',
  wma: 'In a Wildlife Management Area (WMA)',
  outside: 'Outside protected areas'
};
export const FEE_ZONE_HINT: Record<FeeZone, string> = {
  national_park: "Each guest pays the park's concession fee every night, from Park Fees.",
  conservation_area: "Each guest pays the conservation area's fee every night, from Park Fees.",
  wma: 'Each guest pays the WMA bed-night fee every night, usually far below a park concession fee. Kept in Rates as an Area fee.',
  outside: 'No nightly park fee. Park entry is paid on the days the group goes in.'
};
export type LineKind = 'hotel' | 'park' | 'activity' | 'service' | 'custom';
export type Basis = 'per_person' | 'per_vehicle' | 'per_room' | 'per_group' | 'per_day';
export type FeeKind = 'entry' | 'camping' | 'concession';
export type MealPlan = 'BB' | 'HB' | 'FB';

export const LINE_KINDS: { id: LineKind; label: string }[] = [
  { id: 'hotel', label: 'Hotel or camp' },
  { id: 'park', label: 'Park fee' },
  { id: 'activity', label: 'Activity' },
  { id: 'service', label: 'Transport or service' },
  { id: 'custom', label: 'Own item' }
];
export const BASES: { id: Basis; label: string }[] = [
  { id: 'per_person', label: 'Per person' },
  { id: 'per_vehicle', label: 'Per vehicle' },
  { id: 'per_room', label: 'Per room' },
  { id: 'per_group', label: 'Per group' },
  { id: 'per_day', label: 'Per day' }
];
export const FEE_KIND_LABEL: Record<FeeKind, string> = { entry: 'Entry', camping: 'Camping', concession: 'Concession' };
export const MEAL_LABEL: Record<MealPlan, string> = { BB: 'Bed & breakfast', HB: 'Half board', FB: 'Full board' };

export type CostLine = {
  id: string;
  kind: LineKind;
  ref_id: string;
  label: string;
  basis: Basis;
  qty: string;
  unit_price: string;
  room_type_id?: string;
  meal_plan?: MealPlan;
  fee_kind?: FeeKind;
  /** Activities priced per park: the park, 'any' for the price used everywhere else, empty to follow the day's park fees. */
  place_id?: string;
};
export type CostDay = { id: string; title: string; description: string; lines: CostLine[] };
export type CostOption = { id: string; name: string; days: CostDay[] };
export type Costing = {
  version: 1;
  residency: Residency;
  singles: number;
  vehicles: string;
  rooms: string;
  markup_percent: string;
  commission_percent: string;
  active: number;
  options: CostOption[];
};

type Dated = { valid_from: string; valid_to: string };
export type Catalog = {
  /** Units of each currency per one unit of base, from CMS → Exchange Rates. */
  exchange?: { base: string; as_of: string | null; rates: Record<string, number> };
  seasons: Array<{ id: string; name: string; start_month: number; end_month: number }>;
  settings: { markup_percent: number; commission_percent: number; round_to: number; vehicle_capacity: number };
  lodges: Array<{
    id: string;
    name: string;
    destination: string | null;
    currency: string | null;
    fee_zone?: FeeZone | null;
    fee_destination_id?: string | null;
    fee_service_rate_id?: string | null;
    fees_included?: boolean;
    fee_hint?: FeeZone | null;
    room_types: Array<{ id: string; name: string }>;
    seasons: Array<Dated & { id: string; name: string }>;
    rates: Array<{ season_id: string; room_type_id: string; occupancy: number; meal_plan: MealPlan; amount: number }>;
    child_rates: Array<{ season_id: string; room_type_id: string; min_age: number; max_age: number; meal_plan: MealPlan; amount: number }>;
  }>;
  destinations?: Array<{ id: string; name: string }>;
  parks: Array<{
    id: string;
    name: string;
    rates: Array<Dated & { fee_kind: FeeKind; traveller_category: string; min_age: number; max_age: number; charging_unit: string; amount: number; currency: string }>;
  }>;
  activities: Array<{ id: string; name: string; destination: string | null; destination_id?: string | null; costs: Array<Dated & { destination_id?: string | null; amount: number; child_amount?: number | null; currency: string; basis: string }> }>;
  services: Array<{
    id: string;
    name: string;
    category: string;
    basis: Basis;
    currency: string;
    auto_fill: boolean;
    prices: Array<{ season_id: string | null; amount: number | null; child: number | null; resident: number | null; resident_child: number | null; single_supplement: number | null }>;
  }>;
};

export type Group = { adults: number; children: number; singles: number; residency: Residency; vehicles: number; rooms: number; pax: number };
export type LineResult = {
  amount: number;
  adult: number;
  child: number;
  shared: number;
  single: number;
  unit: number | null;
  qtyLabel: string;
  auto: string;
  missing: boolean;
  note: string;
  name: string;
  used: boolean;
  /** Hotel nights: the park, conservation area or WMA fee included in amount. */
  levy: number;
  /** Advice that does not stop the price, with where to act on it. */
  warn: string;
  warnHref?: string;
  /** The currencies its rates were entered in; empty for a typed price. */
  from: string[];
  /** Activities priced per park: the place whose price is used, '' for the price used everywhere. */
  place: string;
  /** When a rate exists but starts after this day: the first day it applies. */
  starts: string;
};

const ADULT_AGE = 30;
const CHILD_AGE = 10;
const cents = (n: number) => Math.round(n * 100) / 100;
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';
const num = (v: unknown) => {
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const validOn = (r: Dated, date: string) => r.valid_from <= date && r.valid_to >= date;

const ADJECTIVE: Record<Residency, string> = { non_resident: 'non-resident', resident: 'resident', citizen: 'citizen' };
const niceDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Why no dated rate applies: none entered, the dates start later or ended, or there is a gap. `what` is a plural, "entry fees". */
const whyNot = (out: LineResult, what: string, ranges: Dated[], date: string): string => {
  if (!date) return 'Add a start date';
  if (!ranges.length) return `No ${what} entered yet`;
  const from = ranges.reduce((a, r) => (r.valid_from < a ? r.valid_from : a), ranges[0].valid_from);
  const to = ranges.reduce((a, r) => (r.valid_to > a ? r.valid_to : a), ranges[0].valid_to);
  out.starts = ranges.map((r) => r.valid_from).filter((d) => d > date).sort()[0] ?? '';
  if (date < from || date > to) return `The ${what} entered run from ${niceDate(from)} to ${niceDate(to)}, and this day is ${niceDate(date)}`;
  return `The ${what} entered skip ${niceDate(date)}`;
};

/**
 * The rates in the quote's currency. A park charges citizens in shillings, a
 * lodge may contract in euros: each amount is converted before it is added.
 * Rates that cannot be converted are left out, never added at face value.
 */
export const inCurrency = (cat: Catalog, currency: string): { catalog: Catalog; leftOut: string[] } => {
  const leftOut = new Set<string>();
  const factor = (from: string | null) => {
    if (!from || from === currency) return 1;
    const a = cat.exchange?.rates[from];
    const b = cat.exchange?.rates[currency];
    if (a && b) return b / a;
    leftOut.add(from);
    return null;
  };
  const by = (v: number | null, f: number) => (v === null ? null : f === 1 ? v : cents(v * f));
  /** Rows with their own currency. Each keeps the one it was entered in. */
  const each = <T extends { amount: number; currency: string }>(rows: T[]) =>
    rows.flatMap((x) => {
      const f = factor(x.currency);
      return f === null ? [] : [{ ...x, amount: by(x.amount, f) as number }];
    });
  const catalog: Catalog = {
    ...cat,
    lodges: cat.lodges.map((l) => {
      const f = l.seasons.length ? factor(l.currency) : 1;
      if (f === 1) return l;
      const all = <T extends { amount: number }>(rows: T[]) => (f === null ? [] : rows.map((x) => ({ ...x, amount: by(x.amount, f) as number })));
      return { ...l, rates: all(l.rates), child_rates: all(l.child_rates) };
    }),
    parks: cat.parks.map((p) => ({ ...p, rates: each(p.rates) })),
    activities: cat.activities.map((a) => ({
      ...a,
      costs: each(a.costs.map((c) => ({ ...c, child_amount: by(c.child_amount ?? null, factor(c.currency) ?? 1) })))
    })),
    services: cat.services.map((s) => {
      const f = factor(s.currency);
      if (f === 1) return s;
      return {
        ...s,
        prices: f === null ? [] : s.prices.map((p) => ({ ...p, amount: by(p.amount, f), child: by(p.child, f), resident: by(p.resident, f), resident_child: by(p.resident_child, f), single_supplement: by(p.single_supplement, f) }))
      };
    })
  };
  return { catalog, leftOut: [...leftOut] };
};

/** The earliest start on or after which every rate this option uses has begun, or '' when none starts later. */
export const startThatFits = (days: Totals['days']): string =>
  days.flatMap((d, i) => d.lines.filter((l) => l.starts).map((l) => addDays(l.starts, -i))).sort().at(-1) ?? '';

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const addDays = (iso: string, n: number) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso ?? '')) return '';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const seasonOn = (seasons: Catalog['seasons'], date: string) => {
  if (!date) return null;
  const month = Number(date.slice(5, 7));
  return (
    seasons.find((s) => (s.start_month <= s.end_month ? month >= s.start_month && month <= s.end_month : month >= s.start_month || month <= s.end_month)) ??
    null
  );
};

/** The travellers, and the vehicles and rooms they need unless set by hand. */
export const groupOf = (adults: number, children: number, costing: Pick<Costing, 'singles' | 'vehicles' | 'rooms' | 'residency'>, capacity: number): Group => {
  const a = Math.max(0, Math.round(adults || 0));
  const c = Math.max(0, Math.round(children || 0));
  const singles = Math.min(a, Math.max(0, Math.round(costing.singles || 0)));
  const pax = a + c;
  const vehicles = blank(costing.vehicles) ? Math.max(1, Math.ceil(pax / Math.max(1, capacity || 6))) : num(costing.vehicles);
  const rooms = blank(costing.rooms) ? Math.max(1, singles + Math.ceil((a - singles) / 2)) : num(costing.rooms);
  return { adults: a, children: c, singles, residency: costing.residency, vehicles, rooms, pax };
};

const empty = (name: string, used: boolean): LineResult => ({ amount: 0, adult: 0, child: 0, shared: 0, single: 0, unit: null, qtyLabel: '', auto: '', missing: used, note: '', name, used, levy: 0, warn: '', from: [], place: '', starts: '' });

/** A shared cost: so many vehicles, rooms or one group, at a unit price. */
const sharedCost = (line: CostLine, basis: Basis, unit: number, g: Group, out: LineResult) => {
  const auto = basis === 'per_vehicle' ? g.vehicles : basis === 'per_room' ? g.rooms : 1;
  const qty = blank(line.qty) ? auto : num(line.qty);
  out.unit = unit;
  out.shared = qty * unit;
  out.auto = basis === 'per_vehicle' ? `${auto} veh` : basis === 'per_room' ? `${auto} rm` : '1';
  out.qtyLabel = String(qty);
};

/** A per-person cost: each adult and child at their price, singles paying their supplement. */
const personCost = (line: CostLine, a: number, c: number, s: number, g: Group, out: LineResult) => {
  out.unit = a;
  if (!blank(line.qty)) {
    const qty = num(line.qty);
    out.shared = qty * a;
    out.qtyLabel = `${qty} pax`;
  } else {
    out.adult = g.adults * a;
    out.child = g.children * c;
    out.single = g.singles * s;
    out.qtyLabel = g.children ? `${g.adults}A + ${g.children}C` : `${g.adults} pax`;
  }
  out.auto = g.children ? `${g.adults}A + ${g.children}C` : `${g.adults} pax`;
};

/** An activity's prices where the line happens: the chosen park, else a park this day pays fees for, else the price for every place. */
const activityPrices = (act: Catalog['activities'][number], line: CostLine, dayParks: string[]) => {
  const perPark = act.costs.filter((c) => c.destination_id);
  const place = line.place_id === 'any' ? '' : line.place_id || dayParks.find((id) => perPark.some((c) => c.destination_id === id)) || '';
  return { perPark, place, own: perPark.filter((c) => c.destination_id === place), everywhere: act.costs.filter((c) => !c.destination_id) };
};

/** One line on one date. dayParks: the parks the same day pays fees for. */
export const calcLine = (line: CostLine, g: Group, date: string, cat: Catalog, dayParks: string[] = []): LineResult => {
  const manual = !blank(line.unit_price);
  const price = num(line.unit_price);

  if (line.kind === 'custom') {
    const out = empty(line.label, Boolean(line.label || manual));
    if (!out.used) return out;
    if (line.basis === 'per_person') personCost(line, price, price, 0, g, out);
    else sharedCost(line, line.basis, price, g, out);
    out.missing = !manual;
    return finish(out);
  }

  if (line.kind === 'service') {
    const s = cat.services.find((x) => x.id === line.ref_id);
    const out = empty(line.label || s?.name || '', Boolean(line.ref_id));
    if (!s) return out;
    const { season, p, a: rateA, c: rateC } = servicePrice(s, g, date, cat);
    const a = manual ? price : rateA;
    const c = manual ? price : rateC;
    if (a === null || a === undefined) return { ...out, missing: true, note: 'No price for this season' };
    if (s.basis === 'per_person') personCost(line, a, c ?? a, p?.single_supplement ?? 0, g, out);
    else sharedCost(line, s.basis, a, g, out);
    out.missing = false;
    if (!manual) out.from = [s.currency];
    out.note = manual ? 'Price set here' : season && p?.season_id === season.id ? season.name : 'All-year price';
    return finish(out);
  }

  if (line.kind === 'activity') {
    const act = cat.activities.find((x) => x.id === line.ref_id);
    const out = empty(line.label || act?.name || '', Boolean(line.ref_id));
    if (!act) return out;
    const { perPark, place, own, everywhere } = activityPrices(act, line, dayParks);
    const here = [...own, ...everywhere];
    const cost = here.find((x) => validOn(x, date)) ?? (date ? null : here[0] ?? null);
    const placeName = (id: string) => cat.destinations?.find((d) => d.id === id)?.name ?? 'this park';
    if (cost?.destination_id) out.place = placeName(cost.destination_id);
    const unit = manual ? price : cost?.amount ?? null;
    if (unit === null) return { ...out, missing: true, note: !here.length && perPark.length ? 'Its price depends on the park: choose where it happens' : whyNot(out, 'costs', here, date), starts: out.starts };
    const basis: Basis = cost?.basis === 'per_vehicle' ? 'per_vehicle' : cost?.basis === 'per_participant' || !cost ? 'per_person' : 'per_group';
    if (!manual) out.from = cost ? [cost.currency] : [];
    const child = manual ? unit : (cost?.child_amount ?? unit);
    if (basis === 'per_person') personCost(line, unit, child, 0, g, out);
    else sharedCost(line, basis, unit, g, out);
    out.missing = false;
    if (!manual) {
      const parts = [
        out.place ? `Price for ${out.place}` : perPark.length ? 'Price for all other places' : '',
        basis === 'per_person' && g.children ? (cost?.child_amount != null ? child === 0 ? 'children free' : `children ${child}` : 'children at the adult price') : ''
      ].filter(Boolean);
      out.note = parts.join(', ');
      out.note = out.note.charAt(0).toUpperCase() + out.note.slice(1);
    }
    return finish(out);
  }

  if (line.kind === 'park') {
    const park = cat.parks.find((x) => x.id === line.ref_id);
    const kind = line.fee_kind ?? 'entry';
    const out = empty(line.label || (park ? `${park.name} ${FEE_KIND_LABEL[kind].toLowerCase()} fee` : ''), Boolean(line.ref_id));
    if (!park) return out;
    const fee = parkFee(park, kind, g, date);
    const a = manual ? price : fee.a;
    const c = manual ? price : fee.c ?? a;
    if (a === null) return { ...out, missing: true, note: fee.why(out), starts: out.starts };
    if (!manual) out.from = [fee.from];
    personCost(line, a, c ?? a, 0, g, out);
    out.missing = false;
    return finish(out);
  }

  // hotel
  const lodge = cat.lodges.find((x) => x.id === line.ref_id);
  const out = empty(line.label || lodge?.name || '', Boolean(line.ref_id));
  if (!lodge) return out;
  const room = hotelRoom(line, lodge, g, date, manual, price, out);
  if (!room.missing) addLevy(room, lodge, g, date, cat);
  return finish(room);
};

type Lodge = Catalog['lodges'][number];

/** The price of a service on a date: the site season's price, else all year; residents' and citizens' columns when set. */
const servicePrice = (s: Catalog['services'][number], g: Group, date: string, cat: Catalog) => {
  const season = seasonOn(cat.seasons, date);
  const p = (season && s.prices.find((x) => x.season_id === season.id)) || s.prices.find((x) => x.season_id === null) || null;
  const base = p?.amount ?? null;
  const local = g.residency !== 'non_resident';
  const a = local ? (p?.resident ?? base) : base;
  const c = local ? (p?.resident_child ?? p?.child ?? a) : (p?.child ?? a);
  return { season, p, a, c };
};

/** A park fee per person on a date, by the group's residency and the age bands. */
const parkFee = (park: Catalog['parks'][number], kind: FeeKind, g: Group, date: string) => {
  const today = park.rates.filter((r) => r.fee_kind === kind && r.traveller_category === g.residency && validOn(r, date));
  const band = (age: number) => today.find((r) => age >= r.min_age && age <= r.max_age)?.amount ?? null;
  const own = park.rates.filter((r) => r.fee_kind === kind && r.traveller_category === g.residency);
  return {
    a: band(ADULT_AGE),
    c: band(CHILD_AGE),
    from: today[0]?.currency ?? '',
    why: (out: LineResult) => whyNot(out, `${ADJECTIVE[g.residency]} ${kind} fees`, own, date)
  };
};

/**
 * The nightly fee for where the lodge stands, added per guest: a park's or
 * conservation area's concession fee, or the (lower) WMA bed-night fee.
 * Nothing when the lodge is outside, or its rates already include the fee.
 */
const addLevy = (out: LineResult, lodge: Lodge, g: Group, date: string, cat: Catalog) => {
  const fix = `/admin/lodge-rates?lodge=${lodge.id}`;
  const zone = lodge.fee_zone ?? null;
  if (!zone) {
    out.warn = lodge.fee_hint
      ? `Looks ${FEE_ZONE_LABEL[lodge.fee_hint].toLowerCase()}, but that is not confirmed, so no park or WMA fee is added`
      : 'Where this lodge stands is not set, so no park or WMA fee is added';
    out.warnHref = fix;
    return;
  }
  if (zone === 'outside') return;
  if (lodge.fees_included) {
    out.note += ', park fee included in the rate';
    return;
  }
  let a: number | null = null;
  let c: number | null = null;
  let label = '';
  let levyFrom = '';
  if (zone === 'wma') {
    const s = cat.services.find((x) => x.id === lodge.fee_service_rate_id);
    if (!s) {
      out.warn = 'This lodge is in a WMA, but no WMA fee is chosen for it';
      out.warnHref = fix;
      return;
    }
    ({ a, c } = servicePrice(s, g, date, cat));
    label = s.name;
    levyFrom = s.currency;
    if (a === null) {
      out.warn = `${s.name} has no price for this season`;
      out.warnHref = `/admin/rates?edit=${s.id}`;
      return;
    }
  } else {
    const park = cat.parks.find((x) => x.id === lodge.fee_destination_id);
    if (!park) {
      out.warn = "Choose which park's fee this lodge pays";
      out.warnHref = fix;
      return;
    }
    const fee = parkFee(park, 'concession', g, date);
    ({ a, c } = fee);
    levyFrom = fee.from;
    label = `${park.name} concession`;
    if (a === null) {
      out.warn = `No ${park.name} nightly fee added. ${fee.why(out)}`;
      out.warnHref = `/admin/park-fees?destination=${park.id}`;
      return;
    }
  }
  const child = c ?? a;
  out.from = [...out.from, levyFrom];
  out.adult += g.adults * a;
  out.child += g.children * child;
  out.levy = cents(g.adults * a + g.children * child);
  out.note += `, plus ${label} ${a} per adult${g.children ? `, ${child} per child` : ''}`;
};

/** The room part of a hotel night. */
const hotelRoom = (line: CostLine, lodge: Lodge, g: Group, date: string, manual: boolean, price: number, out: LineResult): LineResult => {
  if (manual) {
    // A typed price is per person sharing per night.
    personCost(line, price, price, 0, g, out);
    out.missing = false;
    out.note = 'Price set here, per person';
    return out;
  }
  const season = lodge.seasons.find((s) => validOn(s, date));
  if (!season) return { ...out, missing: true, note: whyNot(out, 'room rates', lodge.seasons, date), starts: out.starts };
  const room = line.room_type_id || lodge.room_types[0]?.id || '';
  const meal = line.meal_plan ?? (['FB', 'HB', 'BB'] as MealPlan[]).find((m) => lodge.rates.some((r) => r.season_id === season.id && r.room_type_id === room && r.meal_plan === m)) ?? 'FB';
  const rate = (occ: number) => lodge.rates.find((r) => r.season_id === season.id && r.room_type_id === room && r.meal_plan === meal && r.occupancy === occ)?.amount ?? null;
  const double = rate(2);
  const single = rate(1);
  if (double === null && single === null) return { ...out, missing: true, note: `No ${MEAL_LABEL[meal].toLowerCase()} price in ${season.name}` };
  const sharing = g.adults - g.singles;
  const base = double !== null ? double / 2 : (single as number);
  const singleRoom = single ?? (double as number);
  out.unit = cents(base);
  out.adult = g.adults * base;
  out.single = g.singles * (singleRoom - base);
  // An odd adult left over when the others share pays a single room; spread across the group.
  if (sharing % 2 === 1) out.shared = singleRoom - base;
  if (g.children) {
    const child = lodge.child_rates
      .filter((r) => r.season_id === season.id && r.room_type_id === room && r.meal_plan === meal)
      .sort((x, y) => x.min_age - y.min_age)[0];
    if (child) out.child = g.children * child.amount;
    else out.note = 'No child rate: children counted at no charge';
  }
  out.qtyLabel = g.children ? `${g.adults}A + ${g.children}C` : `${g.adults} pax`;
  out.auto = out.qtyLabel;
  out.missing = false;
  out.from = lodge.currency ? [lodge.currency] : [];
  out.note ||= `${season.name}, ${meal}`;
  return out;
};

const finish = (out: LineResult) => {
  out.amount = cents(out.adult + out.child + out.shared + out.single);
  return out;
};

export type Totals = {
  group: Group;
  days: Array<{ date: string; season: string | null; total: number; lines: LineResult[] }>;
  cost: number;
  markup: number;
  commission: number;
  gross: number;
  perAdult: number;
  perChild: number;
  singleSupplement: number;
  perPerson: number;
  profit: number;
  missing: number;
  markupRate: number;
  commissionRate: number;
};

/** The whole option: every day's lines, then markup, commission and rounding. */
export const totals = (option: CostOption, costing: Costing, adults: number, children: number, start: string, cat: Catalog): Totals => {
  const g = groupOf(adults, children, costing, cat.settings.vehicle_capacity);
  let cost = 0, adult = 0, child = 0, shared = 0, single = 0, missing = 0;
  const days = option.days.map((d, i) => {
    const date = addDays(start, i);
    const parks = d.lines.filter((l) => l.kind === 'park' && l.ref_id).map((l) => l.ref_id);
    const lines = d.lines.map((l) => calcLine(l, g, date, cat, parks));
    let total = 0;
    for (const x of lines) {
      total += x.amount;
      adult += x.adult;
      child += x.child;
      shared += x.shared;
      single += x.single;
      if (x.missing) missing++;
    }
    cost += total;
    return { date, season: seasonOn(cat.seasons, date)?.name ?? null, total: cents(total), lines };
  });
  const m = num(blank(costing.markup_percent) ? cat.settings.markup_percent : costing.markup_percent) / 100;
  const cm = Math.min(0.9, num(blank(costing.commission_percent) ? cat.settings.commission_percent : costing.commission_percent) / 100);
  const factor = (1 + m) / (1 - cm);
  const step = Math.max(1, cat.settings.round_to || 1);
  const up = (v: number) => (step > 1 ? Math.ceil(v / step - 1e-9) * step : cents(v));
  const sharedEach = g.pax ? shared / g.pax : 0;
  const perAdult = g.adults ? up((adult / g.adults + sharedEach) * factor) : 0;
  const perChild = g.children ? up((child / g.children + sharedEach) * factor) : 0;
  const singleSupplement = g.singles ? up((single / g.singles) * factor) : 0;
  const gross = g.pax ? perAdult * g.adults + perChild * g.children + singleSupplement * g.singles : cents(cost * factor);
  const commission = cents(gross * cm);
  return {
    group: g,
    days,
    cost: cents(cost),
    markup: cents(cost * m),
    commission,
    gross: cents(gross),
    perAdult,
    perChild,
    singleSupplement,
    perPerson: g.pax ? cents(gross / g.pax) : 0,
    profit: cents(gross - commission - cost),
    missing,
    markupRate: m,
    commissionRate: cm
  };
};

/** Price per adult for groups of 1 to n adults sharing, for the "by group size" table. */
export const groupScale = (option: CostOption, costing: Costing, start: string, cat: Catalog, upTo = 6) =>
  Array.from({ length: upTo }, (_, i) => {
    const t = totals(option, { ...costing, singles: 0, vehicles: '', rooms: '' }, i + 1, 0, start, cat);
    return { people: i + 1, perAdult: t.perAdult, total: t.gross };
  });

export const newLine = (kind: LineKind, ref_id = ''): CostLine => ({ id: uid(), kind, ref_id, label: '', basis: 'per_group', qty: '', unit_price: '' });

/** A new day starts with a hotel, a park fee, and the services marked to fill new days. */
export const newDay = (cat: Catalog | null): CostDay => ({
  id: uid(),
  title: '',
  description: '',
  lines: [
    newLine('hotel'),
    { ...newLine('park'), fee_kind: 'entry' },
    ...(cat?.services.filter((s) => s.auto_fill).map((s) => newLine('service', s.id)) ?? [])
  ]
});

export const newCosting = (cat: Catalog | null, days = 3): Costing => ({
  version: 1,
  residency: 'non_resident',
  singles: 0,
  vehicles: '',
  rooms: '',
  markup_percent: '',
  commission_percent: '',
  active: 0,
  options: [{ id: uid(), name: 'Option A', days: Array.from({ length: days }, () => newDay(cat)) }]
});

export const cloneDays = (days: CostDay[]): CostDay[] =>
  days.map((d) => ({ ...d, id: uid(), lines: d.lines.map((l) => ({ ...l, id: uid() })) }));

/** What the traveller's quote shows: prices per adult, per child and the single supplement, never costs. */
export const quoteItems = (t: Totals, optionName: string, currency: string) => {
  const items: Array<{ label: string; amount: string }> = [];
  const prefix = optionName ? `${optionName}: ` : '';
  const fmt = (n: number) => n.toFixed(2);
  if (t.group.adults) items.push({ label: `${prefix}${t.group.adults} adult${t.group.adults === 1 ? '' : 's'} at ${currency} ${fmt(t.perAdult)} each`, amount: fmt(t.perAdult * t.group.adults) });
  if (t.group.children) items.push({ label: `${prefix}${t.group.children} child${t.group.children === 1 ? '' : 'ren'} at ${currency} ${fmt(t.perChild)} each`, amount: fmt(t.perChild * t.group.children) });
  if (t.group.singles) items.push({ label: `${prefix}single room supplement × ${t.group.singles}`, amount: fmt(t.singleSupplement * t.group.singles) });
  if (!t.group.pax) items.push({ label: `${prefix}safari`, amount: fmt(t.gross) });
  return items;
};

export const isCosting = (v: unknown): v is Costing =>
  Boolean(v && typeof v === 'object' && (v as Costing).version === 1 && Array.isArray((v as Costing).options) && (v as Costing).options.length);

/**
 * Where to fix a row that cannot be priced: the CMS page that holds its rate,
 * opened in a new tab so the quote being built is not lost.
 */
export const fixFor = (line: CostLine, result: LineResult, cat: Catalog): { text: string; href?: string } | null => {
  if (!result.missing) return null;
  if (line.kind === 'hotel') return { text: result.starts ? "Check this lodge's rate dates" : "Add this lodge's rates", href: `/admin/lodge-rates?lodge=${line.ref_id}` };
  if (line.kind === 'park') return { text: result.starts ? 'Check the fee dates' : 'Add the fee in Park Fees', href: `/admin/park-fees?destination=${line.ref_id}` };
  if (line.kind === 'activity') {
    const act = cat.activities.find((a) => a.id === line.ref_id);
    return { text: act?.costs.length ? (result.starts ? 'Check its cost dates' : 'Open its prices') : 'Add its cost', href: `/admin/activity-costs?activity=${line.ref_id}` };
  }
  if (line.kind === 'service') return { text: 'Add a price in Rates', href: `/admin/rates?edit=${line.ref_id}` };
  return { text: 'Type a price, or change the row to "Transport or service" to use a rate you saved in Rates' };
};
