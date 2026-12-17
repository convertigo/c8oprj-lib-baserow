// A grouped table source that keeps a row in each group (formssource_GetTableData, js/grouped_rows.js): last:<column>
// keeps the row with the greatest value of the column (ties: the greatest id), first:<column> the smallest; the group
// row is that row, with the columns of the source and its id. previous:<column> and list:<column> (listN) give the value
// before it and the values of the group in that order, the oldest first. The groups are then ordered by the sort of
// the source on any column of the result, and a read stopped at max_search_results says so (incomplete).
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

function functionSource(code, name) {
  const start = code.indexOf(`var ${name} = function`);
  assert.ok(start >= 0, `${name} not found`);
  let depth = 0;
  for (let i = code.indexOf('{', start); i < code.length; i++) {
    if (code[i] === '{') depth++;
    if (code[i] === '}' && --depth === 0) return code.slice(start, i + 1) + ';';
  }
  throw new Error(`${name} not closed`);
}

const parseAggregationSpecs = new Function(
  functionSource(parseConfig, 'trimFieldName') + '\nvar included = [];\nvar ensureIncludedField = function (name) { included.push(name); };\n' +
  functionSource(parseConfig, 'parseAggregationSpecs') + '\nreturn function (raw) { included.length = 0; return { specs: parseAggregationSpecs(raw), included: included.slice() }; };')();

// the part of ParseConfig that takes the row aggregations out of the specs (rowOrder)
const rowOrderBlock = parseConfig.slice(parseConfig.indexOf('rowOrder = null;'), parseConfig.indexOf('if (groupByColumns != null) {\n\tdistinctColumns = null;'));
function planRows(groupBy, raw) {
  const scope = { groupByColumns: groupBy, aggregationSpecs: parseAggregationSpecs(raw).specs };
  vm.runInNewContext(rowOrderBlock, scope);
  return scope;
}
// the part of ParseConfig that orders the read of a grouped source and keeps its sort for the groups
const sortBlock = parseConfig.slice(parseConfig.indexOf('include("js/grouped_rows.js");'), parseConfig.indexOf('// (js/row_filter.js) a filter or a sort on the row id'));
function planSorts(scope) {
  scope.include = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), scope);
  vm.createContext(scope);
  vm.runInContext(sortBlock, scope);
  return scope;
}

const structure = [
  { name: 'KPI', type: 'text' },
  { name: 'Date', type: 'date', date_format: 'ISO', date_include_time: false },
  { name: 'Valeur', type: 'number', number_decimal_places: 1 },
  { name: 'Statut', type: 'single_select', select_options: [{ id: 1, value: 'Vert', color: 'green' }, { id: 2, value: 'Rouge', color: 'red' }] },
  { name: 'Commentaire', type: 'long_text' },
];
const select = (value) => ({ id: value == 'Vert' ? 1 : 2, value, color: value == 'Vert' ? 'green' : 'red' });
const rows = [
  { id: 1, order: '1', KPI: 'Disponibilité', Date: '2026-09-30', Valeur: '99.4', Statut: select('Rouge'), Commentaire: 'septembre' },
  { id: 2, order: '2', KPI: 'Tickets', Date: '2026-09-30', Valeur: '91', Statut: select('Vert'), Commentaire: 'septembre' },
  { id: 3, order: '3', KPI: 'Disponibilité', Date: '2026-11-30', Valeur: '98.6', Statut: select('Rouge'), Commentaire: 'coupure' },
  { id: 4, order: '4', KPI: 'Tickets', Date: '2026-11-30', Valeur: '86', Statut: select('Rouge'), Commentaire: 'avant recomptage' },
  { id: 5, order: '5', KPI: 'Disponibilité', Date: '2026-10-31', Valeur: '99.8', Statut: select('Vert'), Commentaire: 'octobre' },
  { id: 6, order: '6', KPI: 'Tickets', Date: '2026-11-30', Valeur: '88', Statut: select('Rouge'), Commentaire: 'correction' },
  { id: 7, order: '7', KPI: 'Tickets', Date: null, Valeur: '70', Statut: select('Rouge'), Commentaire: 'sans date' },
  { id: 8, order: '8', KPI: 'Tickets', Date: '2026-10-31', Valeur: '89', Statut: select('Vert'), Commentaire: 'octobre' },
];
const columns = ['KPI', 'Date', 'Valeur', 'Statut', 'Commentaire'];

