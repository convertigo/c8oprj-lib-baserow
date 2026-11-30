// formssource_GetSelectData, rowColumns (convertigo/C8oForms#1909): each option of a select, a radio or a checkbox may carry
// the row it comes from, { <Column>: value as Baserow gives it }, for the columns the source lists in rowColumns, and the
// answer gives the options of those columns (fields), with which the viewer shows each cell as a grid of lean cells does.
// Only columns of the source (columns), read with the others; nothing more without rowColumns, nor for a source that names
// no column (it reads every field), nor in model mode.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readSequence, readProjectFile, stepProperty } = require('./read-yaml-steps.cjs');

const yaml = readSequence('formssource_GetSelectData');
const parse = stepProperty(yaml, 'ParseConfig', 'expression');
const compute = stepProperty(yaml, 'computeValue', 'expression');

// ParseConfig run as the engine runs it, the includes read from the project and the published scope left out (an owner)
function parseConfig(config, extra = {}) {
  const sandbox = {
    forms_config: JSON.stringify(config),
    forms_Filter: null,
    forms_tableSort: null,
    forms_tableDistinct: null,
    forms_filter: null,
    model: null,
    max_search_results: '1000',
    published_scope_filter: null,
    log: { warn() {}, info() {}, debug() {} },
    context: { getAuthenticatedUser: () => config.source_owner || 'owner@example.com' },
    ...extra
  };
  sandbox.include = (file) => vm.runInContext(readProjectFile(file), sandbox);
  vm.createContext(sandbox);
  vm.runInContext(parse, sandbox);
  return sandbox;
}

// computeValue on the rows read (res), with the variables ParseConfig left
function computeOptions(parsed, rows, structure) {
  const sandbox = {
    res: rows,
    structure,
    jConfig: parsed.jConfig,
    displayValue: parsed.displayValue,
    value: parsed.value,
    displayColumns: parsed.displayColumns,
    displaySeparator: parsed.displaySeparator,
    rowColumns: parsed.rowColumns,
    distinctColumns: parsed.distinctColumns,
    model: parsed.model,
    log: { warn() {}, info() {}, debug() {} }
  };
  sandbox.include = (file) => vm.runInContext(readProjectFile(file), sandbox);
  vm.createContext(sandbox);
  // the engine compiles the symbols of a step before it runs it (their default values here)
  vm.runInContext(compute.replace(/\$\{[A-Za-z_.]+=([^}]*)\}/g, '$1'), sandbox);
  const options = JSON.parse(JSON.stringify(sandbox.res));
  Object.defineProperty(options, 'fields', { value: sandbox.rowFields == null ? null : JSON.parse(JSON.stringify(sandbox.rowFields)) });
  return options;
}

const structure = [
  { name: 'Name', type: 'text' },
  { name: 'id', type: 'autonumber' },
  { name: 'Email', type: 'email' },
  { name: 'Country', type: 'single_select' },
  { name: 'Since', type: 'date', date_format: 'EU', date_include_time: false },
  { name: 'Salary', type: 'number', number_decimal_places: 0 }
];
const rows = [
  { id: 1, order: '1.0', Name: 'Martin', Email: 'martin@example.com', Country: { id: 7, value: 'France', color: 'blue' }, Salary: '5000' },
  { id: 2, order: '2.0', Name: 'Ana', Email: null, Country: null, Salary: '4000' }
];
const config = { table_id: 'W~>B~>Customers', table_id_int: 42, columns: ['Name', 'id', 'Email', 'Country'], displayValue: 'Name', value: 'id', rowColumns: ['Email', 'Country'], source_owner: 'owner@example.com' };

