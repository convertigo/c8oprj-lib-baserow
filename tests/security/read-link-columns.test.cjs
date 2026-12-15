// link_columns (#link-columns, C8Oforms 2.4 tester feedback M7; formssource_GetTableData, js/link_columns.js): a list shows
// columns of the linked table of a link column, as columns "<link> › <column>", without changing the schema. Each column is
// added to the structure as a lookup of the column of the linked table (read only, marked c8o_link_column), each row gets
// [{id, value}] per linked row, read with the account of the source on a linked table of link_row_table_id only (the tables
// the owner of the source signed), page after page until every link is found. Such a column is never sent to Baserow: its
// link column is read instead, and it can be neither filtered nor sorted.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readSequence, readProjectFile, stepProperty } = require('./read-yaml-steps.cjs');

const linkColumns = require('../../js/link_columns.js');
const yaml = readSequence('formssource_GetTableData');
const plain = (value) => JSON.parse(JSON.stringify(value));
const SEP = ' › ';

// Livres: a title and a link to Boites (88)
const structure = [
  { id: 1, name: 'Titre', type: 'text', primary: true },
  { id: 2, name: 'Boite', type: 'link_row', link_row_table_id: 88 },
  { id: 3, name: 'Autre', type: 'link_row', link_row_table_id: 99 },
];
// Boites: their fields
const boxFields = [
  { id: 20, name: 'Nom', type: 'text', primary: true },
  { id: 21, name: 'Adresse', type: 'long_text' },
  { id: 22, name: 'Latitude', type: 'number', number_decimal_places: 6, number_negative: true },
  { id: 23, name: 'Etat', type: 'single_select', select_options: [{ id: 5, value: 'Ouverte', color: 'green' }] },
  { id: 24, name: 'Photo', type: 'file' },
  { id: 25, name: 'Pose', type: 'date', date_format: 'EU', date_include_time: false },
  { id: 26, name: 'Livres', type: 'link_row', link_row_table_id: 77 },
];
const boxes = [
  { id: 1, Nom: 'Boîte Paris', Adresse: '1 rue de Rivoli', Latitude: '48.856600', Etat: { id: 5, value: 'Ouverte', color: 'green' }, Pose: '2024-03-01' },
  { id: 2, Nom: 'Boîte Lyon', Adresse: '2 place Bellecour', Latitude: '45.757800', Etat: null, Pose: null },
];
const books = () => [
  { id: 10, Titre: 'Candide', Boite: [{ id: 2, value: 'Boîte Lyon' }], Autre: [] },
  { id: 11, Titre: 'Nadja', Boite: [{ id: 1, value: 'Boîte Paris' }, { id: 2, value: 'Boîte Lyon' }], Autre: [] },
  { id: 12, Titre: 'Sans boîte', Boite: [], Autre: [] },
];
// Boites as Baserow pages it ({results, next}), the columns asked only; reads: the requests made
function boxPages(reads, rows = boxes, size = null) {
  return (tableId, columns, page, pageSize) => {
    reads.push({ tableId, columns, page, size: pageSize });
    const step = size ?? pageSize;
    const results = rows.slice((page - 1) * step, page * step).map((row) => {
      const out = { id: row.id };
      columns.forEach((column) => { out[column] = row[column]; });
      return out;
    });
    return { results, next: page * step < rows.length ? `page=${page + 1}` : null };
  };
}