function compute(groupBy, raw, extra = {}) {
  const plan = planRows(groupBy, raw);
  let aggregationSpecs = plan.aggregationSpecs;
  if (groupBy != null && aggregationSpecs == null) aggregationSpecs = [{ type: 'count', column: null, key: 'count' }];
  const displayColumns = plan.rowOrder != null && plan.rowOrder.keep ? [...new Set([...groupBy, ...columns])] : groupBy;
  const scope = {
    base_html: '<p>', close_html: '</p>', log: { warn() {}, info() {} }, isModelMode: false, pluginAggregate: null, pluginGroups: null,
    distinctColumns: null, lean_cells: 'false', results: rows.map((row) => JSON.parse(JSON.stringify(row))), structure: JSON.parse(JSON.stringify(structure)),
    jConfig: { columns, hidden: ['Commentaire'] }, groupByColumns: groupBy, aggregationSpecs, rowOrder: plan.rowOrder, groupedSorts: [],
    displayColumns, ...extra,
  };
  scope.shouldExposeColumn = (name) => scope.displayColumns == null || scope.displayColumns.indexOf(name) != -1;
  scope.include = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), scope);
  vm.createContext(scope);
  vm.runInContext(computeData, scope);
  return scope;
}
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const value = (cell) => plain(cell == null ? undefined : (cell.value != null && typeof cell.value == 'object' && !Array.isArray(cell.value) ? cell.value.value : cell.value));
const byKpi = (data) => Object.fromEntries(data.map((row) => [value(row.KPI), row]));

test('the types of the row aggregations: last, first, previous, list and listN from 1 to 100', () => {
  assert.deepEqual(groupedRows.rowType('last'), { type: 'last', row: 'keep', desc: true });
  assert.deepEqual(groupedRows.rowType('FIRST'), { type: 'first', row: 'keep', desc: false });
  assert.deepEqual(groupedRows.rowType('previous'), { type: 'previous', row: 'series' });
  assert.equal(groupedRows.rowType('list').limit, 12);
  assert.equal(groupedRows.rowType('list24').limit, 24);
  assert.equal(groupedRows.rowType('list0'), null);
  assert.equal(groupedRows.rowType('list101'), null);
  assert.equal(groupedRows.rowType('sum'), null);
});

test('the order of the rows of a group: the greatest value first for last, the greatest id on equal values, empty values after', () => {
  const series = groupedRows.series(3);
  const offer = (key, id) => groupedRows.offer(series, { key: groupedRows.orderKey(key, 'date'), id }, true);
  assert.equal(offer('2026-09-30', 1), true);
  assert.equal(offer('2026-11-30', 4), true);
  assert.equal(offer('2026-11-30', 6), true, 'same date, created later');
  assert.equal(offer(null, 7), false, 'an empty date never wins over a date');
  assert.equal(offer('2026-11-30T08:00:00Z', 2), true, 'a time of the same day is later than the day alone');
  assert.deepEqual(series.entries.map((entry) => entry.id), [2, 6, 4]);
  const first = groupedRows.series(2);
  for (const [key, id] of [['3', 5], ['1', 9], ['1', 2], [null, 1]]) groupedRows.offer(first, { key: groupedRows.orderKey(key, 'number'), id }, false);
  assert.deepEqual(first.entries.map((entry) => entry.id), [2, 9], 'first: the smallest value, then the smallest id');
  assert.equal(groupedRows.orderKey({ id: 1, value: '12,5' }, 'number'), 12.5);
  assert.equal(groupedRows.orderKey('abc', 'number'), null);
  assert.equal(groupedRows.orderKey('2026-11-30T10:00:00+01:00', 'date'), '2026-11-30T09:00:00.000000000Z');
});

