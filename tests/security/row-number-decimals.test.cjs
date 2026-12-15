// #number-decimals (C8Oforms 2.4 tester feedback B1): a GPS position (about 15 decimal places) saved into a number column
// of 6 decimal places was refused by Baserow (ERROR_REQUEST_BODY_VALIDATION, "Ensure that there are no more than 6 decimal
// places") and the row was not written. forms_AddRow and forms_AddRowFromData round a number to the decimal places of its
// column, half away from zero, on its decimal text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../_c8oProject/sequences', name + '.yaml'), 'utf8');
const actions = { forms_AddRow: (value) => ({ variable: { resp: { n: { value } } } }), forms_AddRowFromData: (value) => ({ n: value }) };

// The value helpers of each PrepareData copy, then its number case, run as JavaScript (tests/security/row-actions.test.cjs)
function numberCases(name) {
  const shared = (read(name).match(/var fieldErrors = \[\];\n[\s\S]*?(?=\n\s*for \(var key in)/g) || []).map((block) => block.replace(/''/g, "'"));
  const blocks = read(name).match(/case ''number'':[\s\S]*?break;/g) || [];
  assert.equal(shared.length, blocks.length, `${name}: helpers of each number case`);
  return blocks.map((block, i) => {
    const run = new Function('jDoc', 'key', 'obj', 'data', 'log', `${shared[i]}\nswitch ('number') { ${block.replace(/''/g, "'")} } return data;`);
    return (value, places) => run(actions[name](value), 'n', places === undefined ? { name: 'n', type: 'number' } : { name: 'n', type: 'number', number_decimal_places: places }, {}, { warn() {} }).n;
  });
}

test('a number is rounded to the decimal places of its column', () => {
  for (const name of Object.keys(actions)) {
    const cases = numberCases(name);
    assert.equal(cases.length, 2, `${name}: number cases`);
    for (const run of cases) {
      // a GPS position into 6 places, as a number and as a text
      assert.equal(run(45.764043123456789, '6'), '45.764043', name);
      assert.equal(run('4.8356597123456789', '6'), '4.835660', name);
      assert.equal(run('-0.1278059999999', 6), '-0.127806', `${name}: negative, places as a number`);
      // half away from zero on the decimal text: 1.005 is 1.01 (the binary double would give 1.00)
      assert.equal(run('1.005', '2'), '1.01', name);
      assert.equal(run('-1.005', '2'), '-1.01', name);
      assert.equal(run('9.9996', '3'), '10.000', `${name}: carry`);
      assert.equal(run('0.0004', '3'), '0.000', name);
      assert.equal(run('-0.0004', '3'), '0.000', `${name}: no negative zero`);
      assert.equal(run('12.7', '0'), '13', `${name}: a whole number column`);
      assert.equal(run('3,14159', '2'), '3.14', `${name}: a decimal comma`);
      assert.equal(run(1.5e-7, '6'), '0.000000', `${name}: an exponent`);
    }
  }
});

test('a number within the places of its column, or without known places, is sent as before', () => {
  for (const name of Object.keys(actions)) {
    for (const run of numberCases(name)) {
      assert.equal(run(45.76, '6'), 45.76, `${name}: a number keeps its type`);
      assert.equal(run('45.764043', '6'), '45.764043', name);
      assert.equal(run('12', '2'), '12', name);
      assert.equal(run('3,5', '2'), '3.5', name);
      assert.equal(run('45.764043123', undefined), '45.764043123', `${name}: places unknown`);
      assert.equal(run('abc', '2'), 'abc', `${name}: not a number, Baserow says why`);
      assert.equal(run('', '2'), null, `${name}: unanswered`);
      assert.equal(run(0, '2'), 0, `${name}: 0 is an answer`);
    }
  }
});
