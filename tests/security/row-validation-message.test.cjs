// #number-decimals (C8Oforms 2.4 tester feedback B1): a row Baserow refused for its values (ERROR_REQUEST_BODY_VALIDATION)
// gave the respondent the bare code, or the text of its detail without the column (forms_AddRow, an update): the
// writes of forms_AddRow and forms_AddRowFromData now answer an error whose message names the columns refused and why,
// read from the detail of Baserow by column ("Latitude: Ensure that there are no more than 6 decimal places.").
// #2228: its details are a JSON text {error, primary, columns}: the code of Baserow, the primary column of the table and the
// columns refused and why, so that C8Oforms names the row it could not save (a loop of many rows stopped on "Website: Enter a
// valid value.") with the value of that column among the values it sent. No value of the row is in it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../_c8oProject/sequences', name + '.yaml'), 'utf8');
const writers = ['forms_AddRow', 'forms_AddRowFromData'];

// The ValidationMessage expressions of a sequence, in YAML order, as JavaScript ('' is an escaped quote)
function messageSteps(name) {
  const blocks = read(name).match(/↓ValidationMessage \[steps\.SimpleStep-\d+\]: \n\s*expression: \|\n([\s\S]*?)'\n(?=\s*↓IfValidationMessage)/g) || [];
  return blocks.map((block) => {
    const body = block.replace(/^[\s\S]*?expression: \|\n/, '').split('\n').map((line) => line.trim() === '' ? '' : line.replace(/^\s{4,}(?=\S|\t)/, (indent) => indent.replace(/ /g, ''))).join('\n');
    return body.trim().replace(/^'/, '').replace(/'$/, '').replace(/''/g, "'");
  });
}

// A tiny DOM: an element with a name, attributes and children (elements or texts)
const el = (name, attrs, ...children) => ({
  nodeType: 1, name, attrs: attrs || {}, children,
  getNodeType() { return 1; },
  getNodeName() { return this.name; },
  hasAttribute(key) { return key in this.attrs; },
  getAttribute(key) { return this.attrs[key]; },
  getTextContent() { return this.children.map((child) => (typeof child === 'string' ? child : child.getTextContent())).join(''); },
  getElementsByTagName(tag) {
    const found = [];
    const walk = (node) => node.children.forEach((child) => { if (typeof child !== 'string') { if (child.name === tag) found.push(child); walk(child); } });
    walk(this);
    return list(found);
  },
});
const list = (nodes) => ({ getLength: () => nodes.length, item: (i) => nodes[i] });
const refusal = (code, text) => el('item', { type: 'object' }, el('error', {}, text), el('code', {}, code));
const DECIMALS = 'Ensure that there are no more than 6 decimal places.';

const run = (js, fields) => new Function('validationFields', `var validationMessage;\n${js}\nreturn validationMessage;`)(fields);
// the details the step computes, with the fields of the table (jFields) it read before writing
const details = (js, fields, jFields) => JSON.parse(new Function('validationFields', 'jFields', `var validationMessage, validationDetails;\n${js}\nreturn validationDetails;`)(fields, jFields));
// the answer of Baserow as the write step gives it: <document><error>ERROR_...</error><detail><Column>...</Column></detail></document>
const answered = (code, ...columns) => {
  const link = (parent, children) => children.forEach((child, index) => {
    if (typeof child !== 'string') {
      child.getParentNode = () => parent;
      child.getNextSibling = () => children.slice(index + 1).find((next) => typeof next !== 'string') || null;
    }
  });
  const detail = el('detail', {}, ...columns);
  const document = el('document', {}, typeof code === 'string' ? el('error', {}, code) : code, detail);
  link(document, document.children);
  link(detail, columns);
  document.getFirstChild = () => document.children[0];
  return list(columns);
};

test('each refused write names the columns and why', () => {
  for (const name of writers) {
    const steps = messageSteps(name);
    assert.equal(steps.length, 2, `${name}: an update and an add`);
    for (const js of steps) {
      assert.equal(run(js, list([el('Latitude', { type: 'array' }, refusal('max_decimal_places', DECIMALS))])), `Latitude: ${DECIMALS}`, name);
      assert.equal(run(js, list([
        el('Latitude', {}, refusal('max_decimal_places', DECIMALS)),
        el('Date_de_pose', { originalKeyName: 'Date de pose' }, refusal('invalid', 'Date has wrong format.')),
      ])), `Latitude: ${DECIMALS}; Date de pose: Date has wrong format.`, `${name}: a column that is no XML name`);
      assert.equal(run(js, list([el('non_field_errors', {}, refusal('invalid', 'Invalid data.'))])), 'Invalid data.', name);
      // no detail by column (a text, nothing): no message, the error as before
      assert.equal(run(js, list([])), '', name);
      assert.equal(run(js, null), '', name);
      assert.equal(run(js, list(['The row does not exist.'].map(() => ({ getNodeType: () => 3 })))), '', name);
    }
  }
});

test('the error of a refused write is answered before the former one, which stays for any other error', () => {
  for (const name of writers) {
    const yaml = read(name);
    const ifs = yaml.match(/↓IfValidationMessage \[steps\.IfStep-\d+\]: \n[\s\S]*?↓Return \[steps\.ReturnStep-\d+\]: \n\s*↓Error_structure/g) || [];
    assert.equal(ifs.length, 2, `${name}: the named error, then the former error`);
    for (const block of ifs) {
      assert.match(block, /condition: validationMessage != ""/);
      assert.match(block, /↑mode: JS\n\s*- →→: validationMessage/);
    }
    // the detail read is the one of the write just refused
    const sources = [...yaml.matchAll(/↓ValidationFields \[steps\.SourceStep-\d+\]: \n[\s\S]*?↑value: (\d+)\n[\s\S]*?↑value: \.\/document\/detail\/\*/g)].map((m) => m[1]);
    const writes = [...yaml.matchAll(/↓Call_Sequence\d? \[steps\.SequenceStep-(\d+)\]: \n(?:.*\n){0,3}?\s*sourceSequence: lib_BaseRow\.Table(?:Create|Update)Row\n/g)].map((m) => m[1]);
    assert.deepEqual([...sources].sort(), [...writes].sort(), `${name}: each write reads its own detail`);
  }
});

test('#2228: the details name the code of Baserow, the primary column and the columns refused, never a value', () => {
  const fields = [{ id: 1, name: 'Website', type: 'url', primary: false }, { id: 2, name: 'Name', type: 'text', primary: true }];
  for (const name of writers) {
    for (const js of messageSteps(name)) {
      const website = el('Website', { type: 'array' }, refusal('invalid', 'Enter a valid value.'));
      assert.deepEqual(details(js, answered('ERROR_REQUEST_BODY_VALIDATION', website), fields),
        { error: 'ERROR_REQUEST_BODY_VALIDATION', primary: 'Name', columns: { Website: ['Enter a valid value.'] } }, name);
      // the error as an element with its message, a column that is no XML name, the primary flag as the XML gives it back
      const pose = el('Date_de_pose', { originalKeyName: 'Date de pose' }, refusal('invalid', 'Date has wrong format.'));
      const latitude = el('Latitude', {}, refusal('max_decimal_places', DECIMALS));
      assert.deepEqual(details(js, answered(el('error', {}, el('message', {}, 'ERROR_REQUEST_BODY_VALIDATION')), pose, latitude), [{ name: 'Nom', primary: 'true' }]),
        { error: 'ERROR_REQUEST_BODY_VALIDATION', primary: 'Nom', columns: { 'Date de pose': ['Date has wrong format.'], Latitude: [DECIMALS] } }, name);
      // no fields read, nodes without parent: no primary, no code, the columns still
      assert.deepEqual(details(js, list([el('Website', {}, refusal('invalid', 'Enter a valid value.'))]), undefined),
        { error: '', primary: '', columns: { Website: ['Enter a valid value.'] } }, name);
      assert.deepEqual(details(js, list([el('__proto__', {}, refusal('invalid', 'x'))]), fields), { error: '', primary: 'Name', columns: {} }, name);
    }
  }
});

test('#2228: the error of a refused write gives these details', () => {
  for (const name of writers) {
    const ifs = read(name).match(/↓IfValidationMessage \[steps\.IfStep-\d+\]: \n[\s\S]*?↓Return \[steps\.ReturnStep-\d+\]: \n/g) || [];
    assert.equal(ifs.length, 2, name);
    for (const block of ifs) {
      assert.match(block, /details: \n(?:.*\n){3}\s*- ↑mode: JS\n\s*- →→: validationDetails\n/, name);
    }
  }
});
