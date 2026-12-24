/**
 * CMS → Rates: the season filter behind the rates hub. A site season (the
 * public.seasons rows the website shows, by month) becomes a date window for a
 * year; every dated rate (hotel seasons, park fees, activity costs) is then
 * checked against that window: does it cover every day, some days, or none.
 * Service rates are priced per site season directly, with an all-year price
 * as the fallback. Dates are ISO yyyy-mm-dd and compared as UTC days.
 */

export type MonthSpan = { start_month: number; end_month: number };
export type DateWindow = { from: string; to: string; days: number };
export type DatedRange = { valid_from: string; valid_to: string };
export type Coverage = { status: 'full' | 'partial' | 'none'; covered: number; total: number };

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const toDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const daysBetween = (from: string, to: string) => Math.round((toDay(to) - toDay(from)) / DAY) + 1;

/** The window a season covers in a year. A season that wraps the year end (November to February) runs into the next year. No season: the whole year. */
export const seasonWindow = (season: MonthSpan | null, year: number): DateWindow => {
  if (!season) return { from: `${year}-01-01`, to: `${year}-12-31`, days: daysBetween(`${year}-01-01`, `${year}-12-31`) };
  const endYear = season.start_month <= season.end_month ? year : year + 1;
  const from = `${year}-${pad(season.start_month)}-01`;
  const to = `${endYear}-${pad(season.end_month)}-${pad(lastDayOf(endYear, season.end_month))}`;
  return { from, to, days: daysBetween(from, to) };
};

export const overlaps = (window: DateWindow, range: DatedRange) => range.valid_from <= window.to && range.valid_to >= window.from;

/**
 * The year to open the rates on: this one while it still has rates ahead, else
 * the next year that has some. From November the coming year wins as soon as
 * it has rates, since that is the year being sold.
 */
export const yearWithRates = (today: string, ranges: DatedRange[]): number => {
  const year = Number(today.slice(0, 4));
  const has = (y: number) => ranges.some((r) => r.valid_from <= `${y}-12-31` && r.valid_to >= (y === year ? today : `${y}-01-01`));
  if (has(year) && !(Number(today.slice(5, 7)) >= 11 && has(year + 1))) return year;
  return [year + 1, year + 2, year + 3].find(has) ?? year;
};

/** How many days of the window the ranges cover together; overlapping ranges count once. */
export const coverage = (window: DateWindow, ranges: DatedRange[]): Coverage => {
  const start = toDay(window.from);
  const end = toDay(window.to);
  const clipped = ranges
    .filter((range) => overlaps(window, range))
    .map((range) => [Math.max(start, toDay(range.valid_from)), Math.min(end, toDay(range.valid_to))] as const)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let reach = start - DAY;
  for (const [from, to] of clipped) {
    const s = Math.max(from, reach + DAY);
    if (to >= s) {
      covered += Math.round((to - s) / DAY) + 1;
      reach = to;
    }
  }
  const status = covered === 0 ? 'none' : covered >= window.days ? 'full' : 'partial';
  return { status, covered, total: window.days };
};

/** The first days of the window no range covers, for "missing from … to …" notes. */
export const firstGap = (window: DateWindow, ranges: DatedRange[]): DatedRange | null => {
  const clipped = ranges.filter((range) => overlaps(window, range)).sort((a, b) => a.valid_from.localeCompare(b.valid_from));
  let cursor = toDay(window.from);
  const end = toDay(window.to);
  for (const range of clipped) {
    const from = toDay(range.valid_from);
    if (from > cursor) return { valid_from: toIso(cursor), valid_to: toIso(Math.min(end, from - DAY)) };
    cursor = Math.max(cursor, toDay(range.valid_to) + DAY);
    if (cursor > end) return null;
  }
  return cursor <= end ? { valid_from: toIso(cursor), valid_to: toIso(end) } : null;
};

/** The site season a date falls in: the first, by sort order, whose months cover it. */
export const seasonOn = <T extends MonthSpan>(seasons: T[], date: string): T | null => {
  const month = Number(date.slice(5, 7));
  return (
    seasons.find((season) =>
      season.start_month <= season.end_month
        ? month >= season.start_month && month <= season.end_month
        : month >= season.start_month || month <= season.end_month
    ) ?? null
  );
};

export type LodgeSeason = DatedRange & { id: string; name: string };
export type LodgeRoomRate = { season_id: string; occupancy: number; meal_plan: string; amount: number };

/** A lodge in a window: how much of it its rate seasons cover, which seasons, and the lowest price per person sharing. */
export const lodgeInWindow = (window: DateWindow, seasons: LodgeSeason[], rates: LodgeRoomRate[]) => {
  const inWindow = seasons.filter((season) => overlaps(window, season)).sort((a, b) => a.valid_from.localeCompare(b.valid_from));
  const ids = new Set(inWindow.map((season) => season.id));
  let fromPp: number | null = null;
  let mealPlan: string | null = null;
  for (const rate of rates) {
    if (!ids.has(rate.season_id) || !(Number(rate.amount) > 0)) continue;
    const occupancy = Number(rate.occupancy);
    if (occupancy !== 1 && occupancy !== 2) continue;
    const pp = occupancy === 2 ? Number(rate.amount) / 2 : Number(rate.amount);
    if (fromPp === null || pp < fromPp) {
      fromPp = Math.round(pp * 100) / 100;
      mealPlan = rate.meal_plan;
    }
  }
  return {
    ...coverage(window, inWindow),
    gap: firstGap(window, inWindow),
    seasons: inWindow.map(({ name, valid_from, valid_to }) => ({ name, valid_from, valid_to })),
    from_pp: fromPp,
    meal_plan: mealPlan
  };
};

export type ServicePrice = {
  season_id: string | null;
  amount: number | null;
  child: number | null;
  resident: number | null;
  resident_child: number | null;
  single_supplement: number | null;
};

/** The price a service rate charges in a season: its own season price, else the all-year one. */
export const servicePriceFor = (prices: ServicePrice[], seasonId: string | null) => {
  const own = seasonId ? prices.find((price) => price.season_id === seasonId) : undefined;
  if (own) return { source: 'season' as const, price: own };
  const allYear = prices.find((price) => price.season_id === null);
  if (allYear) return { source: 'all_year' as const, price: allYear };
  return { source: 'none' as const, price: null };
};

export const SERVICE_CATEGORIES = ['vehicle', 'transfer', 'flight', 'meal', 'crater', 'guide', 'area_fee', 'other'] as const;
export const SERVICE_BASES = ['per_person', 'per_vehicle', 'per_room', 'per_group', 'per_day'] as const;
