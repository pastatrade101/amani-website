/**
 * Park fees and experience rates (CMS → Park Fees): the shapes the API sends,
 * and the two calculations the editor's test panel runs. Money is added in
 * cents so a fee of 0.10 times three is 0.30, not 0.30000000000000004.
 */

export const FEE_KINDS = ['entry', 'camping', 'concession'] as const;
export const TRAVELLER_CATEGORIES = ['non_resident', 'resident', 'citizen'] as const;
export const EXPERIENCE_BASES = ['per_participant', 'per_group', 'per_vehicle', 'per_boat'] as const;
export const CURRENCIES = ['USD', 'TZS', 'KES'] as const;
/** Entry follows the permit; camping and concession are charged per night inside the park. */
export const CHARGING_UNITS = ['per_permit', 'per_night'] as const;
export type ChargingUnit = (typeof CHARGING_UNITS)[number];
export const UNIT_LABEL: Record<ChargingUnit, string> = { per_permit: 'Per traveller per permit', per_night: 'Per traveller per night' };
export const DEFAULT_UNIT: Record<'entry' | 'camping' | 'concession', ChargingUnit> = { entry: 'per_permit', camping: 'per_night', concession: 'per_night' };

export type FeeKind = (typeof FEE_KINDS)[number];
export type TravellerCategory = (typeof TRAVELLER_CATEGORIES)[number];
export type ExperienceBasis = (typeof EXPERIENCE_BASES)[number];

export const FEE_KIND_LABEL: Record<FeeKind, string> = { entry: 'Entry', camping: 'Camping', concession: 'Concession' };
export const CATEGORY_LABEL: Record<TravellerCategory, string> = { non_resident: 'Non-resident', resident: 'Resident', citizen: 'Citizen' };
export const BASIS_LABEL: Record<ExperienceBasis, string> = {
  per_participant: 'Per participant',
  per_group: 'Per group',
  per_vehicle: 'Per vehicle',
  per_boat: 'Per boat'
};

export type ParkFeeRate = {
  id?: string;
  fee_kind: FeeKind;
  traveller_category: TravellerCategory;
  currency: string;
  valid_from: string;
  valid_to: string;
  min_age: number | string;
  max_age: number | string;
  charging_unit: ChargingUnit;
  amount: number | string;
};

/** One dated version of what an experience costs. */
export type ExperienceRate = {
  id?: string;
  /** The park this price is for; empty for every place without its own price. */
  destination_id?: string | null;
  amount: number | string;
  /** Per child, when charged per participant; empty for the adult price. */
  child_amount?: number | string | null;
  currency: string;
  basis: ExperienceBasis;
  valid_from: string;
  valid_to: string;
};

export type Experience = {
  id: string;
  name: string;
  slug: string;
  status: string;
  rates: ExperienceRate[];
};

/** One activity with where it is done and what it costs us (CMS → Activity Costs). */
export type ActivityCosts = Experience & { places: Array<{ id: string; name: string }> };

export type ParkFeesDetail = {
  destination: { id: string; name: string; slug: string; region: string | null; status: string };
  authority: string | null;
  source_reference: string | null;
  updated_at: string | null;
  rates: ParkFeeRate[];
  experiences: Experience[];
};

export type ParkSummary = {
  id: string;
  name: string;
  slug: string;
  region: string | null;
  status: string;
  authority: string | null;
  updated_at: string | null;
  rate_count: number;
};

export type Travellers = { category: TravellerCategory; age: number | string; count: number | string };

const whole = (value: unknown, min: number, max: number) =>
  value !== '' && value !== null && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;
