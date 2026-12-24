import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcLine, groupOf, groupScale, inCurrency, newLine, quoteItems, startThatFits, totals, type Catalog, type Costing } from './quote-builder';

// Test fixtures only: invented numbers that make the arithmetic easy to follow.
const cat: Catalog = {
  seasons: [
    { id: 'green', name: 'Green Season', start_month: 1, end_month: 3 },
    { id: 'dry', name: 'Dry Season', start_month: 6, end_month: 10 }
  ],
  settings: { markup_percent: 0, commission_percent: 0, round_to: 1, vehicle_capacity: 6 },
  lodges: [
    {
      id: 'camp',
      name: 'Test Camp',
      destination: 'Park',
      currency: 'USD',
      room_types: [{ id: 'tent', name: 'Tent' }],
      seasons: [{ id: 'hi', name: 'High', valid_from: '2027-06-01', valid_to: '2027-10-31' }],
      rates: [
        { season_id: 'hi', room_type_id: 'tent', occupancy: 2, meal_plan: 'FB', amount: 600 },
        { season_id: 'hi', room_type_id: 'tent', occupancy: 1, meal_plan: 'FB', amount: 450 }
      ],
      child_rates: [{ season_id: 'hi', room_type_id: 'tent', min_age: 3, max_age: 11, meal_plan: 'FB', amount: 100 }]
    }
  ],
  parks: [
    {
      id: 'park',
      name: 'Test Park',
      rates: [
        { fee_kind: 'entry', traveller_category: 'non_resident', min_age: 16, max_age: 120, charging_unit: 'per_permit', amount: 80, currency: 'USD', valid_from: '2027-01-01', valid_to: '2027-12-31' },
        { fee_kind: 'entry', traveller_category: 'non_resident', min_age: 5, max_age: 15, charging_unit: 'per_permit', amount: 20, currency: 'USD', valid_from: '2027-01-01', valid_to: '2027-12-31' },
        { fee_kind: 'entry', traveller_category: 'resident', min_age: 16, max_age: 120, charging_unit: 'per_permit', amount: 30, currency: 'USD', valid_from: '2027-01-01', valid_to: '2027-12-31' }
      ]
    }
  ],
  activities: [{ id: 'balloon', name: 'Balloon', destination: null, costs: [{ amount: 500, currency: 'USD', basis: 'per_participant', valid_from: '2027-01-01', valid_to: '2027-12-31' }] }],
  services: [
    { id: 'jeep', name: 'Jeep', category: 'vehicle', basis: 'per_vehicle', currency: 'USD', auto_fill: true, prices: [
      { season_id: null, amount: 250, child: null, resident: null, resident_child: null, single_supplement: null },
      { season_id: 'dry', amount: 300, child: null, resident: null, resident_child: null, single_supplement: null }
    ] },
    { id: 'lunch', name: 'Lunch box', category: 'meal', basis: 'per_person', currency: 'USD', auto_fill: true, prices: [
      { season_id: null, amount: 20, child: 10, resident: null, resident_child: null, single_supplement: null }
    ] }
  ]
};
const base: Costing = { version: 1, residency: 'non_resident', singles: 0, vehicles: '', rooms: '', markup_percent: '', commission_percent: '', active: 0, options: [] };
const g = (adults: number, children = 0, extra: Partial<Costing> = {}) => groupOf(adults, children, { ...base, ...extra }, 6);

test('vehicles and rooms follow the group unless typed', () => {
  assert.deepEqual([g(7).vehicles, g(3).rooms, g(3, 0, { singles: 1 }).rooms, g(2, 0, { vehicles: '2' }).vehicles], [2, 2, 2, 2]);
});

test('services take the season price on that date, else all year', () => {
  const jeep = newLine('service', 'jeep');
  assert.equal(calcLine(jeep, g(2), '2027-07-10', cat).amount, 300);
  assert.equal(calcLine(jeep, g(2), '2027-02-10', cat).amount, 250);
  const lunch = newLine('service', 'lunch');
  assert.equal(calcLine(lunch, g(2, 1), '2027-07-10', cat).amount, 50);
});

test('park fees by residency and age band, missing when none applies', () => {
  const park = { ...newLine('park', 'park'), fee_kind: 'entry' as const };
  assert.equal(calcLine(park, g(2, 1), '2027-07-10', cat).amount, 180);
  assert.equal(calcLine(park, g(2, 0, { residency: 'resident' }), '2027-07-10', cat).amount, 60);
  assert.equal(calcLine(park, g(2), '2028-07-10', cat).missing, true);
});

