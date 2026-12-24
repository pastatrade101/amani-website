import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { experienceRateProblems, parkFeeRateProblems, type ExperienceRate, type ParkFeeRate } from './park-fees.service';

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

describe('park fee rates', () => {
  it('accepts age bands that meet without overlapping', () => {
    assert.deepEqual(parkFeeRateProblems([rate(), rate({ min_age: 5, max_age: 15 }), rate({ min_age: 0, max_age: 4, amount: 0 })]), []);
  });

  it('accepts the same ages for another category, fee kind or year', () => {
    assert.deepEqual(
      parkFeeRateProblems([
        rate(),
        rate({ traveller_category: 'resident' }),
        rate({ fee_kind: 'camping' }),
        rate({ valid_from: '2028-01-01', valid_to: '2028-12-31' })
      ]),
      []
    );
  });

  it('names the two rows that cover the same traveller on the same day', () => {
    assert.deepEqual(parkFeeRateProblems([rate({ fee_kind: 'camping' }), rate(), rate({ min_age: 10, max_age: 20, valid_from: '2027-06-01' })]), [
      'Entry rate 1 and rate 2 both cover Non-resident travellers aged 16–20 on the same dates.'
    ]);
  });

  it('treats the boundary day and age as shared', () => {
    assert.equal(parkFeeRateProblems([rate({ valid_to: '2027-06-30' }), rate({ valid_from: '2027-06-30' })]).length, 1);
    assert.equal(parkFeeRateProblems([rate({ min_age: 16 }), rate({ min_age: 5, max_age: 16 })]).length, 1);
  });

  it('refuses reversed dates and ages', () => {
    assert.deepEqual(parkFeeRateProblems([rate({ valid_from: '2027-12-31', valid_to: '2027-01-01', min_age: 30, max_age: 20 })]), [
      'Entry rate 1: the end date is before the start date.',
      'Entry rate 1: the maximum age is below the minimum age.'
    ]);
  });
});

describe('experience rate versions', () => {
  const v = (over: Partial<ExperienceRate> = {}): ExperienceRate => ({
    activity_id: 'canoe',
    amount: 35,
    currency: 'USD',
    basis: 'per_participant',
    valid_from: '2027-01-01',
    valid_to: '2027-06-30',
    ...over
  });
  const names = new Map([['canoe', 'Canoeing']]);

  it('accepts back-to-back versions and other experiences on the same dates', () => {
    assert.deepEqual(experienceRateProblems([v(), v({ valid_from: '2027-07-01', valid_to: '2027-12-31', amount: 40 }), v({ activity_id: 'boat' })], names), []);
  });

  it('refuses two versions on the same day', () => {
    assert.deepEqual(experienceRateProblems([v(), v({ valid_from: '2027-06-30', valid_to: '2027-12-31' })], names), [
      'Canoeing: two rates cover the same dates (2027-06-30 onward).'
    ]);
  });

  it('allows the same dates at different parks, not twice at one', () => {
    assert.deepEqual(experienceRateProblems([v(), v({ destination_id: 'tarangire' }), v({ destination_id: 'serengeti' })], names), []);
    assert.equal(experienceRateProblems([v({ destination_id: 'tarangire' }), v({ destination_id: 'tarangire' })], names).length, 1);
  });
});
