import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, firstGap, lodgeInWindow, seasonOn, seasonWindow, servicePriceFor, yearWithRates } from './rates-hub.service';

test('a season becomes a dated window, wrapping the year end when it must', () => {
  assert.deepEqual(seasonWindow({ start_month: 6, end_month: 10 }, 2027), { from: '2027-06-01', to: '2027-10-31', days: 153 });
  assert.deepEqual(seasonWindow({ start_month: 11, end_month: 2 }, 2027), { from: '2027-11-01', to: '2028-02-29', days: 121 });
  assert.equal(seasonWindow({ start_month: 2, end_month: 2 }, 2028).to, '2028-02-29');
  assert.deepEqual(seasonWindow(null, 2027), { from: '2027-01-01', to: '2027-12-31', days: 365 });
});

test('coverage counts each day once and reads full, partial or none', () => {
  const w = seasonWindow({ start_month: 6, end_month: 10 }, 2027);
  assert.equal(coverage(w, []).status, 'none');
  assert.equal(coverage(w, [{ valid_from: '2027-01-01', valid_to: '2027-12-31' }]).status, 'full');
  const split = [
    { valid_from: '2027-06-01', valid_to: '2027-07-31' },
    { valid_from: '2027-07-15', valid_to: '2027-08-31' }
  ];
  assert.deepEqual(coverage(w, split), { status: 'partial', covered: 92, total: 153 });
  assert.deepEqual(firstGap(w, split), { valid_from: '2027-09-01', valid_to: '2027-10-31' });
  assert.deepEqual(firstGap(w, [{ valid_from: '2027-06-10', valid_to: '2027-10-31' }]), { valid_from: '2027-06-01', valid_to: '2027-06-09' });
  assert.equal(firstGap(w, [{ valid_from: '2027-05-01', valid_to: '2027-11-30' }]), null);
});

test('a date picks the first season whose months cover it', () => {
  const seasons = [
    { id: 'green', start_month: 1, end_month: 3 },
    { id: 'dry', start_month: 6, end_month: 10 },
    { id: 'short', start_month: 11, end_month: 12 }
  ];
  assert.equal(seasonOn(seasons, '2027-07-04')?.id, 'dry');
  assert.equal(seasonOn(seasons, '2027-04-20'), null);
  assert.equal(seasonOn([{ id: 'wrap', start_month: 11, end_month: 2 }], '2028-01-10')?.id, 'wrap');
});

test('a lodge in a window: its seasons there and the lowest price per person sharing', () => {
  const w = seasonWindow({ start_month: 6, end_month: 10 }, 2027);
  const seasons = [
    { id: 'hi', name: 'High', valid_from: '2027-07-01', valid_to: '2027-10-31' },
    { id: 'lo', name: 'Low', valid_from: '2027-04-01', valid_to: '2027-06-30' },
    { id: 'old', name: 'Old', valid_from: '2026-01-01', valid_to: '2026-12-31' }
  ];
  const rates = [
    { season_id: 'hi', occupancy: 2, meal_plan: 'FB', amount: 600 },
    { season_id: 'lo', occupancy: 2, meal_plan: 'HB', amount: 420 },
    { season_id: 'lo', occupancy: 1, meal_plan: 'HB', amount: 250 },
    { season_id: 'old', occupancy: 2, meal_plan: 'BB', amount: 100 }
  ];
  const lodge = lodgeInWindow(w, seasons, rates);
  assert.equal(lodge.status, 'full');
  assert.deepEqual(lodge.seasons.map((s) => s.name), ['Low', 'High']);
  assert.equal(lodge.from_pp, 210);
  assert.equal(lodge.meal_plan, 'HB');
});

test('a service rate takes its season price, else the all-year one', () => {
  const blank = { child: null, resident: null, resident_child: null, single_supplement: null };
  const prices = [
    { season_id: null, amount: 250, ...blank },
    { season_id: 'dry', amount: 300, ...blank }
  ];
  assert.equal(servicePriceFor(prices, 'dry').price?.amount, 300);
  assert.equal(servicePriceFor(prices, 'green').source, 'all_year');
  assert.equal(servicePriceFor([], 'green').source, 'none');
});

test('rates open on the year they are for', () => {
  const y = (n: number) => ({ valid_from: `${n}-01-01`, valid_to: `${n}-12-31` });
  assert.equal(yearWithRates('2026-12-24', [y(2027)]), 2027);
  assert.equal(yearWithRates('2026-12-24', [y(2026), y(2027)]), 2027);
  assert.equal(yearWithRates('2026-06-01', [y(2026), y(2027)]), 2026);
  assert.equal(yearWithRates('2026-12-24', [y(2026)]), 2026);
  assert.equal(yearWithRates('2026-12-24', [y(2025)]), 2026);
  assert.equal(yearWithRates('2026-12-24', []), 2026);
});