test('the case of the books of a box: the address and the position of the box, as columns of the list', () => {
  const entries = linkColumns.plan([{ link: 'Boite', column: 'Adresse' }, { link: 'Boite', column: 'Latitude' }], structure, [88]);
  assert.deepEqual(plain(entries), [
    { name: `Boite${SEP}Adresse`, link: 'Boite', column: 'Adresse', tableId: '88' },
    { name: `Boite${SEP}Latitude`, link: 'Boite', column: 'Latitude', tableId: '88' },
  ]);
  const fieldReads = [];
  const described = linkColumns.fields(entries, (tableId) => { fieldReads.push(tableId); return boxFields; });
  assert.deepEqual(fieldReads, ['88'], 'the fields of a linked table read once');
  assert.deepEqual(plain(described.fields), [
    { name: `Boite${SEP}Adresse`, type: 'lookup', formula_type: 'array', array_formula_type: 'text', read_only: true, c8o_link_column: 'true',
      through_field_name: 'Boite', target_field_name: 'Adresse' },
    { name: `Boite${SEP}Latitude`, type: 'lookup', formula_type: 'array', array_formula_type: 'number', read_only: true, c8o_link_column: 'true',
      through_field_name: 'Boite', target_field_name: 'Latitude', number_decimal_places: 6, number_negative: true },
  ]);
  const rows = books();
  const reads = [];
  const summary = linkColumns.apply(rows, described.entries, boxPages(reads), 2000);
  assert.deepEqual(plain(reads), [{ tableId: '88', columns: ['Adresse', 'Latitude'], page: 1, size: 200 }], 'one read of the columns shown');
  assert.deepEqual(plain(rows[0][`Boite${SEP}Adresse`]), [{ id: 2, value: '2 place Bellecour' }]);
  assert.deepEqual(plain(rows[1][`Boite${SEP}Latitude`]), [{ id: 1, value: '48.856600' }, { id: 2, value: '45.757800' }], 'one item per linked row, in their order');
  assert.deepEqual(plain(rows[2][`Boite${SEP}Adresse`]), [], 'no linked row: an empty cell');
  assert.deepEqual(summary, { links: 6, found: 6 });
  // the link column itself keeps its value
  assert.deepEqual(plain(rows[0].Boite), [{ id: 2, value: 'Boîte Lyon' }]);
});

test('a select, a date keep the options of their column; a file, a link cannot be shown this way', () => {
  const entries = linkColumns.plan(['Etat', 'Pose', 'Photo', 'Livres'].map((column) => ({ link: 'Boite', column })), structure, [88]);
  const described = linkColumns.fields(entries, () => boxFields);
  assert.deepEqual(described.fields.map((field) => [field.target_field_name, field.array_formula_type]), [['Etat', 'single_select'], ['Pose', 'date']]);
  assert.deepEqual(plain(described.fields[0].select_options), boxFields[3].select_options);
  assert.equal(described.fields[1].date_format, 'EU');
  const rows = books();
  linkColumns.apply(rows, described.entries, boxPages([]), 2000);
  assert.deepEqual(plain(rows[1][`Boite${SEP}Etat`]), [{ id: 1, value: { id: 5, value: 'Ouverte', color: 'green' } }, { id: 2, value: null }]);
  assert.equal(linkColumns.kindOf({ type: 'formula', formula_type: 'number' }), 'number');
  assert.equal(linkColumns.kindOf({ type: 'formula', formula_type: 'array' }), '');
  assert.equal(linkColumns.kindOf({ type: 'multiple_select' }), '');
});

test('only a link column of the table, on a linked table the owner signed: anything else adds nothing, reads nothing', () => {
  const plan = (linkColumnsConfig, allowed = [88, 99]) => plain(linkColumns.plan(linkColumnsConfig, structure, allowed));
  assert.deepEqual(plan([{ link: 'Boite', column: 'Adresse' }], [99]), [], 'a linked table not signed');
  assert.deepEqual(plan([{ link: 'Titre', column: 'Adresse' }]), [], 'not a link column');
  assert.deepEqual(plan([{ link: 'Absente', column: 'Adresse' }]), [], 'no such column');
  assert.deepEqual(plan([{ link: 'Boite' }, { column: 'Adresse' }, 'Boite', null, { link: '', column: 'x' }, { link: 'Boite', column: 'x'.repeat(256) }]), [], 'malformed');
  assert.deepEqual(plan({ link: 'Boite', column: 'Adresse' }).length, 1, 'one entry as an object');
  assert.deepEqual(plan([{ link: 'Boite', column: 'Adresse' }, { link: 'Boite', column: 'Adresse' }]).length, 1, 'once');
  assert.equal(plan(Array.from({ length: 30 }, (_, i) => ({ link: 'Boite', column: `C${i}` }))).length, 20, '20 columns at most');
  // a column of the table that has that very name stays the column of the table
  const named = [...structure, { id: 9, name: `Boite${SEP}Adresse`, type: 'text' }];
  assert.deepEqual(plain(linkColumns.plan([{ link: 'Boite', column: 'Adresse' }], named, [88])), []);
  // a column the linked table does not have, fields that cannot be read: no column
  const entries = linkColumns.plan([{ link: 'Boite', column: 'Absente' }, { link: 'Boite', column: 'Adresse' }], structure, [88]);
  assert.deepEqual(linkColumns.fields(entries, () => boxFields).fields.map((field) => field.target_field_name), ['Adresse']);
  assert.deepEqual(linkColumns.fields(entries, () => null).fields, []);
  assert.deepEqual(linkColumns.fields(entries, () => { throw new Error('401'); }).fields, []);
  // the names, whatever their check (never sent to Baserow)
  assert.deepEqual(linkColumns.names([{ link: 'Boite', column: 'Adresse' }, { link: 'x' }]), { [`Boite${SEP}Adresse`]: 'Boite' });
});

