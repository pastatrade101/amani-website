/**
 * Hotel and camp rates (CMS → Hotel Rates): the rate sheet the API sends, and
 * the checks and stay calculation the editor runs. Prices are total room
 * prices per night: a double at 150 per adult sharing is saved as 300. Each
 * night is priced on its own, from the season that night falls in. Money is
 * added in cents.
 */

export const MEAL_PLANS = ['BB', 'HB', 'FB'] as const;
export type MealPlan = (typeof MEAL_PLANS)[number];
export const MEAL_LABEL: Record<MealPlan, string> = { BB: 'Bed & Breakfast', HB: 'Half Board', FB: 'Full Board' };
export const OCCUPANCIES = [1, 2, 3, 4] as const;
export const OCCUPANCY_LABEL: Record<number, string> = { 1: 'Single', 2: 'Double / twin', 3: 'Triple', 4: 'Quadruple' };
export const RATE_CURRENCIES = ['USD', 'TZS', 'KES', 'EUR'] as const;
export const MAX_NIGHTS = 60;

export type RoomType = { key: string; name: string };
export type Season = { key: string; name: string; valid_from: string; valid_to: string };
export type ChildRate = {
  season: string;
  room: string;
  min_age: number | string;
  max_age: number | string;
  adults_sharing: number;
  meal_plan: MealPlan;
  amount: number | string;
};

/** Prices keyed by cellKey(season, room, occupancy, meal plan); a blank or missing cell is not sold. */
export type Prices = Record<string, number | string>;

export type FeeZone = 'national_park' | 'conservation_area' | 'wma' | 'outside';

export type RateSheet = {
  currency: string;
  source_reference: string;
  notes: string;
  /** Where the lodge stands: decides the nightly park, conservation area or WMA fee the builder adds. */
  fee_zone: FeeZone | '';
  fee_destination_id: string;
  fee_service_rate_id: string;
  fees_included: boolean;
  room_types: RoomType[];
  seasons: Season[];
  prices: Prices;
  child_rates: ChildRate[];
};

export type LodgeRateSummary = {
  id: string;
  name: string;
  slug: string;
  status: string;
  destination: string | null;
  season_count: number;
  room_type_count: number;
  rates_until: string | null;
  updated_at: string | null;
};

/** What the API sends and takes. */
export type LodgeRatesDetail = {
  lodge: { id: string; name: string; slug: string; status: string };
  currency: string;
  source_reference: string | null;
  notes: string | null;
  updated_at: string | null;
  room_types: RoomType[];
  seasons: Season[];
  rates: Array<{ season: string; room: string; occupancy: number; meal_plan: MealPlan; amount: number }>;
  child_rates: Array<ChildRate & { min_age: number; max_age: number; amount: number }>;
  lodge_rooms: string[];
  fee_ready?: boolean;
  fee_zone?: FeeZone | null;
  fee_destination_id?: string | null;
  fee_service_rate_id?: string | null;
  fees_included?: boolean;
  fee_hint?: { zone: FeeZone | null; park_area: string | null; destination_id: string | null };
  fee_options?: { parks: Array<{ id: string; name: string; authority: string | null }>; area_fees: Array<{ id: string; name: string }> };
};
export type LodgeRatesBody = Omit<
  LodgeRatesDetail,
  'lodge' | 'updated_at' | 'lodge_rooms' | 'source_reference' | 'notes' | 'fee_ready' | 'fee_hint' | 'fee_options'
> & {
  source_reference: string | null;
  notes: string | null;
};

export const cellKey = (season: string, room: string, occupancy: number, meal: MealPlan) => `${season}|${room}|${occupancy}|${meal}`;

const blank = (v: unknown) => v === '' || v === null || v === undefined;
const money = (v: unknown) => !blank(v) && Number.isFinite(Number(v)) && Number(v) >= 0 && Math.abs(Math.round(Number(v) * 100) - Number(v) * 100) < 1e-6;
const whole = (v: unknown, min: number, max: number) => !blank(v) && Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max;
const cents = (v: unknown) => Math.round(Number(v) * 100);

