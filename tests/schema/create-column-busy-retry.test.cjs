// lib_BaseRow.TableCreateColumn on a busy Baserow: a field creation refused with HTTP 409 because the table is held by
// another operation (ERROR_FAILED_TO_LOCK_TABLE_DUE_TO_CONFLICT, as right after the table was created) is made again
// after 0.5, 1 then 2 s; still refused, the sequence answers the refusal as before. Other answers are not tried again.
// The steps of the sequence (Busy_Init, the Busy_Loop condition, Busy_Wait, Busy_Done) run here as the engine runs
// them, in one scope, around a stubbed Baserow_API_spec answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const BaserowBusy = require('../../js/busy_retry.js');

const root = path.join(__dirname, '../..');
const yaml = fs.readFileSync(path.join(root, '_c8oProject/sequences/TableCreateColumn.yaml'), 'utf8');
const TABLE_LOCKED = 'ERROR_FAILED_TO_LOCK_TABLE_DUE_TO_CONFLICT';

// the text of a property of a step of the sequence, as the YAML reader gives it (block dedented, quotes removed)
function property(step, name) {
  const lines = yaml.split('\n');
  const at = lines.findIndex((line) => line.includes(`↓${step} [`));
  assert.ok(at >= 0, `step ${step}`);
  const stepIndent = lines[at].search(/\S/);
  for (let i = at + 1; i < lines.length && lines[i].search(/\S/) > stepIndent; i++) {
    const match = lines[i].match(new RegExp(`^(\\s*)${name}: (.*)$`));
    if (!match) continue;
    let value;
    if (match[2] === '|') {
      const body = [];
      for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > match[1].length); j++) {
        body.push(lines[j].slice(match[1].length + 2));
      }
      value = body.join('\n').replace(/\n+$/, '');
    } else {
      value = match[2];
    }
    return value.startsWith("'") && value.endsWith("'") ? value.slice(1, -1).replace(/''/g, "'") : value;
  }
  assert.fail(`${step}.${name}`);
}

// the sequence around answers given in turn by the stubbed transaction (the last one again when they run out)
function run(answers) {
  const calls = [];
  const waits = [];
  const copies = [];
  const scope = vm.createContext({
    include: (file) => { assert.equal(file, 'js/busy_retry.js'); scope.BaserowBusy = BaserowBusy; },
    java: { lang: { Thread: { sleep: (ms) => waits.push(ms) } } },
  });
  vm.runInContext(property('Busy_Init', 'expression'), scope);
  const again = property('Busy_Loop', 'condition');
  const done = property('Busy_Done', 'condition');
  for (let turn = 0; vm.runInContext(again, scope); turn++) {
    assert.ok(turn < 20, 'the loop ends');
    const answer = answers[Math.min(calls.length, answers.length - 1)];
    calls.push(answer);
    // Busy_Error: ./document/object/error/text() of the answer, null without error
    scope.busyError = answer.error == null ? null : answer.error;
    vm.runInContext(property('Busy_Wait', 'expression'), scope);
    if (vm.runInContext(done, scope)) copies.push(answer);
  }
  return { calls: calls.length, waits, copies };
}

const locked = { error: TABLE_LOCKED, detail: 'The requested table is already being updated or used by another operation.' };
const created = { id: 4242, name: 'Amount', type: 'number' };

test('the steps read the sequence: one transaction call in a loop, the answer copied once at its end', () => {
  assert.match(yaml, /↓Busy_Loop \[steps\.WhileStep-\d+\]: \n  condition: busyAgain\n  ↓Call_Transaction \[steps\.TransactionStep-1734431144805\]: /);
  assert.match(yaml, /↓Busy_Done \[steps\.IfStep-\d+\]: \n    condition: '!busyAgain'\n    ↓Copy \[steps\.XMLCopyStep-1734431144823\]: /);
  assert.equal(yaml.match(/_api_database_fields_table__table_id___POST/g).length, 1);
});

test('a field creation refused once by a table lock is made again after 0.5 s and answers the created field', () => {
  const out = run([locked, created]);
  assert.equal(out.calls, 2);
  assert.deepEqual(out.waits, [500]);
  assert.deepEqual(out.copies, [created], 'the created field, once, no refusal in the answer');
});

test('a table still locked after three new tries answers the refusal as before, after 0.5, 1 and 2 s', () => {
  const out = run([locked]);
  assert.equal(out.calls, 4);
  assert.deepEqual(out.waits, [500, 1000, 2000]);
  assert.deepEqual(out.copies, [locked]);
});

test('a field lock, an undo/redo lock and a deadlock are tried again; other refusals and successes are not', () => {
  for (const error of ['ERROR_FAILED_TO_LOCK_FIELD_DUE_TO_CONFLICT', 'ERROR_UNDO_REDO_LOCK_CONFLICT', 'ERROR_DATABASE_DEADLOCK']) {
    const out = run([{ error }, created]);
    assert.equal(out.calls, 2, error);
    assert.deepEqual(out.copies, [created], error);
  }
  for (const error of ['ERROR_FIELD_WITH_SAME_NAME_ALREADY_EXISTS', 'ERROR_REQUEST_BODY_VALIDATION', 'ERROR_USER_NOT_IN_GROUP', 'ERROR_MAX_LOCKS_PER_TRANSACTION_EXCEEDED']) {
    const out = run([{ error }, created]);
    assert.equal(out.calls, 1, error);
    assert.deepEqual(out.waits, [], error);
    assert.deepEqual(out.copies, [{ error }], error);
  }
  const out = run([created]);
  assert.equal(out.calls, 1);
  assert.deepEqual(out.waits, []);
  assert.deepEqual(out.copies, [created]);
});

test('BaserowBusy: same busy errors and waits as js/baserow_schema.js', () => {
  const schema = fs.readFileSync(path.join(root, 'js/baserow_schema.js'), 'utf8');
  const busy = fs.readFileSync(path.join(root, 'js/busy_retry.js'), 'utf8');
  const errors = (text) => text.match(/\/\^ERROR_\(\?:FAILED_TO_LOCK[^/]+\/?[^;]*;/)[0];
  assert.equal(errors(busy), errors(schema));
  assert.match(schema, /var BUSY_WAITS = \[500, 1000, 2000\];/);
  assert.deepEqual(BaserowBusy.WAITS, [500, 1000, 2000]);
  assert.equal(BaserowBusy.wait(` ${TABLE_LOCKED} `, 0), 500);
  assert.equal(BaserowBusy.wait(TABLE_LOCKED, 3), -1);
  assert.equal(BaserowBusy.wait(null, 0), -1);
  assert.equal(BaserowBusy.wait('', 0), -1);
});
