// #2159: a grouped source (formssource_GetTableData, forms_tableGroupBy and aggregations, without last: or first:) sorted on a
// column of the table that is neither grouped nor a key of the result (sort -Amount, aggregations sum:Amount) read the
// rows in that order and grouped the first max_search_results only: wrong totals on a bigger table. The groups are now
// computed on the whole table by the c8oforms plugin, then ordered by the aggregation of that column (sum_Amount), else by
// the greatest (descending) or smallest (ascending) value of the column in the group, a hidden value of the plugin.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readSequence, stepProperty } = require('./read-yaml-steps.cjs');
const groupedRows = require('../../js/grouped_rows.js');

const root = path.join(__dirname, '../..');
const yaml = readSequence('formssource_GetTableData');
const parseConfig = stepProperty(yaml, 'ParseConfig', 'expression');
const computeData = stepProperty(yaml, 'ComputeData', 'expression');
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const sortJson = (...sorts) => JSON.stringify({ sorts: sorts.map(([name, order]) => ({ name, order })) });

const sum = { type: 'sum', column: 'Amount', key: 'sum_Amount' };
const avg = { type: 'avg', column: 'Amount', key: 'avg_Amount' };
const count = { type: 'count', column: null, key: 'count' };

test('a sort on an aggregated column orders the groups by its first aggregation', () => {
  const plan = groupedRows.planGroupSorts([{ name: 'Amount', desc: true }], ['Product'], [count, sum, avg]);
  assert.deepEqual(plain(plan), { sorts: [{ name: 'sum_Amount', desc: true }], hidden: [] });
  const asc = groupedRows.planGroupSorts([{ name: 'Product', desc: false }, { name: 'Amount', desc: false }], ['Product'], [avg, sum]);
  assert.deepEqual(plain(asc.sorts), [{ name: 'Product', desc: false }, { name: 'avg_Amount', desc: false }], 'the group column keeps its place');
  // previous:, list: and distribution: are no single value of the group
  const series = groupedRows.planGroupSorts([{ name: 'Amount', desc: true }], ['Product'],
    [count, { type: 'previous', column: 'Amount', key: 'previous_Amount', row: 'series' }, { type: 'distribution', column: 'Amount', key: 'distribution_Amount' }]);
  assert.equal(series.hidden.length, 1);
});

test('a sort on another column orders the groups by its greatest or smallest value, hidden from the answer', () => {
  const plan = groupedRows.planGroupSorts([{ name: 'Units', desc: true }, { name: 'Date', desc: false }], ['Product'], [count, sum]);
  assert.equal(plan.hidden.length, 2);
  assert.deepEqual(plan.hidden.map(({ alias, type, column }) => ({ alias, type, column })), [
    { alias: 'c8o_s0', type: 'max', column: 'Units' }, { alias: 'c8o_s1', type: 'min', column: 'Date' }]);
  assert.deepEqual(plan.sorts.map((sort) => sort.name), plan.hidden.map((hidden) => hidden.name));
  assert.ok(plan.hidden.every((hidden) => hidden.name.charCodeAt(0) === 0), 'no column of Baserow takes that name');
});

test('no plan when every sort names a group column or a key of the result: sorted as before', () => {
  assert.equal(groupedRows.planGroupSorts([{ name: 'Product', desc: true }], ['Product'], [count]), null);
  assert.equal(groupedRows.planGroupSorts([{ name: 'sum_Amount', desc: true }, { name: 'count', desc: false }], ['Product'], [count, sum]), null);
  assert.equal(groupedRows.planGroupSorts([], ['Product'], [count]), null);
  assert.equal(groupedRows.planGroupSorts([{ name: 'Amount', desc: true }], null, [count]), null, 'not grouped');
});

// the part of ParseConfig that orders the read of a grouped source and keeps its sort for the groups
const sortBlock = parseConfig.slice(parseConfig.indexOf('include("js/grouped_rows.js");'), parseConfig.indexOf('// (js/row_filter.js) a filter or a sort on the row id'));
function planSorts(scope) {
  scope.include = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), scope);
  vm.createContext(scope);
  vm.runInContext(sortBlock, scope);
  return scope;
}