export const formatMoney = (currency: string, valueCents: number) =>
  `${currency} ${(valueCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fromDetail = (d: LodgeRatesDetail): RateSheet => {
  const prices: Prices = {};
  for (const r of d.rates) prices[cellKey(r.season, r.room, r.occupancy, r.meal_plan)] = r.amount;
  return {
    currency: d.currency,
    source_reference: d.source_reference ?? '',
    notes: d.notes ?? '',
    fee_zone: d.fee_zone ?? '',
    fee_destination_id: d.fee_destination_id ?? '',
    fee_service_rate_id: d.fee_service_rate_id ?? '',
    fees_included: Boolean(d.fees_included),
    room_types: d.room_types.map((r) => ({ ...r })),
    seasons: d.seasons.map((s) => ({ ...s })),
    prices,
    child_rates: d.child_rates.map((c) => ({ ...c }))
  };
};

/** The body to save: only filled prices for room types and seasons that still exist. */
export const toBody = (s: RateSheet): LodgeRatesBody => {
  const rooms = new Set(s.room_types.map((r) => r.key));
  const seasons = new Set(s.seasons.map((x) => x.key));
  const rates: LodgeRatesBody['rates'] = [];
  for (const [key, value] of Object.entries(s.prices)) {
    if (blank(value)) continue;
    const [season, room, occupancy, meal] = key.split('|');
    if (!rooms.has(room) || !seasons.has(season)) continue;
    rates.push({ season, room, occupancy: Number(occupancy), meal_plan: meal as MealPlan, amount: Number(value) });
  }
  return {
    currency: s.currency,
    source_reference: s.source_reference.trim() || null,
    notes: s.notes.trim() || null,
    fee_zone: s.fee_zone || null,
    fee_destination_id: s.fee_zone === 'national_park' || s.fee_zone === 'conservation_area' ? s.fee_destination_id || null : null,
    fee_service_rate_id: s.fee_zone === 'wma' ? s.fee_service_rate_id || null : null,
    fees_included: s.fee_zone && s.fee_zone !== 'outside' ? s.fees_included : false,
    room_types: s.room_types.map((r) => ({ key: r.key, name: r.name.trim() })),
    seasons: s.seasons.map((x) => ({ ...x, name: x.name.trim() })),
    rates,
    child_rates: s.child_rates
      .filter((c) => rooms.has(c.room) && seasons.has(c.season))
      .map((c) => ({ ...c, min_age: Number(c.min_age), max_age: Number(c.max_age), adults_sharing: Number(c.adults_sharing), amount: Number(c.amount) }))
  };
};

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const nextDay = (iso: string) => addDays(iso, 1);

/** Nights between the seasons that no season covers, so staff see the gaps before a quote hits one. */
export const seasonGaps = (seasons: Season[]): Array<{ from: string; to: string }> => {
  const dated = seasons.filter((s) => s.valid_from && s.valid_to && s.valid_from <= s.valid_to).sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1));
  const gaps: Array<{ from: string; to: string }> = [];
  for (let i = 1; i < dated.length; i += 1) {
    const end = dated.slice(0, i).reduce((m, s) => (s.valid_to > m ? s.valid_to : m), dated[0].valid_to);
    if (nextDay(end) < dated[i].valid_from) gaps.push({ from: nextDay(end), to: addDays(dated[i].valid_from, -1) });
  }
  return gaps;
};

/** Why the sheet cannot be saved, in words, naming the room type and season. */
export const sheetProblems = (s: RateSheet): string[] => {
  const problems: string[] = [];
  const names = new Set<string>();
  s.room_types.forEach((r, i) => {
    const name = r.name.trim();
    if (!name) problems.push(`Room type ${i + 1}: enter a name.`);
    else if (names.has(name.toLowerCase())) problems.push(`Two room types are called ${name}.`);
    names.add(name.toLowerCase());
  });
  s.seasons.forEach((x, i) => {
    const label = x.name.trim() || `Season ${i + 1}`;
    if (!x.name.trim()) problems.push(`Season ${i + 1}: enter a name.`);
    if (!x.valid_from || !x.valid_to) problems.push(`${label}: enter the first and last night.`);
    else if (x.valid_to < x.valid_from) problems.push(`${label}: the last night is before the first night.`);
  });
  for (let i = 0; i < s.seasons.length; i += 1) {
    for (let j = i + 1; j < s.seasons.length; j += 1) {
      const a = s.seasons[i];
      const b = s.seasons[j];
      if (a.valid_from && a.valid_to && b.valid_from && b.valid_to && a.valid_from <= b.valid_to && b.valid_from <= a.valid_to) {
        problems.push(`${a.name || `Season ${i + 1}`} and ${b.name || `Season ${j + 1}`} cover the same nights.`);
      }
    }
  }
  const roomName = new Map(s.room_types.map((r) => [r.key, r.name.trim() || 'A room type']));
  const seasonName = new Map(s.seasons.map((x) => [x.key, x.name.trim() || 'a season']));
  for (const [key, value] of Object.entries(s.prices)) {
    if (blank(value) || money(value)) continue;
    const [season, room, occupancy, meal] = key.split('|');
    if (!roomName.has(room) || !seasonName.has(season)) continue;
    problems.push(`${roomName.get(room)}, ${seasonName.get(season)}: the ${OCCUPANCY_LABEL[Number(occupancy)].toLowerCase()} ${meal} price is not a valid amount.`);
  }
  const live = s.child_rates.filter((c) => roomName.has(c.room) && seasonName.has(c.season));
  live.forEach((c) => {
    const where = `${roomName.get(c.room)}, ${seasonName.get(c.season)}`;
    if (!whole(c.min_age, 0, 17) || !whole(c.max_age, 0, 17)) problems.push(`${where}: child ages run from 0 to 17.`);
    else if (Number(c.max_age) < Number(c.min_age)) problems.push(`${where}: a child rate's age through is below its age from.`);
    if (!money(c.amount)) problems.push(`${where}: enter every child amount (0 if free).`);
  });
  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const a = live[i];
      const b = live[j];
      if (
        a.season === b.season &&
        a.room === b.room &&
        Number(a.adults_sharing) === Number(b.adults_sharing) &&
        a.meal_plan === b.meal_plan &&
        whole(a.min_age, 0, 17) && whole(a.max_age, 0, 17) && whole(b.min_age, 0, 17) && whole(b.max_age, 0, 17) &&
        Number(a.min_age) <= Number(b.max_age) &&
        Number(b.min_age) <= Number(a.max_age)
      ) {
        problems.push(
          `${roomName.get(a.room)}, ${seasonName.get(a.season)}: two ${a.meal_plan} child rates with ${a.adults_sharing} ${Number(a.adults_sharing) === 1 ? 'adult' : 'adults'} cover age ${Math.max(Number(a.min_age), Number(b.min_age))}.`
        );
      }
    }
  }
  return problems;
};

