const assert = require('node:assert/strict');
const test = require('node:test');

// Escapes keep the expected PT-BR text independent of source-file decoding.
const expected =
  'Acentua\u00e7\u00e3o, cora\u00e7\u00e3o, a\u00e7\u00e3o e revis\u00e3o: ' +
  '\u00e1 \u00e0 \u00e2 \u00e3 \u00e9 \u00ea \u00ed \u00f3 \u00f4 \u00f5 ' +
  '\u00fa \u00fc \u00e7 \u00c1 \u00c9 \u00cd \u00d3 \u00da \u00c7';

test('UTF-8 bytes round-trip preserves exact PT-BR characters', () => {
  const decoded = Buffer.from(expected, 'utf8').toString('utf8');

  assert.equal(decoded, expected);
  assert.deepEqual([...decoded], [...expected]);
});

test('JSON round-trip preserves exact PT-BR characters', () => {
  const decoded = JSON.parse(JSON.stringify({ text: expected })).text;

  assert.equal(decoded, expected);
  assert.deepEqual([...decoded], [...expected]);
});