test('hotels: sharing pairs, single supplement, child rate, no season is missing', () => {
  const hotel = newLine('hotel', 'camp');
  assert.equal(calcLine(hotel, g(2), '2027-07-10', cat).amount, 600);
  const withSingle = calcLine(hotel, g(3, 0, { singles: 1 }), '2027-07-10', cat);
  assert.equal(withSingle.amount, 1050);
  assert.equal(withSingle.single, 150);
  assert.equal(calcLine(hotel, g(2, 1), '2027-07-10', cat).amount, 700);
  assert.equal(calcLine(hotel, g(2), '2027-03-10', cat).missing, true);
});

test('totals split shared costs per head and apply markup, commission and rounding', () => {
  const option = { id: 'o', name: 'A', days: [{ id: 'd', title: '', description: '', lines: [newLine('hotel', 'camp'), newLine('service', 'jeep')] }] };
  const t = totals(option, { ...base, markup_percent: '20', commission_percent: '10' }, 2, 0, '2027-07-10', { ...cat, settings: { ...cat.settings, round_to: 5 } });
  assert.equal(t.cost, 900);
  // (300 per adult + 150 jeep share) × 1.2 / 0.9 = 600, already on a 5.
  assert.equal(t.perAdult, 600);
  assert.equal(t.gross, 1200);
  assert.equal(t.commission, 120);
  assert.equal(t.profit, 180);
  assert.equal(t.days[0].season, 'Dry Season');
  const scale = groupScale(option, base, '2027-07-10', cat, 3);
  assert.deepEqual(scale.map((r) => r.perAdult), [750, 450, 450]);
  assert.deepEqual(quoteItems(t, '', 'USD'), [{ label: '2 adults at USD 600.00 each', amount: '1200.00' }]);
});

test('the nightly fee follows where the lodge stands', () => {
  const concession = { fee_kind: 'concession' as const, charging_unit: 'per_night', currency: 'USD', valid_from: '2027-01-01', valid_to: '2027-12-31' };
  const c2: Catalog = {
    ...cat,
    parks: [{ ...cat.parks[0], rates: [...cat.parks[0].rates,
      { ...concession, traveller_category: 'non_resident', min_age: 16, max_age: 120, amount: 70 },
      { ...concession, traveller_category: 'non_resident', min_age: 5, max_age: 15, amount: 20 },
      { ...concession, traveller_category: 'citizen', min_age: 16, max_age: 120, amount: 5 }] }],
    services: [...cat.services, { id: 'wma', name: 'Test WMA fee', category: 'area_fee', basis: 'per_person', currency: 'USD', auto_fill: false, prices: [
      { season_id: null, amount: 30, child: 10, resident: null, resident_child: null, single_supplement: null }] }]
  };
  const at = (lodge: Partial<Catalog['lodges'][number]>, group = g(2)) =>
    calcLine(newLine('hotel', 'camp'), group, '2027-07-10', { ...c2, lodges: [{ ...c2.lodges[0], ...lodge }] });

  const park = at({ fee_zone: 'national_park', fee_destination_id: 'park' });
  assert.deepEqual([park.amount, park.levy, park.warn], [740, 140, '']);
  assert.equal(at({ fee_zone: 'national_park', fee_destination_id: 'park' }, g(2, 1)).levy, 160);
  assert.equal(at({ fee_zone: 'national_park', fee_destination_id: 'park' }, g(2, 0, { residency: 'citizen' })).levy, 10);
  const wma = at({ fee_zone: 'wma', fee_service_rate_id: 'wma' });
  assert.deepEqual([wma.amount, wma.levy], [660, 60]);
  assert.equal(at({ fee_zone: 'national_park', fee_destination_id: 'park', fees_included: true }).amount, 600);
  assert.equal(at({ fee_zone: 'outside' }).amount, 600);
  const unset = at({ fee_hint: 'national_park' });
  assert.equal(unset.amount, 600);
  assert.match(unset.warn, /not confirmed/);
  assert.equal(unset.warnHref, '/admin/lodge-rates?lodge=camp');
  const noPark = at({ fee_zone: 'conservation_area' });
  assert.match(noPark.warn, /Choose which park/);
});

