// node --test tests/security/row-files.test.cjs
// RowFilesRead (js/row_files.js): the files of a file column of one row, read on the server for a caller that sends them
// on (C8Oforms: the files of a row attached to an e-mail). The read is a read of the source: CheckConfigNative allows it
// (source_kind RowFilesRead), the column is one the source reads, the row id is digits only, a respondent bounded by the
// published scope gets the row only when Baserow answers it for that scope; the files are read from the URL Baserow gives
// (http or https), into a new folder, within the limits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-baserow-row-files-')));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let seq = 100;
function fakeJava() {
  class JFile {
    constructor(a, b) { this.p = b === undefined ? String(a) : path.join(a instanceof JFile ? a.p : String(a), String(b)); }
    getCanonicalFile() { return new JFile(fs.realpathSync(this.p)); }
    mkdir() { try { fs.mkdirSync(this.p); return true; } catch (e) { return false; } }
    getPath() { return this.p; }
    length() { try { return fs.statSync(this.p).size; } catch (e) { return 0; } }
    delete() { try { if (fs.statSync(this.p).isDirectory()) { fs.rmdirSync(this.p); } else { fs.unlinkSync(this.p); } return true; } catch (e) { return false; } }
  }
  class FileOutputStream {
    constructor(file) { this.fd = fs.openSync(file.p, 'w'); }
    write(buffer, offset, count) { fs.writeSync(this.fd, Buffer.from(buffer.slice(offset, offset + count))); }
    close() { if (this.fd != null) { fs.closeSync(this.fd); this.fd = null; } }
  }
  return {
    io: { File: JFile, FileOutputStream },
    lang: { Byte: { TYPE: 'byte' }, System: { getProperty: (name) => (name === 'java.io.tmpdir' ? tmp : null) },
      reflect: { Array: { newInstance: (type, size) => (type === 'byte' ? new Array(size).fill(0) : []) } } },
    util: { UUID: { randomUUID: () => ({ toString: () => require('node:crypto').randomUUID() }) } },
    nio: { file: { attribute: { FileAttribute: {} }, Files: { createTempDirectory: (prefix) => {
      const dir = path.join(tmp, `${prefix}${seq++}`); fs.mkdirSync(dir); return { toFile: () => new JFile(dir) };
    } } } },
  };
}
// an input stream of bytes, read 4 at a time
const stream = (bytes) => {
  let at = 0;
  return { read(buffer) { if (at >= bytes.length) { return -1; } const n = Math.min(4, bytes.length - at); for (let i = 0; i < n; i++) { buffer[i] = bytes[at + i]; } at += n; return n; }, close() {} };
};
const ctx = vm.createContext({ java: fakeJava() });
vm.runInContext(read('js/row_files.js'), ctx);
const rowFiles = ctx.baserowRowFiles;
const CONFIG = { table_id: 'CRM~>CRM~>Clients', table_id_int: 21, columns: ['Name', 'Contract'], form_id: 'published_1', source_id: 9, source_owner: 'author' };

test('plan: a row id of digits, a column the source reads, the limits', () => {
  const ok = plain(rowFiles.plan(JSON.stringify(CONFIG), '12', 'Contract', '3', '1000'));
  assert.deepEqual(ok, { tableId: 'CRM~>CRM~>Clients', rowId: '12', column: 'Contract', readsAll: false, maxCount: 3, maxBytes: 1000 });
  assert.deepEqual(plain(rowFiles.plan(CONFIG, 7, ' Contract ', null, 'x')).maxBytes, 20971520);
  for (const id of ['', '0', '00', '-1', '1.5', '1e3', '../12', '12/13', '12 OR 1', 'abc', '1234567890123456789']) {
    assert.equal(rowFiles.plan(CONFIG, id, 'Contract').error.details, 'invalid_row', id);
  }
  assert.equal(rowFiles.plan(CONFIG, '12', 'Secret').error.details, 'column_not_read');
  assert.equal(rowFiles.plan(CONFIG, '12', '').error.details, 'invalid_column');
  assert.equal(rowFiles.plan('not json', '12', 'Contract').error.details, 'invalid_source');
  assert.equal(rowFiles.plan({ ...CONFIG, table_id: '' }, '12', 'Contract').error.details, 'invalid_source');
  // a source that reads every column
  assert.equal(rowFiles.plan({ ...CONFIG, columns: [] }, '12', 'Anything').readsAll, true);
});