test('the linked rows read page after page until every link is found, never more than maxRows; an error leaves the cells empty', () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, Adresse: `Adresse ${i + 1}` }));
  const entries = linkColumns.plan([{ link: 'Boite', column: 'Adresse' }], structure, [88]);
  const rows = [{ id: 1, Boite: [{ id: 3 }] }, { id: 2, Boite: [{ id: 450 }] }];
  const reads = [];
  linkColumns.apply(rows, entries, boxPages(reads, many), 2000);
  assert.deepEqual(reads.map((read) => read.page), [1, 2, 3], 'until the last link is found');
  assert.deepEqual(plain(rows[1][`Boite${SEP}Adresse`]), [{ id: 450, value: 'Adresse 450' }]);
  const capped = [{ id: 1, Boite: [{ id: 450 }] }];
  const cappedReads = [];
  linkColumns.apply(capped, entries, boxPages(cappedReads, many), 200);
  assert.equal(cappedReads.length, 1, 'maxRows rows at most');
  assert.deepEqual(plain(capped[0][`Boite${SEP}Adresse`]), [], 'a row not found: no item');
  const failed = [{ id: 1, Boite: [{ id: 1 }] }];
  linkColumns.apply(failed, entries, () => ({ error: 'ERROR_TABLE_DOES_NOT_EXIST', detail: 'x' }), 2000);
  assert.deepEqual(plain(failed[0][`Boite${SEP}Adresse`]), []);
  // no link at all: nothing read
  const none = [];
  linkColumns.apply([{ id: 1, Boite: [] }], entries, boxPages(none), 2000);
  assert.deepEqual(none, []);
  assert.equal(linkColumns.fieldList(['Nom', 'Nom, prénom']), 'Nom,"Nom, prénom"');
});

