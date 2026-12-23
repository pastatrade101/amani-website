/**
 * Hotel and camp rates (CMS → Hotel Rates): the rules a lodge's rate sheet
 * must meet before it is saved. The database enforces the overlap rules again
 * (lodge_rate_seasons_no_overlap, lodge_child_rates_no_overlap); this names the
 * clashing seasons and rows in words first.
 */

export const MEAL_PLANS = ['BB', 'HB', 'FB'] as const;
export type MealPlan = (typeof MEAL_PLANS)[number];

export type LodgeRateSheet = {
  currency: string;
  source_reference?: string | null;
  notes?: string | null;
  fee_zone?: FeeZone | null;
  fee_destination_id?: string | null;
  fee_service_rate_id?: string | null;
  fees_included?: boolean;
  room_types: Array<{ key: string; name: string }>;
  seasons: Array<{ key: string; name: string; valid_from: string; valid_to: string }>;
  rates: Array<{ season: string; room: string; occupancy: number; meal_plan: MealPlan; amount: number }>;
  child_rates: Array<{
    season: string;
    room: string;
    min_age: number;
    max_age: number;
    adults_sharing: number;
    meal_plan: MealPlan;
    amount: number;
  }>;
};

export const lodgeRateProblems = (sheet: LodgeRateSheet): string[] => {
  const problems: string[] = [];
  const rooms = new Map(sheet.room_types.map((r) => [r.key, r.name]));
  const seasons = new Map(sheet.seasons.map((s) => [s.key, s.name]));

  const names = new Set<string>();
  for (const r of sheet.room_types) {
    const name = r.name.trim().toLowerCase();
    if (names.has(name)) problems.push(`Two room types are called ${r.name.trim()}.`);
    names.add(name);
  }
  if (rooms.size !== sheet.room_types.length || seasons.size !== sheet.seasons.length) problems.push('A room type or season was sent twice.');

  sheet.seasons.forEach((s) => {
    if (s.valid_to < s.valid_from) problems.push(`${s.name}: the last night is before the first night.`);
  });
  for (let i = 0; i < sheet.seasons.length; i += 1) {
    for (let j = i + 1; j < sheet.seasons.length; j += 1) {
      const a = sheet.seasons[i];
      const b = sheet.seasons[j];
      if (a.valid_from <= b.valid_to && b.valid_from <= a.valid_to) problems.push(`${a.name} and ${b.name} cover the same nights.`);
    }
  }

  const cells = new Set<string>();
  for (const r of sheet.rates) {
    if (!rooms.has(r.room) || !seasons.has(r.season)) {
      problems.push('A room price refers to a room type or season that was not sent.');
      break;
    }
    const cell = `${r.season}|${r.room}|${r.occupancy}|${r.meal_plan}`;
    if (cells.has(cell)) problems.push(`${rooms.get(r.room)}, ${seasons.get(r.season)}: the same price was sent twice.`);
    cells.add(cell);
  }

  const children = sheet.child_rates;
  for (const c of children) {
    if (!rooms.has(c.room) || !seasons.has(c.season)) {
      problems.push('A child rate refers to a room type or season that was not sent.');
      return problems;
    }
    if (c.max_age < c.min_age) problems.push(`${rooms.get(c.room)}, ${seasons.get(c.season)}: a child rate's age through is below its age from.`);
  }
  for (let i = 0; i < children.length; i += 1) {
    for (let j = i + 1; j < children.length; j += 1) {
      const a = children[i];
      const b = children[j];
      if (
        a.season === b.season &&
        a.room === b.room &&
        a.adults_sharing === b.adults_sharing &&
        a.meal_plan === b.meal_plan &&
        a.min_age <= b.max_age &&
        b.min_age <= a.max_age
      ) {
        problems.push(
          `${rooms.get(a.room)}, ${seasons.get(a.season)}: two ${a.meal_plan} child rates with ${a.adults_sharing} ${a.adults_sharing === 1 ? 'adult' : 'adults'} cover age ${Math.max(a.min_age, b.min_age)}.`
        );
      }
    }
  }
  return problems;
};

/** Where a lodge stands decides the nightly fee each guest pays on top of the room. */
export const FEE_ZONES = ['national_park', 'conservation_area', 'wma', 'outside'] as const;
export type FeeZone = (typeof FEE_ZONES)[number];

/**
 * A first guess from the lodge's free-text area, offered for staff to confirm,
 * never saved on its own. Towns and "near" or "outside" come first, so
 * "Karatu, Ngorongoro Highlands" reads as outside, not as Ngorongoro.
 */
export const feeZoneHint = (parkArea: string | null | undefined, destination?: string | null): FeeZone | null => {
  const text = `${parkArea ?? ''} ${destination ?? ''}`.toLowerCase();
  if (!text.trim()) return null;
  if (/\b(outside|near|bordering|city|town|beach|nairobi|arusha|karatu|mto wa mbu|stone town|nungwi|kendwa|langata|karen)\b/.test(text)) return 'outside';
  if (/\bwma\b|wildlife management area/.test(text)) return 'wma';
  if (/conservation area|crater rim|rim of the ngorongoro/.test(text)) return 'conservation_area';
  if (/national park|national reserve/.test(text)) return 'national_park';
  return null;
};
