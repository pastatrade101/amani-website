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
    assert.equal(q.lines[0], '2 × Non-resident, age 35 · USD 100.00');
  });

  it('includes the first and last day and age of a rate', () => {
    assert.equal(feeQuote(rates, 'entry', '2027-12-31', [{ category: 'non_resident', age: 15, count: 1 }]).ok, true);
    assert.equal(feeQuote(rates, 'entry', '2027-01-01', [{ category: 'non_resident', age: 16, count: 1 }]).ok, true);
  });

  it('says when no rate or two rates match', () => {
    assert.deepEqual(feeQuote(rates, 'entry', '2028-01-01', [{ category: 'non_resident', age: 35, count: 1 }]), {
      ok: false,
      message: 'No matching rate for Non-resident, age 35.'
    });
    assert.deepEqual(feeQuote([...rates, rate({ min_age: 30 })], 'entry', '2027-07-10', [{ category: 'non_resident', age: 35, count: 1 }]), {
      ok: false,
      message: 'Overlapping rates for Non-resident, age 35.'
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
  const ex = (over: Partial<Experience>): Experience => ({ id: 'x', name: 'X', slug: 'x', status: 'published', amount: 10, currency: 'USD', basis: 'per_participant', ...over });
  const list = [
    ex({ id: 'canoe', name: 'Canoeing', amount: 35 }),
    ex({ id: 'boat', name: 'Boat ride', amount: 80, basis: 'per_boat' }),
    ex({ id: 'night', name: 'Night drive', amount: 90, basis: 'per_group' }),
    ex({ id: 'walk', name: 'Walk', amount: null })
  ];

  it('counts participants, boats and groups, and keeps extras apart', () => {
    const q = experienceQuote(
      list,
      {
        canoe: { mode: 'included', selected: false, units: 1 },
        boat: { mode: 'optional', selected: true, units: 2 },
        night: { mode: 'optional', selected: false, units: 1 },
        walk: { mode: 'not_offered', selected: false, units: 1 }
      },
      2
    );
    assert.deepEqual(q.included, [{ currency: 'USD', cents: 7000 }]);
    assert.deepEqual(q.extras, [{ currency: 'USD', cents: 16000 }]);
    assert.deepEqual(q.missing, []);
    assert.equal(q.lines.length, 3);
  });

  it('lists experiences that still need a rate', () => {
    assert.deepEqual(experienceQuote(list, { walk: { mode: 'included', selected: false, units: 1 } }, 2).missing, ['Walk']);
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
