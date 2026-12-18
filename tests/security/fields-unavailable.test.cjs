// #2157: a submission whose table gave no list of fields (an HTTP 200 whose body is empty, not JSON or no list) failed in
// forms_AddRowFromData with a TypeError (jFields.find on null), the user told nothing. The fields are read again after
// short waits (js/common.js readTableFieldsForWrite); when none come, forms_AddRow and forms_AddRowFromData answer an error
// saying the form can be sent again, before any row is written or file uploaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readSequence, readProjectFile, stepProperty } = require('./read-yaml-steps.cjs');

const SECRET = 'JWT secret-token-2157';
const BODY = 'body-of-a-receipt-2157';
const FIELDS = [{ id: 1, name: 'Name', type: 'text', primary: true }, { id: 2, name: 'Receipt', type: 'file' }];

// js/common.js readTableFieldsForWrite with the helpers it uses; answers: what each call of the raw transaction answers
// in turn (a function throws)
function sandboxOf(answers) {
  const common = readProjectFile('js/common.js');
  const names = ['readTableFieldsForWrite', 'readTableFieldsAnswer', 'readTableFields', 'fieldsUnavailableMessage',
    'isJsonArray', 'jsonAnswer', 'textOf', 'callNative'];
  const helpers = names.map((name) => {
    const found = common.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\t\\}`));
    assert.ok(found, name);
    return found[0];
  });
  const state = { calls: [], logs: [], waits: [], forgotten: [], bumps: 0 };
  let generation = 0;
  const sandbox = {
    getFieldsCacheScope: () => `scope ${generation}`,
    bumpFieldsCacheGeneration: () => { generation++; state.bumps++; },
    call: (requestable, vars) => {
      state.calls.push({ requestable, vars: { ...vars } });
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      return typeof answer === 'function' ? answer() : answer;
    },
    forgetCachedToken: (authorization) => state.forgotten.push(authorization),
    org: { w3c: { dom: { Document: function Document() {} } } },
    log: Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [level, (text) => state.logs.push(`${level} ${text}`)])),
    JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(readProjectFile('js/token_cache.js'), sandbox);
  sandbox.forgetCachedToken = (authorization) => state.forgotten.push(authorization);
  vm.runInContext(helpers.join('\n'), sandbox);
  const read = () => {
    const result = sandbox.readTableFieldsForWrite('App~>Db~>Expenses', SECRET, undefined, (ms) => state.waits.push(ms));
    return { fields: result.fields == null ? null : JSON.parse(JSON.stringify(result.fields)), message: result.message, ...state };
  };
  return { sandbox, read, state };
}

const plain = (value) => JSON.parse(JSON.stringify(value));

test('an unusable answer of the fields is read again after short waits, the cached fields dropped first', () => {
  const unusable = {
    'no answer': null,
    'an HTTP 200 with an empty body': '',
    'malformed JSON': `{"id": 1, "name": "${BODY}"`,
    'a gateway page': `<html>${BODY}</html>`,
    'a JSON object that is no list': JSON.stringify({ count: 1, results: [{ name: BODY }] }),
    'a JSON text': JSON.stringify(BODY),
    'JSON null': 'null',
  };
  for (const [label, answer] of Object.entries(unusable)) {
    const read = sandboxOf([answer, JSON.stringify(FIELDS)]).read();
    assert.deepEqual(read.fields, FIELDS, label);
    assert.equal(read.message, '', label);
    assert.deepEqual(read.waits, [500], label);
    assert.equal(read.bumps, 1, `${label}: the 60 s cache of the fields is not read again`);
    // the second read asks Baserow under a new cache scope, with the same token, no XML
    assert.deepEqual(plain(read.calls.map((call) => call.vars.cache_scope)), ['scope 0', 'scope 1'], label);
    assert.ok(read.calls.every((call) => call.requestable === 'lib_BaseRow.Baserow_API_spec._api_database_fields_table__table_id___GET_raw'
      && call.vars.__nativeCall === 'true' && call.vars.__header_Authorization === SECRET), label);
    assert.doesNotMatch(read.logs.join('\n'), /2157|secret-token/, `${label}: no body, no token in the logs`);
    const said = read.logs.filter((line) => !line.startsWith('debug '));
    assert.equal(said.length, 2, label);
    assert.match(said[0], /^warn fields of table App~>Db~>Expenses to write a row: .+ on try 1, read again in 500 ms$/, label);
    assert.equal(said[1], 'info fields of table App~>Db~>Expenses to write a row: read on try 2', label);
  }
  // what each answer was, in the log: never its body
  const kinds = (answer) => sandboxOf([answer, JSON.stringify(FIELDS)]).read().logs.find((line) => line.startsWith('warn '));
  assert.match(kinds(null), /: no answer on try 1/);
  assert.match(kinds(`<html>${BODY}</html>`), /: an answer that is not JSON on try 1/);
  assert.match(kinds(JSON.stringify({ count: 1 })), /: a JSON object that is no list of fields on try 1/);
  assert.match(kinds(JSON.stringify(BODY)), /: a JSON string that is no list of fields on try 1/);
});

test('no list of fields after every wait: no fields and the error of the sequence, logged without body or token', () => {
  const read = sandboxOf([`<html>${BODY}</html>`]).read();
  assert.equal(read.fields, null);
  assert.equal(read.message, 'The columns of the table could not be read from the database: no row was saved and no file was uploaded, the form can be sent again');
  assert.deepEqual(read.waits, [500, 1000, 2000]);
  assert.equal(read.calls.length, 4);
  assert.equal(read.bumps, 3);
  assert.match(read.logs.at(-1), /^error fields of table App~>Db~>Expenses to write a row: an answer that is not JSON on try 4, no row is written$/);
  for (const line of read.logs) {
    assert.doesNotMatch(line, /secret-token|2157|<html>/, 'no token, no body in the logs');
  }
  // a call that fails (an exception of the engine) is read again the same way, its message never logged
  const failing = sandboxOf([() => { const e = new Error(`connect to ${BODY}`); e.name = 'IOError'; throw e; }, JSON.stringify(FIELDS)]).read();
  assert.deepEqual([failing.fields, failing.waits], [FIELDS, [500]]);
  assert.match(failing.logs[0], /: a failed call \(IOError\) on try 1, read again in 500 ms$/);
  assert.doesNotMatch(failing.logs.join('\n'), /2157/);
});

test('a Baserow error is not asked again: its code in the error, a refused token forgotten', () => {
  const missing = sandboxOf([JSON.stringify({ error: 'ERROR_TABLE_DOES_NOT_EXIST', detail: `The table ${BODY} does not exist.` }), JSON.stringify(FIELDS)]).read();
  assert.equal(missing.fields, null);
  assert.deepEqual([missing.calls.length, missing.waits, missing.bumps], [1, [], 0]);
  assert.equal(missing.message, 'The columns of the table could not be read from the database (ERROR_TABLE_DOES_NOT_EXIST): no row was saved and no file was uploaded, the form can be sent again');
  assert.equal(missing.logs.join('\n'), 'error fields of table App~>Db~>Expenses to write a row: the Baserow error ERROR_TABLE_DOES_NOT_EXIST on try 1, no row is written');
  const refused = sandboxOf([JSON.stringify({ error: 'ERROR_INVALID_ACCESS_TOKEN', detail: 'Access token is expired or invalid.' })]).read();
  assert.deepEqual([refused.fields, refused.calls.length, refused.forgotten], [null, 1, [SECRET]]);
  assert.match(refused.message, /\(ERROR_INVALID_ACCESS_TOKEN\)/);
  // a list read at once: one call, nothing logged, the cache kept
  const ok = sandboxOf([JSON.stringify(FIELDS)]).read();
  assert.deepEqual([ok.fields, ok.message, ok.calls.length, ok.waits, ok.bumps, ok.logs], [FIELDS, '', 1, [], 0, []]);
});

// The top-level steps of a sequence, in order: [name, type, body]
function topSteps(yaml) {
  const steps = [];
  const re = /^↓(\w+) \[(steps\.\w+)-\d+\]: \n/gm;
  let m;
  while ((m = re.exec(yaml))) steps.push({ name: m[1], type: m[2], at: m.index });
  return steps.map((step, i) => ({ ...step, body: yaml.slice(step.at, i + 1 < steps.length ? steps[i + 1].at : undefined) }));
}

for (const name of ['forms_AddRow', 'forms_AddRowFromData']) {
  test(`${name}: no fields for its table stops it with the error, before any row or file is written`, () => {
    const yaml = readSequence(name);
    const steps = topSteps(yaml);
    const at = (step) => steps.findIndex((s) => s.name === step);
    // ReadFields, then the error and its return, before the answers are prepared, the files uploaded, the row written
    assert.ok(at('ReadFields') >= 0 && at('IfFieldsUnavailable') === at('ReadFields') + 1, name);
    assert.ok(at('IfFieldsUnavailable') < at('PrepareData') && at('PrepareData') < at('jIterator') && at('jIterator') < at('jIfThenElse'), name);
    const guard = steps[at('IfFieldsUnavailable')].body;
    assert.match(guard, /^↓IfFieldsUnavailable \[steps\.IfStep-\d+\]: \n  comment: .*\n  condition: fieldsUnavailable != ""\n  ↓Error_structure \[steps\.XMLErrorStep-\d+\]: \n    message: \n[\s\S]*?- ↑mode: JS\n\s+- →→: fieldsUnavailable\n  ↓Return \[steps\.ReturnStep-\d+\]: \n$/, name);
    // run: ReadFields of an unusable answer, then the condition of the guard
    const read = stepProperty(yaml, 'ReadFields', 'expression');
    const run = (result) => {
      const sandbox = { table_id: 'App~>Db~>Expenses', fields_authorization: SECRET, include: () => {},
        readTableFieldsForWrite: (tableId, authorization) => (tableId === 'App~>Db~>Expenses' && authorization === SECRET ? result : null) };
      vm.createContext(sandbox);
      vm.runInContext(read, sandbox);
      return { sandbox, stops: vm.runInContext(stepProperty(guard, 'IfFieldsUnavailable', 'condition'), sandbox) };
    };
    const failed = run({ fields: null, message: 'cannot be read' });
    assert.deepEqual([failed.stops, failed.sandbox.jFields, failed.sandbox.fieldsUnavailable], [true, null, 'cannot be read'], name);
    assert.equal(failed.sandbox.fields_authorization, null, `${name}: the token forgotten`);
    assert.equal(failed.sandbox.fieldsRead, null, name);
    const read2 = run({ fields: FIELDS, message: '' });
    assert.deepEqual([read2.stops, plain(read2.sandbox.jFields)], [false, FIELDS], name);
    // the columns created (jIf1): the fields read again by FieldsList; none, the same error before that row and its files
    const create = steps[at('jIf1')].body;
    const order = ['↓Call_Sequence1 [', '↓jFields [', '↓IfFieldsUnavailable [', '↓PrepareData [', '↓jIterator2 ['].map((h) => create.indexOf(h));
    assert.ok(order.every((i) => i > 0), name);
    assert.deepEqual([...order].sort((a, b) => a - b), order, name);
    assert.ok(at('jIf1') < at('jIfThenElse'), name);
    const condition = stepProperty(create, 'IfFieldsUnavailable', 'condition');
    const stops = (jFields) => vm.runInNewContext(condition, { jFields });
    assert.deepEqual([null, undefined, {}, { id: 1, name: 'Name' }, 'text'].map(stops), [true, true, true, true, true], name);
    assert.equal(stops(FIELDS), false, name);
    const said = { table_id: 'App~>Db~>Expenses', fieldsUnavailableMessage: (error) => `message ${error === '' ? 'without code' : error}`, logs: [],
      log: { error: (text) => said.logs.push(text) } };
    vm.runInNewContext(stepProperty(create, 'FieldsUnavailable', 'expression'), said);
    assert.equal(said.fieldsUnavailable, 'message without code', name);
    assert.deepEqual(said.logs, ['fields of table App~>Db~>Expenses to write a row: no list of fields after the columns were created, no row is written'], name);
    assert.match(create, /↓FieldsUnavailable \[[^\n]*\n[\s\S]*?↓Error_structure \[steps\.XMLErrorStep-\d+\]: \n[\s\S]*?- →→: fieldsUnavailable\n    ↓Return \[steps\.ReturnStep-\d+\]: \n  ↓PrepareData \[/, name);
  });
}