test('the columns of rowColumns are read with the others, only columns of the source, each once, 50 at most', () => {
  const parsed = parseConfig(config);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed.rowColumns)), ['Email', 'Country']);
  assert.deepEqual(parsed.include_fields.split(','), ['Name', 'id', 'Email', 'Country']);
  // a column the source does not list is never read for the row (Salary), nor an empty or a non-text entry
  const outside = parseConfig({ ...config, rowColumns: ['Salary', ' Email ', 'Email', '', null, { a: 1 }, ['Country']] });
  assert.deepEqual(JSON.parse(JSON.stringify(outside.rowColumns)), ['Email']);
  assert.equal(outside.include_fields.split(',').includes('Salary'), false);
  // a source that names no column reads every field: no row
  assert.deepEqual(JSON.parse(JSON.stringify(parseConfig({ ...config, columns: [] }).rowColumns)), []);
  assert.deepEqual(JSON.parse(JSON.stringify(parseConfig({ ...config, rowColumns: 'Email,Country' }).rowColumns)), [], 'a list only');
  const many = Array.from({ length: 60 }, (_, i) => 'c' + i);
  assert.equal(parseConfig({ ...config, columns: ['Name', 'id'].concat(many), rowColumns: many }).rowColumns.length, 50);
});

test('without rowColumns the options and the fields read are as before', () => {
  const { rowColumns, ...before } = config;
  const parsed = parseConfig(before);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed.rowColumns)), []);
  assert.deepEqual(parsed.include_fields.split(','), ['Name', 'id']);
  const options = computeOptions(parsed, rows.map((row) => ({ ...row })), structure);
  assert.deepEqual(options.map((option) => Object.keys(option).sort()), [['displayValue', 'type', 'value'], ['displayValue', 'type', 'value']]);
  assert.deepEqual(options.map((option) => option.value), [1, 2]);
  assert.equal(options.fields, null, 'no fields in the answer');
});

test('each option carries its row as Baserow gives its values, and the answer the options of those columns', () => {
  const parsed = parseConfig({ ...config, columns: [...config.columns, 'Since'], rowColumns: ['Email', 'Country', 'Since'] });
  const options = computeOptions(parsed, rows.map((row, index) => ({ ...row, Since: index == 0 ? '2024-03-01' : null })), structure);
  assert.equal(options.length, 2);
  assert.deepEqual(Object.keys(options[0]).sort(), ['displayValue', 'row', 'type', 'value']);
  assert.equal(options[0].value, 1);
  assert.deepEqual(options[0].row, { Email: 'martin@example.com', Country: { id: 7, value: 'France', color: 'blue' }, Since: '2024-03-01' },
    'only the columns of rowColumns (no Name, id, Salary), each value as Baserow gives it');
  assert.deepEqual(options[1].row, { Email: null, Country: null, Since: null }, 'an empty cell is null');
  assert.deepEqual(options.fields, {
    Email: { type: 'email', resolvedType: 'email' },
    Country: { type: 'single_select', resolvedType: 'single_select' },
    Since: { type: 'date', resolvedType: 'date', date_format: 'EU', date_include_time: 'false', timezone: 'UTC' }
  }, 'the options of the columns of the row, as formssource_GetTableData gives them with lean_cells');
  assert.equal(JSON.stringify(options).includes('5000'), false, 'a column outside rowColumns never reaches the answer');
});

test('model mode (the editor reads the structure) gives no row', () => {
  const parsed = parseConfig(config, { model: 'true' });
  parsed.model = 'true';
  const options = computeOptions(parsed, rows.map((row) => ({ ...row })), structure);
  assert.equal(options.some((option) => 'row' in option), false);
  assert.equal(options.fields, null);
});

test('the source keeps its published scope: rowColumns only adds fields of columns to include_fields', () => {
  assert.match(parse, /filterExpression = bindPublishedReadScope\(published_scope_filter, forms_Filter,\n\s+displayValue, forms_filter, publishedScopeRequired\);/);
  assert.match(parse, /if \(column != "" && named\.indexOf\(column\) != -1 && columns\.indexOf\(column\) == -1\) \{/);
  assert.match(compute, /if \(rowColumns\.length > 0 && model != "true"\) \{\n\s+option\.row = rowOf\(x\);/);
  // the options of the columns go out as fields, only when the options carry a row
  assert.match(yaml, /↓rowFieldsIf \[steps\.IfStep-\d+\]: \n  comment: [^\n]+\n  condition: typeof rowFields != "undefined" && rowFields != null\n  ↓fields \[steps\.JsonToXmlStep-\d+\]: /);
});
