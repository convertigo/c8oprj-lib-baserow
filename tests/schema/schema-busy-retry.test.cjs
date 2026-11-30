// js/baserow_schema.js on a busy Baserow: a write refused with HTTP 409 because a table or a field is held by another
// operation (often a background task of Baserow itself, the update of its search index after a field is created) is
// made again after a short wait, within the budget of the call; still refused, the answer is retryable with its state.
const test = require('node:test');
const assert = require('node:assert/strict');
const BaserowSchema = require('../../js/baserow_schema.js');
const { fakeBaserow } = require('./fake-baserow.cjs');

const fixture = () => JSON.parse(JSON.stringify(require('./fixtures/mini-crm.baserow.json')));
const WORKSPACE = 836;

// the error of a Baserow 409 answer, as the engine reads it (answerError of the body)
const refusal = (code) => BaserowSchema.answerError({ document: { object: {
  error: code, detail: 'The requested table is already being updated or used by another operation, please try again after other concurrent operations have finished.',
} } });
const TABLE_LOCKED = 'ERROR_FAILED_TO_LOCK_TABLE_DUE_TO_CONFLICT';

// a clock of the test: sleep moves it, nothing waits for real
function clock() {
  const c = { t: 1000000, waits: [] };
  c.now = () => c.t;
  c.sleep = (ms) => { c.waits.push(ms); c.t += ms; };
  return c;
}

function runSteps(api, options, state = null, max = 100) {
  const answers = [];
  for (let i = 0; i < max; i++) {
    const answer = BaserowSchema.step(fixture(), state, api, { workspaceId: WORKSPACE, ...options });
    answers.push(answer);
    state = answer.state;
    if (answer.status !== 'running') break;
  }
  return answers;
}

function assertNoDuplicate(db) {
  const names = db.fields.map((f) => `${f.table_id}.${f.name.toLowerCase()}`);
  assert.equal(new Set(names).size, names.length, 'no field twice');
}

test('answerError: a lock conflict, an undo/redo lock and a deadlock of Baserow are retryable, other refusals stay final', () => {
  for (const code of [TABLE_LOCKED, 'ERROR_FAILED_TO_LOCK_FIELD_DUE_TO_CONFLICT', 'ERROR_UNDO_REDO_LOCK_CONFLICT', 'ERROR_DATABASE_DEADLOCK']) {
    const error = refusal(code);
    assert.equal(error.code, 'baserow_error', code);
    assert.equal(error.baserowError, code);
    assert.equal(error.retryable, true, code);
  }
  for (const code of ['ERROR_FIELD_WITH_SAME_NAME_ALREADY_EXISTS', 'ERROR_TABLE_DOES_NOT_EXIST', 'ERROR_FEATURE_NOT_AVAILABLE']) {
    assert.equal(refusal(code).retryable, false, code);
  }
});

test('step: a field creation refused once by a table lock is made again after 0.5 s, the run ends without error', () => {
  const clean = fakeBaserow();
  const reference = runSteps(clean.api, { maxCalls: 10 });
  assert.equal(reference.at(-1).status, 'done');

  const baserow = fakeBaserow();
  const c = clock();
  baserow.fail('createField', refusal(TABLE_LOCKED), { after: 2 });
  const answers = runSteps(baserow.api, { maxCalls: 10, now: c.now, sleep: c.sleep });
  assert.ok(answers.every((a) => a.status !== 'error'), JSON.stringify(answers.find((a) => a.status === 'error')));
  assert.equal(answers.at(-1).status, 'done');
  assert.deepEqual(c.waits, [500]);
  // the refused call made once more, nothing else
  const creates = (b) => b.calls.filter((x) => x.name === 'createField').length;
  assert.equal(creates(baserow), creates(clean) + 1);
  // the third creation (refused) and the same call right after it
  const at = baserow.calls.map((x, i) => (x.name === 'createField' ? i : -1)).filter((i) => i >= 0);
  assert.equal(at[3], at[2] + 1);
  assert.deepEqual(baserow.calls[at[3]], baserow.calls[at[2]]);
  assert.equal(baserow.db.fields.length, clean.db.fields.length);
  assertNoDuplicate(baserow.db);
});

test('step: a lock that lasts is waited 0.5, 1 and 2 s, then answered retryable with the state; the next call goes on without duplicate', () => {
  const baserow = fakeBaserow();
  const c = clock();
  for (let i = 0; i < 4; i++) baserow.fail('createField', refusal(TABLE_LOCKED), { after: i === 0 ? 3 : 0 });
  const answers = runSteps(baserow.api, { maxCalls: 10, now: c.now, sleep: c.sleep });
  const failed = answers.at(-1);
  assert.equal(failed.status, 'error');
  assert.equal(failed.retryable, true);
  assert.equal(failed.error.code, 'baserow_error');
  assert.equal(failed.error.baserowError, TABLE_LOCKED);
  assert.deepEqual(c.waits, [500, 1000, 2000]);
  assert.ok(failed.state && failed.state.baseId, 'the state of the answer, to call again');
  assert.ok(['fields', 'links', 'computed'].includes(failed.progress.phase), failed.progress.phase);
  const fieldsBefore = baserow.db.fields.length;

  // the caller calls again with the state of the error: Baserow is free now
  const again = runSteps(baserow.api, { maxCalls: 10, now: c.now, sleep: c.sleep }, failed.state);
  assert.equal(again.at(-1).status, 'done', JSON.stringify(again.at(-1).error));
  assert.ok(baserow.db.fields.length > fieldsBefore);
  assertNoDuplicate(baserow.db);
  assert.equal(baserow.db.applications.length, 1);
  assert.equal(baserow.db.tables.length, 3);
  const clean = fakeBaserow();
  runSteps(clean.api, { maxCalls: 10 });
  assert.equal(baserow.db.fields.length, clean.db.fields.length);
});