test('the kind of order of a column: dates and numbers, formulas by their result type', () => {
  assert.equal(groupedRows.orderKind({ type: 'created_on' }), 'date');
  assert.equal(groupedRows.orderKind({ type: 'formula', formula_type: 'date' }), 'date');
  assert.equal(groupedRows.orderKind({ type: 'autonumber' }), 'number');
  assert.equal(groupedRows.orderKind({ type: 'rollup', formula_type: 'number' }), 'number');
  assert.equal(groupedRows.orderKind({ type: 'single_select' }), null);
  assert.equal(groupedRows.orderKind({ type: 'lookup', formula_type: 'array' }), null);
});

test('forms_tableAggregations reads last:, first:, previous:, list: and listN:, their keys and one kept row', () => {
  const { specs, included } = parseAggregationSpecs('last:Date,count=Mesures,previous:Valeur=Précédente,list24:Valeur,list:Valeur,first:Date,list0:Valeur');
  assert.deepEqual(specs.map((spec) => [spec.type, spec.column, spec.key, spec.row, spec.desc, spec.limit, spec.label]), [
    ['last', 'Date', null, 'keep', true, undefined, ''],
    ['count', null, 'count', undefined, undefined, undefined, 'Mesures'],
    ['previous', 'Valeur', 'previous_Valeur', 'series', undefined, undefined, 'Précédente'],
    ['list', 'Valeur', 'list_Valeur', 'series', undefined, 24, ''],
  ]);
  assert.deepEqual(included, ['Date', 'Valeur', 'Valeur'], 'the columns are read (list24 and list on the same column: one list)');
  assert.ok(!parseAggregationSpecs('last:id').included.includes('id'), 'id is no field to include');
});

test('the row order of a grouped source, its size, and no row aggregation without Group by', () => {
  const kept = planRows(['KPI'], 'last:Date,previous:Valeur,list6:Valeur,sum:Valeur');
  assert.deepEqual(JSON.parse(JSON.stringify(kept.rowOrder)), { type: 'last', column: 'Date', desc: true, keep: true, size: 6 });
  assert.deepEqual(kept.aggregationSpecs.map((spec) => spec.key), ['previous_Valeur', 'list_Valeur', 'sum_Valeur']);
  const alone = planRows(['KPI'], 'last:Date');
  assert.equal(alone.aggregationSpecs, null, 'count is then added by default');
  const series = planRows(['KPI'], 'previous:Valeur');
  assert.deepEqual(JSON.parse(JSON.stringify(series.rowOrder)), { type: 'last', column: 'id', desc: true, keep: false, size: 2 });
  const ungrouped = planRows(null, 'last:Date,sum:Valeur');
  assert.equal(ungrouped.rowOrder, null);
  assert.deepEqual(ungrouped.aggregationSpecs.map((spec) => spec.key), ['sum_Valeur']);
});

test('last: keeps the latest row of each group with every column of the source and its id', () => {
  const scope = compute(['KPI'], 'last:Date,count,avg:Valeur,previous:Valeur,list:Valeur');
  assert.equal(scope.aggregationError, null);
  const kpis = byKpi(scope.data);
  assert.deepEqual(Object.keys(kpis).sort(), ['Disponibilité', 'Tickets']);
  const tickets = kpis.Tickets;
  assert.equal(value(tickets.id), 6, 'the same date as row 4, created later');
  assert.equal(value(tickets.Commentaire), 'correction');
  assert.equal(tickets.Commentaire.hidden, true, 'a hidden column stays hidden');
  assert.equal(value(tickets.Statut), 'Rouge');
  assert.equal(value(tickets.count), 5, 'count, avg: on every row of the group');
  assert.equal(value(tickets.avg_Valeur), 84.8);
  assert.equal(value(tickets.previous_Valeur), '86', 'the row before the kept one: row 4, its cell as the row shows it');
  assert.equal(tickets.previous_Valeur.cType, 'number');
  assert.deepEqual(value(tickets.list_Valeur), [70, 91, 89, 86, 88], 'the oldest first, the empty date before the dates');
  assert.equal(tickets.list_Valeur.cType, 'array');
  assert.equal(tickets.list_Valeur.sortHide, true);
  const dispo = kpis['Disponibilité'];
  assert.equal(value(dispo.id), 3);
  assert.equal(value(dispo.previous_Valeur), '99.8');
  assert.deepEqual(value(dispo.list_Valeur), [99.4, 99.8, 98.6]);
  assert.deepEqual(Object.keys(dispo).slice(0, 7), ['id', 'order', 'KPI', 'Date', 'Valeur', 'Statut', 'Commentaire']);
});

