import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { experienceQuote, feeQuote, type Experience, type ParkFeeRate } from './park-fees';

const rate = (over: Partial<ParkFeeRate> = {}): ParkFeeRate => ({
  fee_kind: 'entry',
  traveller_category: 'non_resident',
  currency: 'USD',
  valid_from: '2027-01-01',
  valid_to: '2027-12-31',
  min_age: 16,
  max_age: 120,
  charging_unit: 'per_permit',
  amount: 50,
  ...over
});
const rates = [rate(), rate({ min_age: 5, max_age: 15, amount: 15 }), rate({ min_age: 0, max_age: 4, amount: 0 }), rate({ traveller_category: 'citizen', currency: 'TZS', amount: 10000 })];

describe('park fee quote', () => {
  it('adds each traveller group at its own rate, per currency', () => {
    const q = feeQuote(rates, 'entry', '2027-07-10', [
      { category: 'non_resident', age: 35, count: 2 },
      { category: 'non_resident', age: 8, count: 1 },
      { category: 'citizen', age: 40, count: 1 }
    ]);
    assert.equal(q.ok, true);
    if (!q.ok) return;
    assert.deepEqual(q.totals, [
      { currency: 'USD', cents: 11500 },
      { currency: 'TZS', cents: 1000000 }
    ]);
    assert.equal(q.lines[0], '2 × Non-resident, age 35 · 1 permit · USD 100.00');
  });

  it('includes the first and last day and age of a rate', () => {
    assert.equal(feeQuote(rates, 'entry', '2027-12-31', [{ category: 'non_resident', age: 15, count: 1 }]).ok, true);
    assert.equal(feeQuote(rates, 'entry', '2027-01-01', [{ category: 'non_resident', age: 16, count: 1 }]).ok, true);
  });

  it('says when no rate or two rates match', () => {
    assert.deepEqual(feeQuote(rates, 'entry', '2028-01-01', [{ category: 'non_resident', age: 35, count: 1 }]), {
      ok: false,
      message: 'Needs review: no rate on this date for Non-resident, age 35.'
    });
    assert.deepEqual(feeQuote([...rates, rate({ min_age: 30 })], 'entry', '2027-07-10', [{ category: 'non_resident', age: 35, count: 1 }]), {
      ok: false,
      message: 'Needs review: overlapping rates for Non-resident, age 35.'
    });
    assert.equal(feeQuote(rates, 'camping', '2027-07-10', [{ category: 'non_resident', age: 35, count: 1 }]).ok, false);
  });

  it('refuses missing dates and impossible ages', () => {
    assert.equal(feeQuote(rates, 'entry', '', [{ category: 'non_resident', age: 35, count: 1 }]).ok, false);
    assert.equal(feeQuote(rates, 'entry', '2027-07-10', [{ category: 'non_resident', age: 3.5, count: 1 }]).ok, false);
    assert.equal(feeQuote(rates, 'entry', '2027-07-10', []).ok, false);
  });

  it('adds cents without floating-point drift', () => {
    const q = feeQuote([rate({ amount: 0.1, min_age: 0 })], 'entry', '2027-07-10', [{ category: 'non_resident', age: 30, count: 3 }]);
    assert.ok(q.ok && q.totals[0].cents === 30);
  });
});

describe('experience quote', () => {
  const ver = (amount: number | string, basis: Experience['rates'][number]['basis'] = 'per_participant', from = '2027-01-01', to = '2027-12-31') => ({
    amount, currency: 'USD', basis, valid_from: from, valid_to: to
  });
  const ex = (id: string, name: string, rates: Experience['rates']): Experience => ({ id, name, slug: id, status: 'published', rates });
  const list = [
    ex('materuni', 'Materuni Waterfalls', [ver(45)]),
    ex('stonetown', 'Stone Town walk', [ver(50, 'per_group')]),
    ex('boat', 'Boat safari', [ver(80, 'per_boat')]),
    ex('walk', 'Walk', [])
  ];

  it("matches the brief: an included $45 visit adds $90 for two; a $50 group walk is an extra once selected", () => {
    const base = { boat: { mode: 'not_offered', selected: false, units: 1 }, walk: { mode: 'not_offered', selected: false, units: 1 } } as const;
    const q = experienceQuote(list, { ...base, materuni: { mode: 'included', selected: false, units: 1 }, stonetown: { mode: 'optional', selected: false, units: 1 } }, 2, '2027-07-10');
    assert.deepEqual(q.included, [{ currency: 'USD', cents: 9000 }]);
    assert.deepEqual(q.extras, []);
    const chosen = experienceQuote(list, { ...base, materuni: { mode: 'included', selected: false, units: 1 }, stonetown: { mode: 'optional', selected: true, units: 1 } }, 2, '2027-07-10');
    assert.deepEqual(chosen.extras, [{ currency: 'USD', cents: 5000 }]);
  });

  it('counts boats and takes the version in force on the date', () => {
    const boat = ex('boat', 'Boat safari', [ver(80, 'per_boat', '2027-01-01', '2027-06-30'), ver(90, 'per_boat', '2027-07-01', '2027-12-31')]);
    const choice = { boat: { mode: 'included' as const, selected: false, units: 2 } };
    assert.deepEqual(experienceQuote([boat], choice, 2, '2027-06-30').included, [{ currency: 'USD', cents: 16000 }]);
    assert.deepEqual(experienceQuote([boat], choice, 2, '2027-07-01').included, [{ currency: 'USD', cents: 18000 }]);
  });

  it('flags experiences without one clear rate as needing review', () => {
    assert.deepEqual(experienceQuote(list, { walk: { mode: 'included', selected: false, units: 1 } }, 2, '2027-07-10').missing, ['Walk (no rate yet)']);
    assert.deepEqual(experienceQuote([list[0]], {}, 2, '2028-01-05').missing, ['Materuni Waterfalls (no rate on this date)']);
  });
});

describe('rate problems', () => {
  it('names overlapping rows within one fee kind', async () => {
    const { rateProblems } = await import('./park-fees');
    assert.deepEqual(rateProblems(rates), []);
    assert.deepEqual(rateProblems([...rates, rate({ min_age: 10, max_age: 20 })]), [
      'Entry rate 1 and rate 5 both cover Non-resident travellers aged 16–20 on the same dates.',
      'Entry rate 2 and rate 5 both cover Non-resident travellers aged 10–15 on the same dates.'
    ]);
    assert.deepEqual(rateProblems([rate({ amount: '', valid_to: '' })]), ['Entry rate 1: enter both dates.', 'Entry rate 1: enter the fee (0 for free entry).']);
  });
});

describe('experience rate problems', () => {
  it('names overlapping versions and empty fields', async () => {
    const { experienceRateProblems } = await import('./park-fees');
    const r = (from: string, to: string, amount: number | string = 10) => ({ amount, currency: 'USD', basis: 'per_group' as const, valid_from: from, valid_to: to });
    assert.deepEqual(
      experienceRateProblems([{ id: 'a', name: 'Canoeing', slug: 'a', status: 'published', rates: [r('2027-01-01', '2027-06-30'), r('2027-06-30', '2027-12-31', '')] }]),
      ['Canoeing, rate 2: enter the amount (0 if free).', 'Canoeing: rates 1 and 2 cover the same dates.']
    );
  });
});