test('bounded: the published scope of a respondent, unless it reads the whole table', () => {
  assert.equal(rowFiles.bounded(''), false);
  assert.equal(rowFiles.bounded('{"unbounded":true}'), false);
  assert.equal(rowFiles.bounded('{"unbounded":true,"x":1}'), true);
  assert.equal(rowFiles.bounded('{"field":"Visibility","op":"equal","value":"public"}'), true);
  assert.equal(rowFiles.bounded('not json'), true, 'a scope that cannot be read bounds');
});

test('inScope: the row only when Baserow answers it for the scope, within the rows the source reads', () => {
  const pages = { 1: { rows: [{ id: 1 }, { id: 2 }], next: true }, 2: { rows: [{ id: 3 }, { id: 12 }], next: false } };
  const calls = [];
  const readPage = (page, size) => { calls.push([page, size]); return pages[page]; };
  assert.deepEqual(plain(rowFiles.inScope('12', readPage, 1000, 2)), { found: true, row: { id: 12 } });
  assert.deepEqual(calls, [[1, 2], [2, 2]]);
  assert.deepEqual(plain(rowFiles.inScope('99', readPage, 1000, 2)), { found: false });
  // beyond the rows the source reads (max_search_results), the row is not given
  assert.deepEqual(plain(rowFiles.inScope('12', readPage, 3, 2)), { found: false });
  assert.equal(rowFiles.inScope('12', () => null, 1000, 2).error.details, 'read_failed');
});

test('cell: the files of a file column, nothing else', () => {
  const row = { id: 12, Contract: [{ name: 'abc.pdf', visible_name: 'Contract 2026.pdf', url: 'https://media.example.com/user_files/abc.pdf', size: 120, mime_type: 'application/pdf' }],
    Name: 'ACME', Empty: [], Missing: null, Links: [{ id: 3, value: 'x' }] };
  assert.deepEqual(plain(rowFiles.cell(row, 'Contract')), { files: [{ name: 'abc.pdf', visibleName: 'Contract 2026.pdf', url: 'https://media.example.com/user_files/abc.pdf', size: 120, mimeType: 'application/pdf' }] });
  assert.deepEqual(plain(rowFiles.cell(row, 'Empty')), { files: [] });
  assert.deepEqual(plain(rowFiles.cell(row, 'Missing')), { files: [] });
  assert.equal(rowFiles.cell(row, 'Name').error.details, 'not_a_file_column');
  assert.equal(rowFiles.cell(row, 'Links').error.details, 'not_a_file_column');
  assert.equal(rowFiles.cell(row, 'Other').error.details, 'column_not_found');
  assert.equal(rowFiles.cell(null, 'Contract').error.details, 'row_not_found');
});

test('limits and names: the sizes Baserow gives, then the bytes read', () => {
  const files = [{ size: 600 }, { size: 600 }];
  assert.equal(rowFiles.checkLimits(files, 1, 10000).error.details, 'too_many');
  assert.equal(rowFiles.checkLimits(files, 2, 1000).error.details, 'too_large');
  assert.equal(rowFiles.checkLimits(files, 2, 1200), null);
  assert.equal(rowFiles.fileName('../../etc/passwd'), 'passwd');
  assert.equal(rowFiles.fileName('a\u0000b.pdf'), 'ab.pdf');
  assert.equal(rowFiles.fileName('..'), 'file');
  for (const url of ['file:///etc/passwd', 'jar:file:/x!/y', 'ftp://h/x', 'javascript:alert(1)', '//h/x', '/media/x', 'gopher://h']) {
    assert.equal(rowFiles.downloadable(url), false, url);
  }
  assert.equal(rowFiles.downloadable('https://media.example.com/user_files/abc.pdf'), true);
  assert.equal(rowFiles.downloadable('http://baserow:8000/media/user_files/abc.pdf?x=1'), true);
});