test('first: keeps the earliest row, list: the first rows in ascending order', () => {
  const kpis = byKpi(compute(['KPI'], 'first:Date,list2:Valeur,previous:Valeur').data);
  assert.equal(value(kpis.Tickets.id), 2);
  assert.deepEqual(value(kpis.Tickets.list_Valeur), [91, 89]);
  assert.equal(value(kpis.Tickets.previous_Valeur), '89', 'the row after the first one');
  assert.equal(value(kpis['Disponibilité'].id), 1);
});

test('previous: and list: without last: follow the order of creation, the group row stays the group', () => {
  const kpis = byKpi(compute(['KPI'], 'previous:Valeur,list3:Valeur').data);
  assert.deepEqual(Object.keys(kpis.Tickets).filter((key) => !['id', 'order'].includes(key)), ['KPI', 'count', 'previous_Valeur', 'list_Valeur']);
  assert.equal(value(kpis.Tickets.previous_Valeur), '70', 'id 7 comes before id 8');
  assert.deepEqual(value(kpis.Tickets.list_Valeur), [88, 70, 89]);
});

test('the groups are ordered by the sort of the source, on a computed column too', () => {
  const sorted = compute(['KPI'], 'last:Date,count', { groupedSorts: [{ name: 'count', desc: true }] });
  assert.deepEqual(plain(sorted.data.map((row) => value(row.KPI))), ['Tickets', 'Disponibilité']);
  const byDate = compute(['KPI'], 'last:Date', { groupedSorts: [{ name: 'Valeur', desc: false }] });
  assert.deepEqual(plain(byDate.data.map((row) => value(row.Valeur))), ['88', '98.6'], 'by the value of the kept rows');
  const rowsToSort = [{ n: { value: '10' } }, { n: { value: null } }, { n: { value: '9' } }, { n: { value: '10' }, tie: 1 }];
  assert.deepEqual(groupedRows.sortRows(rowsToSort, [{ name: 'n', desc: false }], () => 'number').map((row) => row.n.value + (row.tie ? '*' : '')),
    ['null', '9', '10', '10*'], 'empty first in ascending order, equal rows in their order');
  assert.deepEqual(groupedRows.sortRows(rowsToSort, [{ name: 'n', desc: true }], () => 'number').map((row) => row.n.value), ['10', '10', '9', null]);
});

test('a kept row needs a date, a number or id: another column is an error of the source', () => {
  assert.match(compute(['KPI'], 'last:Statut').aggregationError, /ordered by a date, a number or id: the column 'Statut' of last: is of type 'single_select'/);
  assert.match(compute(['KPI'], 'last:Absente').aggregationError, /The column 'Absente' of last: was not found/);
  assert.equal(value(byKpi(compute(['KPI'], 'last:id').data).Tickets.id), 8);
});

test('the read of a source that keeps a row is ordered by its column, the source sort goes to the groups', () => {
  const kept = planSorts({ groupByColumns: ['KPI'], isModelMode: false, rowOrder: { column: 'Date', desc: true, keep: true },
    aggregationSpecs: [{ key: 'count' }], order_by: JSON.stringify({ sorts: [{ name: 'KPI', order: 'asc' }] }) });
  assert.deepEqual(JSON.parse(kept.order_by), { sorts: [{ name: 'Date', order: 'desc' }] });
  assert.deepEqual(JSON.parse(JSON.stringify(kept.groupedSorts)), [{ name: 'KPI', desc: false }]);
  const byId = planSorts({ groupByColumns: ['KPI'], isModelMode: false, rowOrder: { column: 'id', desc: true, keep: true }, aggregationSpecs: null, order_by: null });
  assert.equal(byId.order_by, null, 'Baserow cannot order by id');
  // a grouped source without kept row: a sort on a computed column leaves Baserow and orders the groups
  const computed = planSorts({ groupByColumns: ['KPI'], isModelMode: false, rowOrder: null, aggregationSpecs: [{ key: 'sum_Valeur' }],
    order_by: JSON.stringify({ sorts: [{ name: 'sum_Valeur', order: 'desc' }, { name: 'KPI', order: 'asc' }] }) });
  assert.deepEqual(JSON.parse(computed.order_by), { sorts: [{ name: 'KPI', order: 'asc' }] });
  assert.equal(computed.groupedSorts.length, 2);
  const plain = planSorts({ groupByColumns: ['KPI'], isModelMode: false, rowOrder: null, aggregationSpecs: [{ key: 'count' }],
    order_by: JSON.stringify({ sorts: [{ name: 'KPI', order: 'asc' }] }) });
  assert.equal(plain.groupedSorts.length, 0, 'a sort on table columns only stays with Baserow, as before');
});

