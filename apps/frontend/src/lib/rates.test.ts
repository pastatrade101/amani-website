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
