/**
 * Park fees and experience rates (CMS → Park Fees). The rules a set of rates
 * must meet before it is saved; the database enforces the overlap rule again
 * (park_fee_rates_no_overlap), so this is about telling the editor which rows
 * clash, in words, before the save.
 */

export const FEE_KINDS = ['entry', 'camping', 'concession'] as const;
export const TRAVELLER_CATEGORIES = ['non_resident', 'resident', 'citizen'] as const;
export const EXPERIENCE_BASES = ['per_participant', 'per_group', 'per_vehicle', 'per_boat'] as const;
/** Entry follows the permit; camping and concession are charged per night inside the park. */
export const CHARGING_UNITS = ['per_permit', 'per_night'] as const;

export type FeeKind = (typeof FEE_KINDS)[number];
export type TravellerCategory = (typeof TRAVELLER_CATEGORIES)[number];

export type ParkFeeRate = {
  fee_kind: FeeKind;
  traveller_category: TravellerCategory;
  currency: string;
  valid_from: string;
  valid_to: string;
  min_age: number;
  max_age: number;
  charging_unit: (typeof CHARGING_UNITS)[number];
  amount: number;
};

export type ExperienceRate = {
  activity_id: string;
  /** The park this price is for; empty for every place without its own price. */
  destination_id?: string | null;
  amount: number;
  /** Per child, when charged per participant; empty for the adult price. */
  child_amount?: number | null;
  currency: string;
  basis: (typeof EXPERIENCE_BASES)[number];
  valid_from: string;
  valid_to: string;
};

export const FEE_KIND_LABEL: Record<FeeKind, string> = { entry: 'Entry', camping: 'Camping', concession: 'Concession' };
export const CATEGORY_LABEL: Record<TravellerCategory, string> = {
  non_resident: 'Non-resident',
  resident: 'Resident',
  citizen: 'Citizen'
};

/**
 * Each problem as "<Kind> rate <n>: …", numbered the way the editor numbers the
 * rows of that fee kind. Empty when the set can be saved.
 */
export const parkFeeRateProblems = (rates: ParkFeeRate[]): string[] => {
  const problems: string[] = [];
  const position = new Map<number, number>();
  const seen: Record<string, number> = {};
  rates.forEach((rate, index) => {
    seen[rate.fee_kind] = (seen[rate.fee_kind] ?? 0) + 1;
    position.set(index, seen[rate.fee_kind]);
  });
  const label = (index: number) => `${FEE_KIND_LABEL[rates[index].fee_kind]} rate ${position.get(index)}`;

  rates.forEach((rate, i) => {
    if (rate.valid_to < rate.valid_from) problems.push(`${label(i)}: the end date is before the start date.`);
    if (rate.max_age < rate.min_age) problems.push(`${label(i)}: the maximum age is below the minimum age.`);
  });
  for (let i = 0; i < rates.length; i += 1) {
    for (let j = i + 1; j < rates.length; j += 1) {
      const a = rates[i];
      const b = rates[j];
      if (a.fee_kind !== b.fee_kind || a.traveller_category !== b.traveller_category) continue;
      const datesMeet = a.valid_from <= b.valid_to && b.valid_from <= a.valid_to;
      const agesMeet = a.min_age <= b.max_age && b.min_age <= a.max_age;
      if (datesMeet && agesMeet) {
        problems.push(
          `${label(i)} and ${label(j).replace(/^\w+ /, '')} both cover ${CATEGORY_LABEL[a.traveller_category]} travellers aged ${Math.max(a.min_age, b.min_age)}–${Math.min(a.max_age, b.max_age)} on the same dates.`
        );
      }
    }
  }
  return problems;
};

/**
 * Dated rate versions of experiences: each version's dates in order, and no two
 * versions of one experience on the same day, so a quote finds one rate.
 * `names` turns activity ids into the names the editor shows.
 */
export const experienceRateProblems = (rates: ExperienceRate[], names: Map<string, string> = new Map()): string[] => {
  const problems: string[] = [];
  const name = (id: string) => names.get(id) ?? 'An experience';
  for (const r of rates) if (r.valid_to < r.valid_from) problems.push(`${name(r.activity_id)}: a rate ends before it starts.`);
  for (let i = 0; i < rates.length; i += 1) {
    for (let j = i + 1; j < rates.length; j += 1) {
      const a = rates[i];
      const b = rates[j];
      if (a.activity_id === b.activity_id && (a.destination_id ?? '') === (b.destination_id ?? '') && a.valid_from <= b.valid_to && b.valid_from <= a.valid_to) {
        problems.push(`${name(a.activity_id)}: two rates cover the same dates (${a.valid_from > b.valid_from ? a.valid_from : b.valid_from} onward).`);
      }
    }
  }
  return problems;
};