test('a source that keeps rows is computed by ComputeData and says when its read stopped early', () => {
  const nativeOrJs = stepProperty(yaml, 'NativeOrJs', 'expression');
  const decide = (extra) => {
    const scope = { indexNamedColumns: false, isModelMode: false, pluginGroups: null, pluginRequiredError: null, results: [{ id: 1 }, { id: 2 }],
      streamRows: false, groupByColumns: ['KPI'], distinctColumns: null, rowFilter: { active: false }, total_count: 2, rowOrder: null, groupedSorts: [], ...extra };
    vm.runInNewContext(nativeOrJs.replace(/\$\{lib_baserow\.[a-z_]+=([a-z]+)\}/g, '$1'), scope);
    return scope;
  };
  assert.equal(decide({}).nativeSteps, true);
  assert.equal(decide({ rowOrder: { column: 'Date' } }).nativeSteps, false);
  assert.equal(decide({ groupedSorts: [{ name: 'count' }] }).nativeSteps, false);
  assert.equal(decide({}).groupedReadIncomplete, false);
  const stopped = decide({ total_count: 5000 });
  assert.equal(stopped.groupedReadIncomplete, true);
  assert.equal(stopped.groupedRowsRead, 2);
  assert.equal(decide({ total_count: 5000, pluginGroups: [] }).groupedReadIncomplete, false, 'the plugin reads the whole table');
  assert.equal(decide({ total_count: 5000, groupByColumns: null }).groupedReadIncomplete, false, 'a grid reads its pages');
  const after = (header) => yaml.indexOf('\n↓', yaml.indexOf(`↓${header} [`) + 1) + 1;
  const flag = yaml.slice(yaml.indexOf('↓IfGroupedIncomplete ['), after('IfGroupedIncomplete'));
  assert.match(flag, /condition: groupedReadIncomplete === true/);
  assert.ok(yaml.indexOf('↓IfGroupedIncomplete [') > yaml.indexOf('↓IfRowFilterIncomplete ['));
  assert.match(yaml.slice(yaml.indexOf('↓IfGroupedIncomplete ['), yaml.indexOf('↓SortSources [')), /→→: groupedRowsRead/);
});

// the c8oforms plugin (0.4.0): c8o_kept=last_row:<column> gives the kept row of each group as the rows endpoint writes
// it, previous:/listN: the values of the column, the nearest row first
const buildPluginAggregateRequest = new Function('return ' + parseConfig.slice(parseConfig.indexOf('var buildPluginAggregateRequest = function'),
  parseConfig.indexOf('// (lib_baserow.c8o_aggregate, on unless false)')).replace(/^var buildPluginAggregateRequest = /, '').replace(/;\s*$/, ''))();