export type StayRoom = { room: string; adults: number | string; children: string };
export type StayRequest = { check_in: string; check_out: string; meal_plan: MealPlan; rooms: StayRoom[] };
export type StayQuote =
  | { ok: true; cents: number; nights: number; lines: Array<{ date: string; season: string; text: string; cents: number }> }
  | { ok: false; message: string };

/** Child ages typed as "8, 12". */
export const parseAges = (text: string): number[] | null => {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.some((p) => !whole(p, 0, 17))) return null;
  return parts.map(Number);
};

/**
 * The cost of a stay: every night, every room, from the season that night
 * falls in. A room's price is the total for its adults and meal plan; each
 * child adds the child rate for its age, the adults in the room and the meal
 * plan. Anything missing or ambiguous stops the quote with "Needs review".
 */
export const stayQuote = (s: RateSheet, req: StayRequest): StayQuote => {
  if (!req.check_in || !req.check_out || req.check_out <= req.check_in) return { ok: false, message: 'Choose a check-out date after check-in.' };
  if (!req.rooms.length) return { ok: false, message: 'Add a room.' };
  const roomName = new Map(s.room_types.map((r) => [r.key, r.name.trim() || 'Unnamed room type']));
  const parsed: Array<{ room: string; adults: number; ages: number[] }> = [];
  for (const [i, r] of req.rooms.entries()) {
    if (!roomName.has(r.room)) return { ok: false, message: `Room ${i + 1}: choose a room type.` };
    if (!whole(r.adults, 1, 4)) return { ok: false, message: `Room ${i + 1}: 1 to 4 adults.` };
    const ages = parseAges(r.children);
    if (!ages) return { ok: false, message: `Room ${i + 1}: child ages are whole numbers from 0 to 17, separated by commas.` };
    parsed.push({ room: r.room, adults: Number(r.adults), ages });
  }

  const lines: Array<{ date: string; season: string; text: string; cents: number }> = [];
  let total = 0;
  for (let date = req.check_in; date < req.check_out; date = nextDay(date)) {
    if (lines.length >= MAX_NIGHTS) return { ok: false, message: `Try up to ${MAX_NIGHTS} nights at a time.` };
    const seasons = s.seasons.filter((x) => x.valid_from && x.valid_to && x.valid_from <= date && date <= x.valid_to);
    if (seasons.length !== 1) return { ok: false, message: `Needs review: ${date} ${seasons.length ? 'falls in two seasons' : 'is in no season'}.` };
    const season = seasons[0];
    let night = 0;
    const parts: string[] = [];
    for (const [i, r] of parsed.entries()) {
      const where = `${roomName.get(r.room)}, ${OCCUPANCY_LABEL[r.adults].toLowerCase()}, ${req.meal_plan}`;
      const price = s.prices[cellKey(season.key, r.room, r.adults, req.meal_plan)];
      if (!money(price)) return { ok: false, message: `Needs review: no ${where} price in ${season.name} (${date}).` };
      let room = cents(price);
      const bits = [formatMoney(s.currency, cents(price))];
      for (const age of r.ages) {
        const matches = s.child_rates.filter(
          (c) =>
            c.season === season.key &&
            c.room === r.room &&
            Number(c.adults_sharing) === r.adults &&
            c.meal_plan === req.meal_plan &&
            whole(c.min_age, 0, 17) &&
            whole(c.max_age, 0, 17) &&
            Number(c.min_age) <= age &&
            age <= Number(c.max_age)
        );
        if (matches.length !== 1 || !money(matches[0].amount)) {
          return {
            ok: false,
            message: `Needs review: ${matches.length > 1 ? 'two child rates match' : 'no child rate'} for a child of ${age} in ${where} with ${r.adults} ${r.adults === 1 ? 'adult' : 'adults'}, ${season.name}.`
          };
        }
        room += cents(matches[0].amount);
        bits.push(`child ${age} ${formatMoney(s.currency, cents(matches[0].amount))}`);
      }
      night += room;
      parts.push(`${parsed.length > 1 ? `Room ${i + 1}: ` : ''}${roomName.get(r.room)} ${bits.join(' + ')}`);
    }
    total += night;
    lines.push({ date, season: season.name, text: parts.join('; '), cents: night });
  }
  return { ok: true, cents: total, nights: lines.length, lines };
};
