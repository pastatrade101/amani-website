import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lodgeRateProblems, type LodgeRateSheet } from './lodge-rates.service';

const sheet = (over: Partial<LodgeRateSheet> = {}): LodgeRateSheet => ({
  currency: 'USD',
  room_types: [{ key: 'std', name: 'Standard Tent' }],
  seasons: [
    { key: 'low', name: 'Low', valid_from: '2027-03-01', valid_to: '2027-05-31' },
    { key: 'high', name: 'High', valid_from: '2027-06-01', valid_to: '2027-10-31' }
  ],
  rates: [{ season: 'high', room: 'std', occupancy: 2, meal_plan: 'FB', amount: 390 }],
  child_rates: [{ season: 'high', room: 'std', min_age: 4, max_age: 11, adults_sharing: 2, meal_plan: 'FB', amount: 75 }],
  ...over
});

describe('lodge rate sheet', () => {
  it('accepts back-to-back seasons and child bands that meet', () => {
    const s = sheet();
    s.child_rates.push({ season: 'high', room: 'std', min_age: 12, max_age: 17, adults_sharing: 2, meal_plan: 'FB', amount: 120 });
    assert.deepEqual(lodgeRateProblems(s), []);
  });

  it('names overlapping seasons', () => {
    const s = sheet();
    s.seasons[1].valid_from = '2027-05-31';
    assert.deepEqual(lodgeRateProblems(s), ['Low and High cover the same nights.']);
  });

  it('names overlapping child rates for the same setup only', () => {
    const s = sheet();
    s.child_rates.push({ season: 'high', room: 'std', min_age: 10, max_age: 17, adults_sharing: 2, meal_plan: 'FB', amount: 1 });
    s.child_rates.push({ season: 'high', room: 'std', min_age: 4, max_age: 11, adults_sharing: 1, meal_plan: 'FB', amount: 1 });
    assert.deepEqual(lodgeRateProblems(s), ['Standard Tent, High: two FB child rates with 2 adults cover age 10.']);
  });

  it('refuses prices for room types or seasons not sent, and duplicate names', () => {
    assert.deepEqual(lodgeRateProblems(sheet({ rates: [{ season: 'peak', room: 'std', occupancy: 1, meal_plan: 'BB', amount: 1 }] })), [
      'A room price refers to a room type or season that was not sent.'
    ]);
    assert.deepEqual(lodgeRateProblems(sheet({ room_types: [{ key: 'std', name: 'Standard Tent' }, { key: 'b', name: 'standard tent ' }] })), [
      'Two room types are called standard tent.'
    ]);
  });
});