test('step: the waits stay within maxMillis', () => {
  const baserow = fakeBaserow();
  const c = clock();
  for (let i = 0; i < 4; i++) baserow.fail('createField', refusal(TABLE_LOCKED));
  const answers = runSteps(baserow.api, { maxCalls: 1000, maxMillis: 1600, now: c.now, sleep: c.sleep });
  const failed = answers.at(-1);
  assert.equal(failed.status, 'error');
  assert.equal(failed.retryable, true);
  // 0.5 s, then 1 s (1.5 s in all); 2 s more would go past 1.6 s
  assert.deepEqual(c.waits, [500, 1000]);
});

test('step: a lost answer is never made again in the same call (the next call finds the field by its name)', () => {
  const baserow = fakeBaserow();
  const c = clock();
  const lost = Object.assign(new Error('Read timed out'), { code: 'baserow_unreachable', retryable: true, applied: true });
  baserow.fail('createField', lost, { after: 2 });
  const answers = runSteps(baserow.api, { maxCalls: 10, now: c.now, sleep: c.sleep });
  const failed = answers.at(-1);
  assert.equal(failed.status, 'error');
  assert.equal(failed.retryable, true);
  assert.deepEqual(c.waits, []);
  const again = runSteps(baserow.api, { maxCalls: 10 }, failed.state);
  assert.equal(again.at(-1).status, 'done');
  assert.ok(again.flatMap((a) => a.actions).some((a) => a.type === 'field_exists'));
  assertNoDuplicate(baserow.db);
});

test('apply: a table lock on a field creation is waited out, the base is complete', () => {
  const baserow = fakeBaserow();
  const c = clock();
  baserow.fail('createField', refusal(TABLE_LOCKED), { after: 5 });
  baserow.fail('createField', refusal('ERROR_FAILED_TO_LOCK_FIELD_DUE_TO_CONFLICT'), { after: 0 });
  const answer = BaserowSchema.apply(fixture(), null, baserow.api, { workspaceId: WORKSPACE, now: c.now, sleep: c.sleep });
  assert.equal(answer.status, 'done', JSON.stringify(answer.error));
  assert.deepEqual(c.waits, [500, 1000]);
  assertNoDuplicate(baserow.db);
});

// a base with a table Items: Title (primary text), Key (number)
function rowsSetup() {
  const baserow = fakeBaserow();
  const base = baserow.api.createDatabase(WORKSPACE, 'Imports');
  const table = baserow.api.createTable(base.id, { name: 'Items', data: [['Title']], first_row_header: true });
  const title = baserow.api.listFields(table.id)[0];
  const key = baserow.api.createField(table.id, { name: 'Key', type: 'number' });
  baserow.calls.length = 0;
  const item = (n) => ({ [`field_${title.id}`]: `Item ${n}`, [`field_${key.id}`]: n });
  return { baserow, table, key, item };
}

test('rows: a batch refused once by a deadlock is written again, once', () => {
  const s = rowsSetup();
  const c = clock();
  s.baserow.fail('createRows', refusal('ERROR_DATABASE_DEADLOCK'));
  const answer = BaserowSchema.writeRows(s.baserow.api, { tableId: s.table.id, keyField: s.key.id, create: [s.item(1), s.item(2)], now: c.now, sleep: c.sleep });
  assert.equal(answer.status, 'ok');
  assert.equal(answer.created, 2);
  assert.deepEqual(c.waits, [500]);
  assert.equal(s.baserow.db.rows.filter((r) => r.table_id === s.table.id).length, 2);
});

test('rows: a lock that lasts is thrown retryable (mode rows answers retryable), nothing written', () => {
  const s = rowsSetup();
  const c = clock();
  for (let i = 0; i < 4; i++) s.baserow.fail('updateRows', refusal(TABLE_LOCKED));
  const row = s.baserow.api.createRows(s.table.id, [s.item(1)])[0];
  assert.throws(() => BaserowSchema.writeRows(s.baserow.api, { tableId: s.table.id, update: [{ id: row.id, [`field_${s.key.id}`]: 5 }], now: c.now, sleep: c.sleep }),
    (e) => e.retryable === true && e.baserowError === TABLE_LOCKED);
  assert.deepEqual(c.waits, [500, 1000, 2000]);
});

test('upload: an upload refused once by a busy Baserow is made again', () => {
  const baserow = fakeBaserow();
  const c = clock();
  baserow.fail('uploadFile', refusal(TABLE_LOCKED));
  const fileOf = (p) => ({ path: p, size: 1200, name: p.split('/').pop() });
  const answer = BaserowSchema.uploadFile(baserow.api, { path: '/tmp/c8o-file-transfer/1/devis.pdf', now: c.now, sleep: c.sleep }, fileOf);
  assert.equal(answer.status, 'ok');
  assert.deepEqual(c.waits, [500]);
  assert.equal(baserow.calls.filter((x) => x.name === 'uploadFile').length, 2);
});

test('rollback: a delete refused once by a busy Baserow is made again, the base is deleted', () => {
  const baserow = fakeBaserow();
  const made = BaserowSchema.apply(fixture(), null, baserow.api, { workspaceId: WORKSPACE });
  assert.equal(made.status, 'done');
  const c = clock();
  baserow.fail('deleteApplication', refusal('ERROR_UNDO_REDO_LOCK_CONFLICT'));
  const answer = BaserowSchema.rollback(baserow.api, made.state, { now: c.now, sleep: c.sleep });
  assert.equal(answer.status, 'deleted', JSON.stringify(answer));
  assert.deepEqual(c.waits, [500]);
  assert.equal(baserow.db.applications.length, 0);
});