test('a rate that starts later says so and gives the start that fits', () => {
  const park = { ...newLine('park', 'park'), fee_kind: 'entry' as const };
  const early = calcLine(park, g(2), '2026-12-24', cat);
  assert.equal(early.missing, true);
  assert.equal(early.note, 'The non-resident entry fees entered run from 1 Jan 2027 to 31 Dec 2027, and this day is 24 Dec 2026');
  assert.equal(early.starts, '2027-01-01');
  assert.equal(calcLine(park, g(2, 0, { residency: 'citizen' }), '2027-07-10', cat).note, 'No citizen entry fees entered yet');
  assert.equal(calcLine(newLine('activity', 'balloon'), g(2), '2026-12-24', cat).starts, '2027-01-01');
  const day = (id: string, lines: ReturnType<typeof newLine>[]) => ({ id, title: '', description: '', lines });
  const option = { id: 'o', name: 'A', days: [day('1', [newLine('service', 'jeep')]), day('2', [park])] };
  const start = startThatFits(totals(option, base, 2, 0, '2026-12-24', cat).days);
  assert.equal(start, '2026-12-31');
  const moved = totals(option, base, 2, 0, start, cat);
  assert.deepEqual([moved.missing, startThatFits(moved.days)], [0, '']);
});

test('rates in another currency are converted, or left out when they cannot be', () => {
  const citizen = { fee_kind: 'entry' as const, traveller_category: 'citizen', min_age: 0, max_age: 120, charging_unit: 'per_permit', amount: 10000, currency: 'TZS', valid_from: '2027-01-01', valid_to: '2027-12-31' };
  const mixed: Catalog = { ...cat, parks: [{ ...cat.parks[0], rates: [...cat.parks[0].rates, citizen] }] };
  const park = { ...newLine('park', 'park'), fee_kind: 'entry' as const };
  const group = g(2, 0, { residency: 'citizen' });
  const exchange = { base: 'USD', as_of: null, rates: { USD: 1, TZS: 2500 } };
  const usd = inCurrency({ ...mixed, exchange }, 'USD');
  const line = calcLine(park, group, '2027-07-10', usd.catalog);
  assert.deepEqual([line.amount, line.from, usd.leftOut], [8, ['TZS'], []]);
  const tzs = inCurrency({ ...mixed, exchange }, 'TZS').catalog;
  assert.equal(calcLine(park, group, '2027-07-10', tzs).amount, 20000);
  assert.equal(calcLine(newLine('hotel', 'camp'), g(2), '2027-07-10', tzs).amount, 1500000);
  const none = inCurrency(mixed, 'USD');
  assert.deepEqual(none.leftOut, ['TZS']);
  assert.equal(calcLine(park, group, '2027-07-10', none.catalog).missing, true);
});

test('activities: a park price beats the one for every place, and children have their own', () => {
  const year = { currency: 'USD', basis: 'per_participant', valid_from: '2027-01-01', valid_to: '2027-12-31' };
  const c2: Catalog = {
    ...cat,
    destinations: [{ id: 'park', name: 'Test Park' }, { id: 'other', name: 'Other Park' }],
    activities: [{ id: 'balloon', name: 'Balloon', destination: null, costs: [
      { ...year, destination_id: null, amount: 500, child_amount: null },
      { ...year, destination_id: 'park', amount: 400, child_amount: 100 }
    ] }]
  };
  const line = newLine('activity', 'balloon');
  const at = (l: typeof line, parks: string[], from = c2, group = g(2, 1)) => calcLine(l, group, '2027-07-10', from, parks);
  assert.deepEqual([at(line, []).amount, at(line, []).note], [1500, 'Price for all other places, children at the adult price']);
  assert.deepEqual([at(line, ['park']).amount, at(line, ['park']).note], [900, 'Price for Test Park, children 100']);
  assert.equal(at(line, ['other']).amount, 1500);
  assert.equal(at({ ...line, place_id: 'park' }, []).amount, 900);
  assert.equal(at({ ...line, place_id: 'any' }, ['park']).amount, 1500);
  assert.equal(at({ ...line, unit_price: '50' }, ['park']).amount, 150);
  // Only park prices: the row asks where when the day does not say.
  const only: Catalog = { ...c2, activities: [{ ...c2.activities[0], costs: [c2.activities[0].costs[1]] }] };
  assert.equal(at(line, [], only).missing, true);
  assert.match(at(line, [], only).note, /choose where/);
  // The day's own park fee row decides the place.
  const option = { id: 'o', name: 'A', days: [{ id: 'd', title: '', description: '', lines: [{ ...newLine('park', 'park'), fee_kind: 'entry' as const }, line] }] };
  assert.equal(totals(option, base, 2, 1, '2027-07-10', c2).days[0].lines[1].amount, 900);
  // A free child is free, not the adult price; both amounts convert.
  const free: Catalog = { ...c2, activities: [{ ...c2.activities[0], costs: [{ ...year, amount: 500, child_amount: 0 }] }] };
  assert.equal(at(line, [], free).amount, 1000);
  const tzs = inCurrency({ ...c2, exchange: { base: 'USD', as_of: null, rates: { USD: 1, TZS: 2500 } } }, 'TZS').catalog;
  assert.equal(at(line, ['park'], tzs).amount, 2250000);
});