test('formssource_GetTableData: the names are never sent to Baserow, the columns are added after the pages, before the cells', () => {
  const parse = stepProperty(yaml, 'ParseConfig', 'expression');
  assert.match(parse, /linkColumnNames = baserowLinkColumns\.names\(jConfig\.link_columns\);\nhasLinkColumns = Object\.keys\(linkColumnNames\)\.length > 0;/);
  // a name of link_columns, asked as a column, a filter or a sort, reads its link column instead
  assert.match(parse, /var addIncludeField = function\(currentField\) \{\n\tcurrentField = trimFieldName\(currentField\);\n\tif \(Object\.prototype\.hasOwnProperty\.call\(linkColumnNames, currentField\)\) \{\n\t\tcurrentField = trimFieldName\(linkColumnNames\[currentField\]\);/);
  const include = new Function('jConfig', `${readProjectFile('js/link_columns.js')}\nvar linkColumnNames = baserowLinkColumns.names(jConfig.link_columns);\n` +
    'var trimFieldName = function (value) { return value == null ? "" : ("" + value).trim(); };\nvar includeFieldNames = [];\nvar includeFieldsMap = {};\n' +
    parse.slice(parse.indexOf('var addIncludeField = function'), parse.indexOf('var buildIncludeFields')) +
    '\naddIncludeField("Titre"); addIncludeField("Boite \\u203a Adresse"); addIncludeField("Boite"); return includeFieldNames;');
  assert.deepEqual(include({ link_columns: [{ link: 'Boite', column: 'Adresse' }] }), ['Titre', 'Boite']);
  assert.match(stepProperty(yaml, 'DecideStream', 'expression'), /streamRows = streamEligible && !hasLinkDisplay && !hasLinkColumns && /);
  const at = (header) => yaml.indexOf(`↓${header} [`);
  assert.ok(at('IfLinkDisplay') < at('IfLinkColumns') && at('IfLinkColumns') < at('NativeOrJs'), 'after the pages, before the cells');
  assert.match(yaml, /↓IfLinkColumns \[steps\.IfStep-\d+\]: \n.*\n  condition: hasLinkColumns && typeof structure != "undefined" && structure != null\n/);
  const block = yaml.slice(at('IfLinkColumns'), at('NativeOrJs'));
  assert.match(block, /↓linkColumnsAuthorization \[steps\.SimpleSourceStep-\d+\]: [\s\S]*?- ↑value: 1996000000002\n\s+- java\.lang\.String: \n\s+- ↑value: \$\.Bearer\n\s+variableName: linkColumnsAuthorization/);
  const resolve = stepProperty(yaml, 'ResolveLinkColumns', 'expression');
  assert.match(resolve, /baserowLinkColumns\.plan\(jConfig\.link_columns, structure, jConfig\.link_row_table_id\)/);
  assert.match(resolve, /readTableFields\(linkedTableId, linkColumnsToken\)/);
  assert.match(resolve, /"__header_Authorization": linkColumnsToken, "table_id": "" \+ linkedTableId, "include_fields": baserowLinkColumns\.fieldList\(linkedColumns\),\n\s+"page": "" \+ linkedPage, "size": "" \+ linkedSize, "user_field_names": "true"/);
  assert.match(resolve, /linkColumnsToken = null;\n\}\nlinkColumnsAuthorization = null;/);
  assert.doesNotMatch(resolve, /log\.(info|warn|debug)/, 'no token in the logs');
  // run: the structure gets the lookups, the rows their cells
  const sandbox = {
    jConfig: { link_columns: [{ link: 'Boite', column: 'Adresse' }], link_row_table_id: [88] },
    structure: structure.map((field) => ({ ...field })), results: books(), linkColumnsAuthorization: 'Token x',
    include: () => {}, readTableFields: (tableId, token) => (tableId === '88' && token === 'Token x' ? boxFields : null),
    jsonAnswer: (answer) => answer,
    callNative: (requestable, vars) => boxPages([])(vars.table_id, vars.include_fields.split(','), Number(vars.page), Number(vars.size)),
    baserowLinkColumns: linkColumns,
  };
  vm.runInNewContext(resolve.replace(/\$\{lib_baserow\.link_display_max_rows=2000\}/, '2000'), sandbox);
  assert.deepEqual(sandbox.structure.map((field) => field.name), ['Titre', 'Boite', 'Autre', `Boite${SEP}Adresse`]);
  assert.deepEqual(plain(sandbox.results[0][`Boite${SEP}Adresse`]), [{ id: 2, value: '2 place Bellecour' }]);
  assert.equal(sandbox.linkColumnsAuthorization, null, 'the token forgotten');
  // the model of the source: such a column can be neither filtered nor sorted; the viewer knows it (its lean options)
  const compute = stepProperty(yaml, 'ComputeData', 'expression');
  assert.match(compute, /if \(cTarget != null && cTarget\.c8o_link_column == "true"\) \{\n\s+cTargetCompletion = \[\];\n\s+cHideFromFiltering = true;/);
  assert.match(stepProperty(yaml, 'FieldDisplayOptions', 'expression'), /"long_text_enable_rich_text", "c8o_link_column"\];/);
  // included with other files: no top-level const or let
  assert.doesNotMatch(readProjectFile('js/link_columns.js'), /^(const|let)\s/m);
});