test('download: into a new folder c8o-row-files-<random UUID>, stopped and deleted beyond the limit or on a read error', () => {
  const opened = [];
  const open = (url) => { opened.push(url); return stream(Buffer.from(url.endsWith('b.pdf') ? 'bbbbbbbb' : 'aaaa')); };
  const ok = plain(rowFiles.download([{ url: 'https://m/a.pdf', visibleName: 'A.pdf', mimeType: 'application/pdf' }, { url: 'https://m/b.pdf', visibleName: '../B.pdf' }], 100, open));
  assert.match(path.basename(ok.dir), /^c8o-row-files-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.deepEqual(ok.files.map((f) => [path.basename(f.path), f.name, f.size]), [['1_A.pdf', 'A.pdf', 4], ['2_B.pdf', 'B.pdf', 8]]);
  assert.equal(fs.readFileSync(ok.files[1].path, 'utf8'), 'bbbbbbbb');
  // a file larger than the limit is stopped while it is read, the folder deleted
  const before = fs.readdirSync(tmp).length;
  assert.equal(rowFiles.download([{ url: 'https://m/a.pdf', visibleName: 'A' }, { url: 'https://m/b.pdf', visibleName: 'B' }], 10, open).error.details, 'too_large');
  assert.equal(fs.readdirSync(tmp).length, before);
  // a URL that is not http or https is never opened
  opened.length = 0;
  assert.equal(rowFiles.download([{ url: 'file:///etc/passwd', visibleName: 'x' }], 100, open).error.details, 'read_failed');
  assert.deepEqual(opened, []);
  assert.equal(fs.readdirSync(tmp).length, before);
  assert.equal(rowFiles.download([{ url: 'https://m/x', visibleName: 'x' }], 100, () => { throw new Error('HTTP 404'); }).error.details, 'read_failed');
  assert.equal(fs.readdirSync(tmp).length, before);
});

test('RowFilesRead: Private, checked before any read, a read of the source with the scope of a respondent', () => {
  const yaml = read('_c8oProject/sequences/RowFilesRead.yaml');
  assert.match(yaml, /^accessibility: Private\n/);
  assert.match(read('c8oProject.yaml'), /  ↓RowFilesRead \[sequences\.GenericSequence\]: 🗏 sequences\/RowFilesRead\.yaml\n/);
  const at = (header) => yaml.indexOf(header);
  assert.ok(at('↓PlanRowFiles [') < at('↓IfPlanError [') && at('↓IfPlanError [') < at('↓Call_Sequence ['), 'the request is checked before the source');
  const call = yaml.slice(at('↓Call_Sequence ['), at('↓Log_Call_Sequence ['));
  assert.match(call, /sourceSequence: lib_BaseRow\.formscommon_CheckConfigNative\n/);
  assert.match(call, /↓source_kind \[variables\.StepVariable-\d+\]: \n    value: RowFilesRead\n/);
  assert.ok(at('↓IfError [') < at('↓ReadRowFiles ['), 'a refusal of CheckConfigNative stops the read');
  const readStep = yaml.slice(at('↓ReadRowFiles ['), at('↓IfReadError ['));
  assert.match(readStep, /if \(!rowFilesOwner && rowFilesScope == ""\) \{/);
  // a respondent reads through the scope C8Oforms answered and the view of the source
  assert.match(readStep, /!rowFilesOwner && \(baserowRowFiles\.bounded\(rowFilesScope\) \|\| rowFilesView != null\)/);
  assert.match(readStep, /var rowFilesView = sourceViewId\(rowFilesConfig\);/);
  assert.match(readStep, /if \(rowFilesView != null\) \{\n(?:\s+\/\/[^\n]*\n)?\s+pageVars\["view_id"\] = "" \+ rowFilesView;/);
  assert.match(readStep, /"filterExpression": baserowRowFiles\.bounded\(rowFilesScope\) \? rowFilesScope : ""/);
  // every field is read (Baserow refuses a filter on a field an include leaves out), the answer of a native call is a map
  assert.doesNotMatch(readStep, /include_fields/);
  assert.match(readStep, /raw = answer instanceof java\.util\.Map \? answer\.get\("raw"\) : null;/);
  assert.match(readStep, /\("" \+ rowFilesRow\.id\) !== rowFilesPlan\.rowId/);
  assert.match(readStep, /rowFilesToken = null;'?\n/);
  // no single quote in a YAML step written between single quotes, no empty unindented line
  assert.doesNotMatch(yaml, /\n\n/);
});

// The limits checked on the sizes Baserow gives answer the error of checkLimits with its details: C8Oforms tells the
// user "too large" or "too many files" (lib_BaseRow 1.2.0-beta38 answered the whole { error } of checkLimits, so the
// details "undefined" of a 104).
test('ReadRowFiles: files beyond the limits answer too_large or too_many, with their message', () => {
  const { stepProperty } = require('./read-yaml-steps.cjs');
  const step = stepProperty(read('_c8oProject/sequences/RowFilesRead.yaml'), 'ReadRowFiles', 'expression');
  const files = [{ name: 'a.pdf', visible_name: 'A.pdf', url: 'https://files.example/a.pdf', size: 700, mime_type: 'application/pdf' },
    { name: 'b.pdf', visible_name: 'B.pdf', url: 'https://files.example/b.pdf', size: 600, mime_type: 'application/pdf' }];
  const run = (maxCount, maxBytes) => {
    const calls = [];
    const sandbox = vm.createContext({
      java: fakeJava(), log: { warn: (message) => calls.push(['warn', message]) },
      context: { getAuthenticatedUser: () => new String('author') },
      forms_config: new String(JSON.stringify(CONFIG)), published_scope_filter: '', max_search_results: '1000',
      rowFilesAuthorization: new String('JWT abc'),
      rowFilesPlan: rowFiles.plan(CONFIG, '7', 'Contract', maxCount, maxBytes),
      jsonAnswer: (answer) => answer,
      callNative: (requestable, vars) => { calls.push([requestable, vars.row_id]); return { id: 7, Name: 'x', Contract: files }; },
    });
    sandbox.include = (file) => { if (file !== 'js/common.js') { vm.runInContext(read(file), sandbox); } };
    vm.runInContext(step, sandbox);
    return { sandbox, calls };
  };
  for (const [maxCount, maxBytes, details] of [[5, 1000, 'too_large'], [1, 100000, 'too_many']]) {
    const { sandbox, calls } = run(maxCount, maxBytes);
    assert.deepEqual(plain(calls), [['lib_BaseRow.Baserow_API_spec._api_database_rows_table__table_id___row_id___GET_raw', '7']]);
    assert.equal(sandbox.rowFilesResult, null);
    assert.equal(sandbox.rowFilesError.details, details);
    assert.match(sandbox.rowFilesError.message, details === 'too_large' ? /^The files of this row weigh / : /^This row has 2 files, 1 at most\.$/);
  }
  // the error step answers these details and this message (code 104)
  const errorStep = read('_c8oProject/sequences/RowFilesRead.yaml').slice(read('_c8oProject/sequences/RowFilesRead.yaml').indexOf('↓IfReadError ['));
  assert.match(errorStep, /→→: rowFilesError\.details\n/);
  assert.match(errorStep, /→→: rowFilesError\.message\n/);
});
