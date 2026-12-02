import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { businessToday, pricingSummary, seasonProblems, type SeasonForSummary } from './tour-pricing';

/**
 * A tour card's "from" price must be one the tour page's price table actually
 * shows, so the season picked per style follows the frontend's seasonForStyle.
 */

const TODAY = '2026-10-15';

const season = (overrides: Partial<SeasonForSummary>): SeasonForSummary => ({
  safari_style: 'midrange',
  season_type: 'STANDARD_SEASON',
  currency: 'USD',
  pricing_basis: 'PER_PERSON',
  status: 'ACTIVE',
  sort_order: 0,
  group_prices: [],
  ...overrides
});

const fixed = (price: number) => ({ price, price_status: 'FIXED_PRICE' });

describe('tour pricing summary', () => {
  it('lists the styles with prices in Budget → Luxury order and the lowest fixed price', () => {
    const summary = pricingSummary(
      [
        season({ safari_style: 'luxury', group_prices: [fixed(5200), fixed(4100)] }),
        season({ safari_style: 'budget', group_prices: [fixed(1450)] }),
        season({ safari_style: 'midrange', group_prices: [fixed(2600)] })
      ],
      TODAY
    );
    assert.deepEqual(summary, { styles: ['budget', 'midrange', 'luxury'], from: 1450, currency: 'USD' });
  });

  it('prices from the season the page shows today, not a cheaper one out of dates', () => {
    const summary = pricingSummary(
      [
        season({ season_type: 'STANDARD_SEASON', group_prices: [fixed(1800)] }),
        season({ season_type: 'PEAK_SEASON', start_date: '2026-10-01', end_date: '2026-10-31', sort_order: 1, group_prices: [fixed(2400)] })
      ],
      TODAY
    );
    assert.equal(summary.from, 2400);
  });

  it('shows an on-request style without inventing a price', () => {
    const summary = pricingSummary([season({ safari_style: 'luxury', group_prices: [{ price: null, price_status: 'ON_REQUEST' }] })], TODAY);
    assert.deepEqual(summary, { styles: ['luxury'], from: null, currency: 'USD' });
  });

  it('leaves out styles that are unavailable, inactive or priced per group', () => {
    const summary = pricingSummary(
      [
        season({ safari_style: 'budget', group_prices: [{ price: 900, price_status: 'NOT_AVAILABLE' }] }),
        season({ safari_style: 'midrange', status: 'INACTIVE', group_prices: [fixed(1000)] }),
        season({ safari_style: 'luxury', pricing_basis: 'PER_GROUP', group_prices: [fixed(8000)] })
      ],
      TODAY
    );
    assert.deepEqual(summary, { styles: [], from: null, currency: null });
  });

  it('reads a season saved before styles existed as midrange', () => {
    const summary = pricingSummary([season({ safari_style: null, group_prices: [fixed(2100)] })], TODAY);
    assert.deepEqual(summary.styles, ['midrange']);
  });

  it('copes with no seasons at all', () => {
    assert.deepEqual(pricingSummary(null, TODAY), { styles: [], from: null, currency: null });
  });
});

describe('business day', () => {
  it('turns over at midnight in Tanzania, not UTC', () => {
    assert.equal(businessToday(new Date('2026-12-31T21:30:00Z')), '2027-01-01');
    assert.equal(businessToday(new Date('2026-12-31T20:59:00Z')), '2026-12-31');
  });
});

describe('season table checks', () => {
  const table = (name: string, rows: Array<{ minimum_travelers: number; maximum_travelers?: number | null; price?: number | null; price_status?: string }>, extra: Record<string, string | null> = {}) => ({
    season_name: name, safari_style: 'midrange', pricing_basis: 'PER_PERSON', status: 'ACTIVE', group_prices: rows.map((row) => ({ price_status: 'FIXED_PRICE', ...row })), ...extra
  });

  it('accepts a clean table, and seasons without dates', () => {
    assert.deepEqual(seasonProblems([
      table('Standard', [{ minimum_travelers: 1, maximum_travelers: 1, price: 3000 }, { minimum_travelers: 2, maximum_travelers: 3, price: 2500 }, { minimum_travelers: 4, maximum_travelers: null, price: 2100 }]),
      table('Peak', [{ minimum_travelers: 1, maximum_travelers: null, price: 3400 }])
    ]), []);
  });

  it('rejects a fixed price of 0', () => {
    assert.equal(seasonProblems([table('Standard', [{ minimum_travelers: 1, maximum_travelers: 2, price: 0 }])]).length, 1);
  });

  it('rejects overlapping traveller rows, an open-ended row included', () => {
    assert.equal(seasonProblems([table('Standard', [{ minimum_travelers: 1, maximum_travelers: 3, price: 2000 }, { minimum_travelers: 3, maximum_travelers: 4, price: 1800 }])]).length, 1);
    assert.equal(seasonProblems([table('Standard', [{ minimum_travelers: 2, maximum_travelers: null, price: 2000 }, { minimum_travelers: 5, maximum_travelers: 6, price: 1800 }])]).length, 1);
  });

  it('rejects two active seasons of one style sharing a day, but not across styles or when inactive', () => {
    const peak = (extra: Record<string, string | null>) => table('Peak', [{ minimum_travelers: 1, price: 3000 }], { start_date: '2026-07-01', end_date: '2026-09-30', ...extra });
    const high = table('High', [{ minimum_travelers: 1, price: 2800 }], { start_date: '2026-09-30', end_date: '2026-10-31' });
    assert.equal(seasonProblems([peak({}), high]).length, 1);
    assert.equal(seasonProblems([peak({ safari_style: 'luxury' }), high]).length, 0);
    assert.equal(seasonProblems([peak({ status: 'INACTIVE' }), high]).length, 0);
  });

  it('rejects an end date before the start date', () => {
    assert.equal(seasonProblems([table('Green', [{ minimum_travelers: 1, price: 900 }], { start_date: '2026-05-01', end_date: '2026-04-01' })]).length, 1);
  });
});