const money = (value: unknown) => value !== '' && value !== null && Number.isFinite(Number(value)) && Number(value) >= 0;
const cents = (value: unknown) => Math.round(Number(value) * 100);
export const formatMoney = (currency: string, amountCents: number) =>
  `${currency} ${(amountCents / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type FeeQuote =
  | { ok: true; totals: Array<{ currency: string; cents: number }>; lines: string[] }
  | { ok: false; message: string };

/**
 * What a group pays for one fee kind on one date: one permit or one night per
 * traveller, as the matching rate's charging unit says. Every traveller must
 * match exactly one rate, or the quote needs review; totals stay per
 * currency, never converted.
 */
export const feeQuote = (rates: ParkFeeRate[], kind: FeeKind, date: string, travellers: Travellers[]): FeeQuote => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !travellers.length) return { ok: false, message: 'Enter a date and at least one traveller.' };
  const totals = new Map<string, number>();
  const lines: string[] = [];
  for (const group of travellers) {
    if (!whole(group.age, 0, 120) || !whole(group.count, 1, 1000)) return { ok: false, message: 'Check traveller ages and quantities.' };
    const age = Number(group.age);
    const detail = `${CATEGORY_LABEL[group.category]}, age ${age}`;
    const matches = rates.filter(
      (r) =>
        r.fee_kind === kind &&
        r.traveller_category === group.category &&
        r.valid_from &&
        r.valid_to &&
        r.valid_from <= date &&
        date <= r.valid_to &&
        whole(r.min_age, 0, 120) &&
        whole(r.max_age, 0, 120) &&
        Number(r.min_age) <= age &&
        age <= Number(r.max_age)
    );
    if (matches.length !== 1) return { ok: false, message: `Needs review: ${matches.length ? 'overlapping rates' : 'no rate on this date'} for ${detail}.` };
    const rate = matches[0];
    if (!money(rate.amount)) return { ok: false, message: `Needs review: the fee for ${detail} is not a valid amount.` };
    const line = cents(rate.amount) * Number(group.count);
    totals.set(rate.currency, (totals.get(rate.currency) ?? 0) + line);
    lines.push(`${group.count} × ${detail} · ${rate.charging_unit === 'per_night' ? '1 night' : '1 permit'} · ${formatMoney(rate.currency, line)}`);
  }
  return { ok: true, totals: [...totals].map(([currency, value]) => ({ currency, cents: value })), lines };
};

export type ExperienceChoice = { mode: 'included' | 'optional' | 'not_offered'; selected: boolean; units: number | string };

export type ExperienceQuote = {
  lines: Array<{ name: string; text: string }>;
  included: Array<{ currency: string; cents: number }>;
  extras: Array<{ currency: string; cents: number }>;
  missing: string[];
};

/** The version of an experience's rate in force on a date, or why there is none. A park's own price beats the one for every place. */
export const rateOn = (rates: ExperienceRate[], date: string): { rate: ExperienceRate } | { problem: string } => {
  const inForce = rates.filter((r) => r.valid_from && r.valid_to && r.valid_from <= date && date <= r.valid_to);
  const own = inForce.filter((r) => r.destination_id);
  const matches = own.length ? own : inForce;
  if (matches.length > 1) return { problem: 'overlapping rates' };
  if (!matches.length) return { problem: rates.length ? 'no rate on this date' : 'no rate yet' };
  if (!money(matches[0].amount)) return { problem: 'not a valid amount' };
  return { rate: matches[0] };
};

/**
 * What the experiences of one day cost a group, at the rates in force on that
 * date: included ones always, optional ones only when selected. Per
 * participant counts the participants, per vehicle or boat the units entered,
 * per group once. An experience without one clear rate needs review.
 */
export const experienceQuote = (
  experiences: Experience[],
  choices: Record<string, ExperienceChoice>,
  participants: number | string,
  date: string
): ExperienceQuote => {
  const included = new Map<string, number>();
  const extras = new Map<string, number>();
  const lines: ExperienceQuote['lines'] = [];
  const missing: string[] = [];
  for (const e of experiences) {
    const choice = choices[e.id] ?? { mode: 'optional', selected: false, units: 1 };
    if (choice.mode === 'not_offered') continue;
    const found = rateOn(e.rates, date);
    if ('problem' in found) {
      missing.push(`${e.name} (${found.problem})`);
      continue;
    }
    const r = found.rate;
    const quantity = r.basis === 'per_participant' ? participants : r.basis === 'per_group' ? 1 : choice.units;
    if (!whole(quantity, 1, 1000)) {
      missing.push(`${e.name} (check the quantity)`);
      continue;
    }
    const cost = cents(r.amount) * Number(quantity);
    const bucket = choice.mode === 'included' ? included : choice.selected ? extras : null;
    if (bucket) bucket.set(r.currency, (bucket.get(r.currency) ?? 0) + cost);
    lines.push({
      name: e.name,
      text: `${choice.mode === 'included' ? 'Included' : choice.selected ? 'Optional, selected' : 'Optional'} · ${quantity} × ${formatMoney(r.currency, cents(r.amount))} = ${formatMoney(r.currency, cost)}`
    });
  }
  const list = (m: Map<string, number>) => [...m].map(([currency, value]) => ({ currency, cents: value }));
  return { lines, included: list(included), extras: list(extras), missing };
};

/** Why experience rate versions cannot be saved: reversed dates, empty fields, two versions on one day. */
export const experienceRateProblems = (experiences: Experience[]): string[] => {
  const problems: string[] = [];
  for (const e of experiences) {
    e.rates.forEach((r, i) => {
      if (!r.valid_from || !r.valid_to) problems.push(`${e.name}, rate ${i + 1}: enter both dates.`);
      else if (r.valid_to < r.valid_from) problems.push(`${e.name}, rate ${i + 1}: the end date is before the start date.`);
      if (!money(r.amount)) problems.push(`${e.name}, rate ${i + 1}: enter the amount (0 if free).`);
      if (String(r.child_amount ?? '') !== '' && !money(r.child_amount)) problems.push(`${e.name}, rate ${i + 1}: check the child price.`);
    });
    for (let i = 0; i < e.rates.length; i += 1) {
      for (let j = i + 1; j < e.rates.length; j += 1) {
        const a = e.rates[i];
        const b = e.rates[j];
        if ((a.destination_id || '') !== (b.destination_id || '')) continue;
        if (a.valid_from && a.valid_to && b.valid_from && b.valid_to && a.valid_from <= b.valid_to && b.valid_from <= a.valid_to) {
          problems.push(`${e.name}: rates ${i + 1} and ${j + 1} cover the same dates${a.destination_id ? ' at the same park' : ''}.`);
        }
      }
    }
  }
  return problems;
};

/**
 * Why a set of rates cannot be saved, numbered per fee kind the way the editor
 * shows them. The API checks the same rules (services/park-fees.service.ts)
 * and the database refuses overlaps; this tells the editor before the save.
 */
export const rateProblems = (rates: ParkFeeRate[]): string[] => {
  const problems: string[] = [];
  const position: number[] = [];
  const seen: Record<string, number> = {};
  rates.forEach((r, i) => (position[i] = seen[r.fee_kind] = (seen[r.fee_kind] ?? 0) + 1));
  const label = (i: number) => `${FEE_KIND_LABEL[rates[i].fee_kind]} rate ${position[i]}`;
  rates.forEach((r, i) => {
    if (!r.valid_from || !r.valid_to) problems.push(`${label(i)}: enter both dates.`);
    else if (r.valid_to < r.valid_from) problems.push(`${label(i)}: the end date is before the start date.`);
    if (!whole(r.min_age, 0, 120) || !whole(r.max_age, 0, 120)) problems.push(`${label(i)}: ages are whole numbers from 0 to 120.`);
    else if (Number(r.max_age) < Number(r.min_age)) problems.push(`${label(i)}: the maximum age is below the minimum age.`);
    if (!money(r.amount)) problems.push(`${label(i)}: enter the fee (0 for free entry).`);
    else if (Math.abs(cents(r.amount) - Number(r.amount) * 100) > 1e-6) problems.push(`${label(i)}: use at most two decimals.`);
  });
  for (let i = 0; i < rates.length; i += 1) {
    for (let j = i + 1; j < rates.length; j += 1) {
      const a = rates[i];
      const b = rates[j];
      if (a.fee_kind !== b.fee_kind || a.traveller_category !== b.traveller_category) continue;
      if (!a.valid_from || !a.valid_to || !b.valid_from || !b.valid_to) continue;
      if (![a.min_age, a.max_age, b.min_age, b.max_age].every((v) => whole(v, 0, 120))) continue;
      const datesMeet = a.valid_from <= b.valid_to && b.valid_from <= a.valid_to;
      const agesMeet = Number(a.min_age) <= Number(b.max_age) && Number(b.min_age) <= Number(a.max_age);
      if (datesMeet && agesMeet) {
        problems.push(
          `${label(i)} and rate ${position[j]} both cover ${CATEGORY_LABEL[a.traveller_category]} travellers aged ${Math.max(Number(a.min_age), Number(b.min_age))}–${Math.min(Number(a.max_age), Number(b.max_age))} on the same dates.`
        );
      }
    }
  }
  return problems;
};
