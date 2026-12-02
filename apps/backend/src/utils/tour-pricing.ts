import { SAFARI_STYLES, type SafariStyle } from './tour-content';

/**
 * The "from" price and safari styles a tour card shows, computed from the same
 * per-person seasons the tour page's price table reads.
 *
 * The season picked for each style mirrors seasonForStyle in the frontend's
 * safari-pricing.ts (active, per person; the one whose dates hold today, else
 * the Standard Season, else the first by sort order), so a card never quotes a
 * price the tour page does not show.
 */

type GroupPrice = { price?: number | string | null; price_status?: string | null };

export type SeasonForSummary = {
  safari_style?: string | null;
  season_type?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  currency?: string | null;
  pricing_basis?: string | null;
  status?: string | null;
  sort_order?: number | null;
  group_prices?: GroupPrice[] | null;
};

export type PricingSummary = { styles: SafariStyle[]; from: number | null; currency: string | null };

/** The business's own calendar day (Arusha, UTC+3), YYYY-MM-DD: a season starts and ends on Tanzanian dates, not UTC ones. */
export const businessToday = (now = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dar_es_Salaam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

// Seasons saved before styles existed read as midrange, like the frontend.
const styleOf = (season: SeasonForSummary): SafariStyle =>
  season.safari_style === 'budget' || season.safari_style === 'luxury' ? season.safari_style : 'midrange';

const inRange = (season: SeasonForSummary, today: string) =>
  Boolean(season.start_date && season.end_date && season.start_date <= today && today <= season.end_date);

export const seasonForStyle = (seasons: readonly SeasonForSummary[], style: SafariStyle, today: string): SeasonForSummary | null => {
  const candidates = seasons
    .filter((season) => styleOf(season) === style && season.status === 'ACTIVE' && season.pricing_basis === 'PER_PERSON')
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  return (
    candidates.find((season) => inRange(season, today)) ??
    candidates.find((season) => season.season_type === 'STANDARD_SEASON') ??
    candidates[0] ??
    null
  );
};

const fixedPrice = (row: GroupPrice): number | null => {
  if (row.price_status !== 'FIXED_PRICE' || row.price == null) return null;
  const price = Number(row.price);
  return Number.isFinite(price) && price > 0 ? price : null;
};

export const pricingSummary = (
  seasons: readonly SeasonForSummary[] | null | undefined,
  today = businessToday()
): PricingSummary => {
  const styles: SafariStyle[] = [];
  let from: number | null = null;
  let currency: string | null = null;

  for (const style of SAFARI_STYLES) {
    const season = seasonForStyle(seasons ?? [], style, today);
    // A style shows when its season has a row that is bookable or on request.
    const rows = (season?.group_prices ?? []).filter((row) => row.price_status !== 'NOT_AVAILABLE');
    if (!season || !rows.length) continue;
    styles.push(style);
    currency ??= season.currency ?? null;
    for (const row of rows) {
      const price = fixedPrice(row);
      if (price !== null && (from === null || price < from)) {
        from = price;
        currency = season.currency ?? currency;
      }
    }
  }

  return { styles, from, currency };
};

/**
 * What makes a season table ambiguous, in words the CMS can show. The price
 * pickers above take the first row or season that matches, so two that cover
 * the same travellers or the same days would quote one and hide the other.
 * - a fixed price must be above 0 (a $0 row would show as "$0");
 * - within one season, no two rows may cover the same number of travellers
 *   (a row without a maximum covers everyone from its minimum up);
 * - within one comfort level and basis, no two active seasons may share a day.
 */
type RowForCheck = { minimum_travelers: number; maximum_travelers?: number | null; price?: number | null; price_status?: string | null };
type SeasonForCheck = {
  season_name: string;
  safari_style?: string | null;
  pricing_basis?: string | null;
  status?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  group_prices: RowForCheck[];
};

const travellers = (row: RowForCheck) => (row.maximum_travelers == null ? `${row.minimum_travelers}+` : row.minimum_travelers === row.maximum_travelers ? `${row.minimum_travelers}` : `${row.minimum_travelers}-${row.maximum_travelers}`);

export const seasonProblems = (seasons: readonly SeasonForCheck[]): string[] => {
  const problems: string[] = [];
  for (const season of seasons) {
    if (season.start_date && season.end_date && season.start_date > season.end_date) problems.push(`${season.season_name}: the end date is before the start date.`);
    const rows = [...season.group_prices].sort((a, b) => a.minimum_travelers - b.minimum_travelers);
    for (const row of rows) {
      if (row.price_status === 'FIXED_PRICE' && !(Number(row.price) > 0)) problems.push(`${season.season_name}: the price for ${travellers(row)} travellers must be above 0.`);
    }
    for (let i = 1; i < rows.length; i += 1) {
      const before = rows[i - 1];
      const top = before.maximum_travelers ?? Number.POSITIVE_INFINITY;
      if (rows[i].minimum_travelers <= top) problems.push(`${season.season_name}: the rows for ${travellers(before)} and ${travellers(rows[i])} travellers overlap.`);
    }
  }
  const dated = seasons.filter((season) => season.status !== 'INACTIVE' && season.start_date && season.end_date);
  for (let i = 0; i < dated.length; i += 1) {
    for (let j = i + 1; j < dated.length; j += 1) {
      const a = dated[i];
      const b = dated[j];
      const sameTable = styleOf(a) === styleOf(b) && (a.pricing_basis ?? 'PER_PERSON') === (b.pricing_basis ?? 'PER_PERSON');
      if (sameTable && a.start_date! <= b.end_date! && b.start_date! <= a.end_date!) {
        problems.push(`${a.season_name} and ${b.season_name} (${styleOf(a)}) share travel dates; give each day one season.`);
      }
    }
  }
  return problems;
};
