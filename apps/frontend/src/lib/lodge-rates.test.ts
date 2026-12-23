import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellKey, fromDetail, seasonGaps, sheetProblems, stayQuote, toBody, type RateSheet } from './lodge-rates';

const sheet = (): RateSheet => ({
  currency: 'USD',
  source_reference: '',
  notes: '',
  fee_zone: '',
  fee_destination_id: '',
  fee_service_rate_id: '',
  fees_included: false,
  room_types: [{ key: 'std', name: 'Standard Tent' }],
  seasons: [
    { key: 'low', name: 'Low', valid_from: '2027-03-01', valid_to: '2027-05-31' },
    { key: 'high', name: 'High', valid_from: '2027-06-01', valid_to: '2027-10-31' }
  ],
  prices: {
    [cellKey('low', 'std', 2, 'FB')]: 310,
    [cellKey('high', 'std', 2, 'FB')]: 390,
    [cellKey('high', 'std', 1, 'FB')]: 250,
    [cellKey('high', 'std', 4, 'FB')]: ''
  },
  child_rates: [
    { season: 'low', room: 'std', min_age: 4, max_age: 11, adults_sharing: 2, meal_plan: 'FB', amount: 55 },
    { season: 'high', room: 'std', min_age: 4, max_age: 11, adults_sharing: 2, meal_plan: 'FB', amount: 75 },
    { season: 'high', room: 'std', min_age: 0, max_age: 3, adults_sharing: 2, meal_plan: 'FB', amount: 0 }
  ]
});

describe('stay quote', () => {
  it('prices each night from its own season, rooms and children included', () => {
    const q = stayQuote(sheet(), { check_in: '2027-05-31', check_out: '2027-06-02', meal_plan: 'FB', rooms: [{ room: 'std', adults: 2, children: '8' }] });
    assert.ok(q.ok);
    // 31 May, low: 310 + 55; 1 June, high: 390 + 75.
    assert.equal(q.cents, 83000);
    assert.deepEqual(q.lines.map((l) => [l.date, l.season, l.cents]), [['2027-05-31', 'Low', 36500], ['2027-06-01', 'High', 46500]]);
  });

  it('treats 0 as free and blank as not sold', () => {
    const free = stayQuote(sheet(), { check_in: '2027-07-10', check_out: '2027-07-11', meal_plan: 'FB', rooms: [{ room: 'std', adults: 2, children: '2' }] });
    assert.ok(free.ok && free.cents === 39000);
    const none = stayQuote(sheet(), { check_in: '2027-07-10', check_out: '2027-07-11', meal_plan: 'FB', rooms: [{ room: 'std', adults: 4, children: '' }] });
    assert.deepEqual(none, { ok: false, message: 'Needs review: no Standard Tent, quadruple, FB price in High (2027-07-10).' });
  });

  it('adds several rooms', () => {
    const q = stayQuote(sheet(), {
      check_in: '2027-07-10',
      check_out: '2027-07-12',
      meal_plan: 'FB',
      rooms: [{ room: 'std', adults: 2, children: '' }, { room: 'std', adults: 1, children: '' }]
    });
    assert.ok(q.ok && q.cents === 2 * (39000 + 25000));
  });

  it('needs review outside the seasons and for a child age without a rate', () => {
    assert.deepEqual(stayQuote(sheet(), { check_in: '2027-11-01', check_out: '2027-11-02', meal_plan: 'FB', rooms: [{ room: 'std', adults: 2, children: '' }] }), {
      ok: false,
      message: 'Needs review: 2027-11-01 is in no season.'
    });
    const q = stayQuote(sheet(), { check_in: '2027-07-10', check_out: '2027-07-11', meal_plan: 'FB', rooms: [{ room: 'std', adults: 2, children: '14' }] });
    assert.equal(q.ok, false);
  });
});

describe('sheet checks', () => {
  it('passes a clean sheet and lists gaps between seasons', () => {
    const s = sheet();
    assert.deepEqual(sheetProblems(s), []);
    s.seasons.push({ key: 'peak', name: 'Peak', valid_from: '2027-12-20', valid_to: '2028-01-05' });
    assert.deepEqual(seasonGaps(s.seasons), [{ from: '2027-11-01', to: '2027-12-19' }]);
  });

  it('names overlaps, bad amounts and blank child amounts', () => {
    const s = sheet();
    s.seasons[1].valid_from = '2027-05-30';
    s.prices[cellKey('high', 'std', 3, 'BB')] = '-5';
    s.child_rates.push({ season: 'high', room: 'std', min_age: 10, max_age: 17, adults_sharing: 2, meal_plan: 'FB', amount: '' });
    assert.deepEqual(sheetProblems(s), [
      'Low and High cover the same nights.',
      'Standard Tent, High: the triple BB price is not a valid amount.',
      'Standard Tent, High: enter every child amount (0 if free).',
      'Standard Tent, High: two FB child rates with 2 adults cover age 10.'
    ]);
  });

  it('round-trips through the API shape, dropping blanks', () => {
    const body = toBody(sheet());
    assert.equal(body.rates.length, 3);
    const back = fromDetail({ ...body, lodge: { id: 'l', name: 'L', slug: 'l', status: 'published' }, updated_at: null, lodge_rooms: [], child_rates: body.child_rates });
    assert.equal(back.prices[cellKey('high', 'std', 2, 'FB')], 390);
  });
});