test('ParseConfig: the plan orders the groups, the rows read without the plugin keep the sort of the table', () => {
  const planned = planSorts({ groupByColumns: ['Product'], isModelMode: false, rowOrder: null, aggregationSpecs: [sum], order_by: sortJson(['Amount', 'desc']) });
  assert.deepEqual(plain(planned.groupedSorts), [{ name: 'sum_Amount', desc: true }]);
  assert.deepEqual(JSON.parse(planned.order_by), { sorts: [{ name: 'Amount', order: 'desc' }] }, 'read without the plugin: the greatest amounts first');
  assert.ok(planned.groupedSortPlan != null);
  const text = planSorts({ groupByColumns: ['Product'], isModelMode: false, rowOrder: null, aggregationSpecs: [sum], order_by: '-Amount,Product' });
  assert.deepEqual(plain(text.groupedSorts), [{ name: 'sum_Amount', desc: true }, { name: 'Product', desc: false }], 'an order_by text too');
  const mixed = planSorts({ groupByColumns: ['Product'], isModelMode: false, rowOrder: null, aggregationSpecs: [count, sum],
    order_by: sortJson(['count', 'desc'], ['Units', 'asc']) });
  assert.deepEqual(JSON.parse(mixed.order_by), { sorts: [{ name: 'Units', order: 'asc' }] }, 'a key of the result is no column of Baserow');
  const kept = planSorts({ groupByColumns: ['Product'], isModelMode: false, rowOrder: { column: 'Date', desc: true, keep: true },
    aggregationSpecs: [sum], order_by: sortJson(['Amount', 'desc']) });
  assert.equal(kept.groupedSortPlan, null, 'a kept row orders the groups by its own cells, as before');
  const onGroup = planSorts({ groupByColumns: ['Product'], isModelMode: false, rowOrder: null, aggregationSpecs: [sum], order_by: sortJson(['Product', 'asc']) });
  assert.equal(onGroup.groupedSortPlan, null);
  assert.equal(onGroup.groupedSorts.length, 0, 'a sort on group columns goes to the plugin, as before');
});

const buildPluginAggregateRequest = new Function('return ' + parseConfig.slice(parseConfig.indexOf('var buildPluginAggregateRequest = function'),
  parseConfig.indexOf('// (lib_baserow.c8o_aggregate, on unless false)')).replace(/^var buildPluginAggregateRequest = /, '').replace(/;\s*$/, ''))();

test('the plugin is asked the groups without the sort, with the hidden values that order them', () => {
  const plan = groupedRows.planGroupSorts([{ name: 'Units', desc: true }], ['Product'], [count, sum]);
  const request = buildPluginAggregateRequest(['Product'], [count, sum], null, false, false, null, plan.hidden);
  assert.deepEqual(JSON.parse(request.aggregations), ['c8o_first=first:id', 'c8o_order=min:order', 'c8o_a1=sum:Amount', 'c8o_s0=max:Units']);
  assert.deepEqual(request.sorts, []);
  // the source asks the plugin without its sort once planned, without hidden values when only the plugin computes the
  // aggregations (a refusal of max:<text column> would then be an error instead of the reading of the rows)
  assert.match(parseConfig, /buildPluginAggregateRequest\(groupByColumns, aggregationSpecs, keepsGroupRows \|\| plannedGroupSorts != null \? null : order_by, isModelMode, pluginRequirement != null,\n\s*keepsGroupRows \? rowOrder : null, plannedGroupSorts != null && pluginRequirement == null \? plannedGroupSorts\.hidden : null\)/);
});

