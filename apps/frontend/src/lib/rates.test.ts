import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridPrices, gridProblems, priceGrid, seasonMonths } from './rates';

const seasons = [
  { id: 's-dry', name: 'Dry Season', start_month: 6, end_month: 10 },
  { id: 's-green', name: 'Green Season', start_month: 1, end_month: 3 }
];

test('the grid has an all-year row then one row per season, blanks kept blank', () => {
  const grid = priceGrid(seasons, [{ season_id: 's-dry', amount: 300, child: null, resident: null, resident_child: null, single_supplement: null }]);
  assert.deepEqual(grid.map((r) => r.label), ['All year', 'Dry Season', 'Green Season']);
  assert.equal(grid[1].values.amount, '300');
  assert.equal(grid[0].values.amount, '');
});

test('grid problems and prices', () => {
  const grid = priceGrid(seasons, []);
  assert.deepEqual(gridProblems(grid), ['Add at least one price, all year or for a season.']);
  grid[0].values.amount = '250';
  grid[1].values.amount = '1,300.5';
  grid[2].values.child = 'abc';
  assert.equal(gridProblems(grid).length, 1);
  grid[2].values.child = '';
  assert.deepEqual(gridProblems(grid), []);
  assert.deepEqual(gridPrices(grid).map((p) => [p.season_id, p.amount]), [[null, 250], ['s-dry', 1300.5]]);
});

test('season months read as a range', () => {
  assert.equal(seasonMonths({ start_month: 11, end_month: 2 }), 'November – February');
  assert.equal(seasonMonths({ start_month: 4, end_month: 4 }), 'April');
});

test('readiness lists the steps in order and marks what is done', async () => {
  const { readiness } = await import('./rates');
  const steps = readiness({
    year: 2027, season: null, window: { from: '2027-01-01', to: '2027-12-31', days: 365 },
    seasons: [{ id: 's', name: 'Dry', start_month: 6, end_month: 10 }], migrated: true,
    hotels: [], parks: [], activities: [], tours: { published: 0, priced: 0, undated: 0, in_window: [] },
    services: [{ id: 'v', name: 'Jeep', category: 'vehicle', basis: 'per_vehicle', currency: 'USD', supplier: null, notes: null, auto_fill: true, sort_order: 0, prices: [], in_season: { source: 'all_year', price: null } }],
    settings: { markup_percent: 0, commission_percent: 0, round_to: 1, vehicle_capacity: 6 }, gaps: []
  });
  assert.deepEqual(steps.map((s) => [s.key, s.done]), [['seasons', true], ['defaults', false], ['vehicle', true], ['transfer', false], ['meal', false], ['parks', false], ['hotels', false], ['activities', true]]);
});
