/**
 * CMS → Rates: the season-filtered overview of every rate that costs a safari
 * (hotel rate sheets, park fees, activity costs, transport and service rates,
 * tour selling prices, costing defaults), and the form model for service rates,
 * which are priced per site season with an all-year fallback.
 */

export type Coverage = { status: 'full' | 'partial' | 'none'; covered: number; total: number };
export type DatedRange = { valid_from: string; valid_to: string };
export type SiteSeason = { id: string; name: string; start_month: number; end_month: number; tone?: string; icon?: string };

export const SERVICE_CATEGORIES = ['vehicle', 'transfer', 'flight', 'meal', 'crater', 'guide', 'area_fee', 'other'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<ServiceCategory, string> = {
  vehicle: 'Safari vehicle',
  transfer: 'Transfer',
  flight: 'Flight',
  meal: 'Meals & lunch boxes',
  crater: 'Crater service',
  guide: 'Guide',
  area_fee: 'Area fee (WMA)',
  other: 'Other'
};
export const SERVICE_BASES = ['per_person', 'per_vehicle', 'per_room', 'per_group', 'per_day'] as const;
export type ServiceBasis = (typeof SERVICE_BASES)[number];
export const BASIS_LABEL: Record<ServiceBasis, string> = {
  per_person: 'Per person',
  per_vehicle: 'Per vehicle',
  per_room: 'Per room',
  per_group: 'Per group',
  per_day: 'Per day'
};
export const RATE_CURRENCIES = ['USD', 'TZS', 'KES', 'EUR'] as const;

export type ServicePrice = {
  season_id: string | null;
  amount: number | null;
  child: number | null;
  resident: number | null;
  resident_child: number | null;
  single_supplement: number | null;
};
export const PRICE_COLUMNS: { key: Exclude<keyof ServicePrice, 'season_id'>; label: string }[] = [
  { key: 'amount', label: 'Adult / unit' },
  { key: 'child', label: 'Child' },
  { key: 'resident', label: 'Resident' },
  { key: 'resident_child', label: 'Resident child' },
  { key: 'single_supplement', label: 'Single suppl.' }
];

export type ServiceRate = {
  id: string;
  name: string;
  category: ServiceCategory;
  basis: ServiceBasis;
  currency: string;
  supplier: string | null;
  notes: string | null;
  auto_fill: boolean;
  sort_order: number;
  prices: ServicePrice[];
  in_season: { source: 'season' | 'all_year' | 'none'; price: ServicePrice | null };
};

export type HotelRow = Coverage & {
  id: string;
  name: string;
  lodge_status: string;
  destination: string | null;
  has_sheet: boolean;
  currency: string | null;
  gap: DatedRange | null;
  seasons: Array<DatedRange & { name: string }>;
  from_pp: number | null;
  meal_plan: string | null;
};
export type ParkRow = {
  id: string;
  name: string;
  authority: string | null;
  entry: Coverage;
  entry_gap: DatedRange | null;
  rates: Array<DatedRange & { id: string; fee_kind: string; traveller_category: string; currency: string; min_age: number; max_age: number; charging_unit: string; amount: number | null }>;
};
export type ActivityRow = Coverage & {
  id: string;
  name: string;
  activity_status: string;
  destination: string | null;
  destination_id: string | null;
  costs: Array<DatedRange & { id: string; amount: number | null; child_amount: number | null; place: string | null; currency: string; basis: string }>;
};
export type RateGap = { area: 'hotels' | 'parks' | 'activities' | 'services' | 'tours' | 'settings'; level: 'missing' | 'partial' | 'info'; text: string; href?: string; count?: number };
export type RateSettings = { markup_percent: number; commission_percent: number; round_to: number; vehicle_capacity: number; updated_at?: string };

export type RatesOverview = {
  year: number;
  season: SiteSeason | null;
  window: { from: string; to: string; days: number };
  seasons: SiteSeason[];
  migrated: boolean;
  hotels: HotelRow[];
  parks: ParkRow[];
  activities: ActivityRow[];
  services: ServiceRate[];
  tours: {
    published: number;
    priced: number;
    undated: number;
    in_window: Array<{ id: string; tour: string; season_name: string; safari_style: string | null; start_date: string; end_date: string }>;
  };
  settings: RateSettings | null;
  gaps: RateGap[];
};

export type ServiceRateBody = Omit<ServiceRate, 'id' | 'in_season'>;

/** The editor's rows: one per site season plus the all-year row, as text so blanks stay blank. */
export type PriceGridRow = { season_id: string | null; label: string; values: Record<string, string> };

export const priceGrid = (seasons: SiteSeason[], prices: ServicePrice[]): PriceGridRow[] =>
  [{ id: null as string | null, name: 'All year' }, ...seasons.map((s) => ({ id: s.id as string | null, name: s.name }))].map((row) => {
    const price = prices.find((p) => p.season_id === row.id);
    return {
      season_id: row.id,
      label: row.name,
      values: Object.fromEntries(PRICE_COLUMNS.map(({ key }) => [key, price?.[key] == null ? '' : String(price[key])]))
    };
  });

const MONEY = /^\d+(\.\d{1,2})?$/;

/** Problems a person can fix, in plain words; none means the grid can be saved. */
export const gridProblems = (grid: PriceGridRow[]): string[] => {
  const problems: string[] = [];
  for (const row of grid) {
    for (const { key, label } of PRICE_COLUMNS) {
      const raw = row.values[key]?.trim() ?? '';
      if (raw && !MONEY.test(raw.replace(/,/g, ''))) problems.push(`${row.label}, ${label}: use a number with at most two decimals.`);
    }
  }
  if (!grid.some((row) => PRICE_COLUMNS.some(({ key }) => row.values[key]?.trim()))) problems.push('Add at least one price, all year or for a season.');
  return problems;
};

export const gridPrices = (grid: PriceGridRow[]): ServicePrice[] =>
  grid
    .map((row) => {
      const value = (key: string) => {
        const raw = row.values[key]?.trim().replace(/,/g, '') ?? '';
        return raw ? Number(raw) : null;
      };
      return {
        season_id: row.season_id,
        amount: value('amount'),
        child: value('child'),
        resident: value('resident'),
        resident_child: value('resident_child'),
        single_supplement: value('single_supplement')
      };
    })
    .filter((p) => [p.amount, p.child, p.resident, p.resident_child, p.single_supplement].some((v) => v !== null));

export const formatMoney = (amount: number | null | undefined, currency = 'USD') => {
  if (amount == null) return '';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
};

export const formatDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const formatSpan = (range: DatedRange) => `${formatDate(range.valid_from)} – ${formatDate(range.valid_to)}`;

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const seasonMonths = (s: Pick<SiteSeason, 'start_month' | 'end_month'>) =>
  s.start_month === s.end_month ? MONTH_NAMES[s.start_month - 1] : `${MONTH_NAMES[s.start_month - 1]} – ${MONTH_NAMES[s.end_month - 1]}`;

/**
 * The "ready to quote" checklist: what has to exist before the quotation
 * builder can price a safari, in the order to do it, each with where to do it.
 * action 'add:<category>' opens the add-rate form for that category and
 * 'defaults' scrolls to the costing defaults; otherwise href is a CMS page.
 */
export type ReadyStep = { key: string; label: string; hint: string; done: boolean; progress?: string; href?: string; action?: string; cta: string };

export const readiness = (data: RatesOverview): ReadyStep[] => {
  const has = (category: ServiceCategory) => data.services.some((s) => s.category === category && s.in_season.source !== 'none');
  const priced = data.hotels.filter((h) => h.status !== 'none').length;
  const parksFull = data.parks.filter((p) => p.entry.status !== 'none').length;
  const published = data.activities.filter((a) => a.activity_status === 'published');
  const costed = published.filter((a) => a.status !== 'none').length;
  return [
    {
      key: 'seasons',
      label: 'Seasons are set',
      hint: 'Every day of a quote takes its season from its date. The website shows the same seasons.',
      done: data.seasons.length > 0,
      progress: data.seasons.length ? `${data.seasons.length} seasons` : undefined,
      href: '/admin/seasons',
      cta: 'Open Seasons'
    },
    {
      key: 'defaults',
      label: 'Markup and commission are set',
      hint: 'New quotes start with this markup. At 0% quotes sell at cost.',
      done: Boolean(data.settings && data.settings.markup_percent > 0),
      progress: data.settings ? `${data.settings.markup_percent}% markup` : undefined,
      action: 'defaults',
      cta: 'Set defaults'
    },
    {
      key: 'vehicle',
      label: 'Safari vehicle rate',
      hint: 'The vehicle with driver guide, per day. Most safari days use it.',
      done: has('vehicle'),
      action: 'add:vehicle',
      cta: 'Add vehicle rate'
    },
    { key: 'transfer', label: 'Airport transfer rate', hint: 'Arrival and departure transfers.', done: has('transfer'), action: 'add:transfer', cta: 'Add transfer rate' },
    { key: 'meal', label: 'Lunch box or meal rate', hint: 'Picnic lunches on game drive days.', done: has('meal'), action: 'add:meal', cta: 'Add meal rate' },
    {
      key: 'parks',
      label: 'Park fees',
      hint: 'Entry fees for each park you visit, from the official tariff, by residency and age.',
      done: parksFull > 0,
      progress: `${parksFull} ${parksFull === 1 ? 'park' : 'parks'} with fees`,
      href: '/admin/park-fees',
      cta: 'Open Park Fees'
    },
    {
      key: 'hotels',
      label: 'Hotel rates for the lodges you use',
      hint: "Each lodge's contract seasons and room prices. Start with the lodges in your best-selling tours.",
      done: priced > 0,
      progress: `${priced} of ${data.hotels.length} lodges`,
      href: '/admin/lodge-rates',
      cta: 'Open Hotel Rates'
    },
    {
      key: 'activities',
      label: 'Activity costs',
      hint: 'What balloon flights, walks and village visits cost us. Quotes price their activities from these.',
      done: published.length === 0 || costed > 0,
      progress: `${costed} of ${published.length} activities`,
      href: '/admin/activity-costs',
      cta: 'Open Activity Costs'
    }
  ];
};