test('the plugin is asked the kept row and the values of each group, the groups sorted by the library', () => {
  const plan = planRows(['KPI'], 'last:Date,count,avg:Valeur,previous:Valeur,list6:Valeur');
  const request = buildPluginAggregateRequest(['KPI'], plan.aggregationSpecs, null, false, false, plan.rowOrder);
  assert.deepEqual(JSON.parse(request.aggregations), ['c8o_first=first:id', 'c8o_order=min:order', 'c8o_kept=last_row:Date',
    'c8o_a1=avg:Valeur', 'c8o_a2=previous:Valeur', 'c8o_a3=list6:Valeur']);
  assert.deepEqual(request.sorts, []);
  const first = planRows(['KPI'], 'first:Date');
  assert.match(JSON.parse(buildPluginAggregateRequest(['KPI'], first.aggregationSpecs || [{ type: 'count', key: 'count' }], null, false, false, first.rowOrder).aggregations).join(), /c8o_kept=first_row:Date/);
  const series = planRows(['KPI'], 'previous:Valeur');
  assert.doesNotMatch(JSON.parse(buildPluginAggregateRequest(['KPI'], series.aggregationSpecs, null, false, false, series.rowOrder).aggregations).join(), /c8o_kept/,
    'previous: alone: the plugin orders by id too');
  assert.match(parseConfig, /buildPluginAggregateRequest\(groupByColumns, aggregationSpecs, keepsGroupRows \|\| plannedGroupSorts != null \? null : order_by, isModelMode, pluginRequirement != null,\n\s*keepsGroupRows \? rowOrder : null, /);
  // a plugin older than 0.4.0 refuses them: remembered for 5 minutes, the rows are read
  const read = stepProperty(yaml, 'ParseRawFirstPage', 'expression');
  assert.match(read, /rowsAbsent: \/Unknown aggregation \.\(last_row\|first_row\|previous\|list\[0-9\]\*\)\.\/\.test\(errorReason\)/);
  assert.match(read, /pluginRowsAbsentKeep\.put\(pluginBaserowUrl, java\.lang\.Long\.valueOf\(java\.lang\.System\.currentTimeMillis\(\) \+ 300000\)\);/);
  assert.match(parseConfig, /if \(keepsGroupRows && pluginRowsAbsentUntil != null && java\.lang\.System\.currentTimeMillis\(\) < Number\(pluginRowsAbsentUntil\)\) \{\n\tpluginKnownAbsent = true;/);
});

test('the groups of the plugin give the same rows as the rows read without it', () => {
  const raw = 'last:Date,count,avg:Valeur,previous:Valeur,list:Valeur';
  const plan = planRows(['KPI'], raw);
  const ordered = (list) => list.slice().sort((a, b) => (a.Date == null) - (b.Date == null) || String(b.Date).localeCompare(String(a.Date)) || b.id - a.id);
  const groups = [...new Set(rows.map((row) => row.KPI))].map((kpi) => {
    const members = ordered(rows.filter((row) => row.KPI == kpi));
    const values = members.map((row) => row.Valeur);
    return { KPI: kpi, count: members.length, c8o_first: Math.min(...members.map((row) => row.id)), c8o_order: String(Math.min(...members.map((row) => row.id))),
      c8o_kept: JSON.parse(JSON.stringify(members[0])), c8o_a1: values.reduce((sum, v) => sum + Number(v), 0) / values.length,
      c8o_a2: members.length > 1 ? members[1].Valeur : null, c8o_a3: values.slice(0, 12) };
  });
  const viaPlugin = byKpi(compute(['KPI'], raw, { pluginAggregate: { sorts: [] }, pluginGroups: groups }).data);
  const viaRows = byKpi(compute(['KPI'], raw).data);
  for (const kpi of ['Tickets', 'Disponibilité']) {
    for (const key of ['id', 'KPI', 'Date', 'Valeur', 'Statut', 'Commentaire', 'count', 'avg_Valeur', 'previous_Valeur', 'list_Valeur']) {
      assert.deepEqual(value(viaPlugin[kpi][key]), value(viaRows[kpi][key]), `${kpi} ${key}`);
    }
    assert.equal(viaPlugin[kpi].previous_Valeur.displayValue, viaRows[kpi].previous_Valeur.displayValue);
    assert.deepEqual(Object.keys(viaPlugin[kpi]), Object.keys(viaRows[kpi]));
  }
});

test('lean cells: previous: takes the options of its column, list: keeps its values', () => {
  const scope = compute(['KPI'], 'last:Date,previous:Valeur,previous:Date,list:Valeur', { lean_cells: 'true' });
  assert.equal(scope.aggregationError, null);
  const tickets = byKpi(scope.data).Tickets;
  assert.equal(value(tickets.previous_Valeur), '86');
  assert.deepEqual(plain(scope.leanFields.previous_Valeur), plain(scope.leanFields.Valeur), 'the options of Valeur');
  assert.ok(scope.leanFields.previous_Date != null, 'a date keeps its format');
  assert.deepEqual(value(tickets.list_Valeur), [70, 91, 89, 86, 88]);
});