const structure = [
  { name: 'Product', type: 'text' },
  { name: 'Amount', type: 'number', number_decimal_places: 2 },
  { name: 'Units', type: 'number', number_decimal_places: 0 },
];
// 3000 sales: Basic has the largest single sales, Pro the largest total
const sales = [];
for (let i = 1; i <= 3000; i++) {
  const product = i % 3 == 0 ? 'Basic' : (i % 3 == 1 ? 'Pro' : 'Max');
  const amount = product == 'Basic' ? (i <= 30 ? 9000 : 10) : (product == 'Pro' ? 100 : 50);
  sales.push({ id: i, order: String(i), Product: product, Amount: amount.toFixed(2), Units: String(product == 'Max' ? 7 : 1) });
}
const truth = {};
for (const sale of sales) {
  truth[sale.Product] ??= { count: 0, sum: 0, maxUnits: 0, first: sale.id };
  truth[sale.Product].count++;
  truth[sale.Product].sum += Number(sale.Amount);
  truth[sale.Product].maxUnits = Math.max(truth[sale.Product].maxUnits, Number(sale.Units));
}
// the groups as the plugin answers them for the whole table
const pluginGroups = (hidden) => Object.entries(truth).map(([product, t]) => ({ Product: product, count: t.count, c8o_first: t.first,
  c8o_order: String(t.first), c8o_a1: t.sum.toFixed(2), ...(hidden ? { c8o_s0: String(t.maxUnits) } : {}) }));

function compute(order, extra = {}) {
  const specs = [count, sum];
  const plan = groupedRows.planGroupSorts(groupedRows.parseSorts(order), ['Product'], specs);
  const scope = {
    base_html: '<p>', close_html: '</p>', log: { warn() {}, info() {} }, isModelMode: false, pluginAggregate: null, pluginGroups: null,
    distinctColumns: null, lean_cells: 'false', results: [], structure: plain(structure), jConfig: { columns: ['Product', 'Amount', 'Units'], hidden: [] },
    groupByColumns: ['Product'], aggregationSpecs: plain(specs), rowOrder: null, groupedSorts: plan.sorts, groupedSortPlan: plan,
    displayColumns: ['Product'], ...extra,
  };
  scope.shouldExposeColumn = (name) => scope.displayColumns == null || scope.displayColumns.indexOf(name) != -1;
  scope.include = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), scope);
  vm.createContext(scope);
  vm.runInContext(computeData, scope);
  assert.equal(scope.aggregationError ?? null, null);
  return scope;
}
const cell = (row, key) => (row[key] != null && typeof row[key] == 'object' ? row[key].value : row[key]);

test('sorted on the aggregated column: the totals of the whole table, the greatest first', () => {
  const scope = compute('-Amount', { pluginAggregate: { sorts: [] }, pluginGroups: pluginGroups(false) });
  assert.deepEqual(plain(scope.data.map((row) => cell(row, 'Product'))), ['Pro', 'Basic', 'Max']);
  for (const row of scope.data) {
    assert.equal(Number(cell(row, 'sum_Amount')), truth[cell(row, 'Product')].sum, 'every row of the table counted');
    assert.equal(Number(cell(row, 'count')), 1000);
  }
  // the first 1000 rows sorted by Amount, as the source read them before: Basic first, its total wrong
  const first1000 = sales.slice().sort((a, b) => Number(b.Amount) - Number(a.Amount)).slice(0, 1000);
  const partialBasic = first1000.filter((sale) => sale.Product == 'Basic').reduce((total, sale) => total + Number(sale.Amount), 0);
  assert.notEqual(partialBasic, truth.Basic.sum);
});

test('sorted on another column: by its greatest value in the group, never in the answer', () => {
  const scope = compute('-Units', { pluginAggregate: { sorts: [] }, pluginGroups: pluginGroups(true) });
  assert.deepEqual(plain(scope.data.map((row) => cell(row, 'Product'))), ['Max', 'Pro', 'Basic'], 'Max (7 units), then the others in the table order');
  for (const row of scope.data) {
    assert.deepEqual(plain(Object.keys(row).filter((key) => key.indexOf('c8o') != -1)), []);
    assert.doesNotMatch(JSON.stringify(row), /c8o_sort/);
  }
});

test('read without the plugin, the hidden sort keeps the groups in the order of their first row read', () => {
  const read = sales.slice().sort((a, b) => Number(b.Units) - Number(a.Units) || a.id - b.id).slice(0, 1000);
  const scope = compute('-Units', { results: plain(read) });
  assert.deepEqual(plain(scope.data.map((row) => cell(row, 'Product'))), ['Max']);
  const byAmount = compute('-Amount', { results: plain(sales.slice(0, 9)) });
  assert.deepEqual(plain(byAmount.data.map((row) => cell(row, 'Product'))), ['Basic', 'Pro', 'Max'], 'the groups read ordered by their total (Basic: 3 sales of 9000)');
});
