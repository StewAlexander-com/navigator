import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

// Much of this source is written many statements to a line. A `//` comment added in the middle of such a line
// silently comments out every statement after it. That has shipped three times (the arrival card's facts, the drone
// marker's position in v0.1.96, the drone's distance line in v0.1.99) and each time the page still loaded and the
// unit tests still passed. This test reads the source and fails if a comment is followed by what looks like code.
test('no comment swallows the code after it on the same line', () => {
  const files = [...readdirSync('src').filter(f => f.endsWith('.js')).map(f => 'src/' + f), ...readdirSync('src/audit').map(f => 'src/audit/' + f)], found = [];
  for (const f of files) readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const m = line.match(/^(.*?[;{})\]]\s*)\/\/ (.*)$/); if (!m) return;
    if ((m[1].match(/[`'"]/g) || []).length % 2) return;   // the slashes are inside a string
    if (/;\s*[\w$.\])'"]+\s*(=[^=]|\()|\);\s*\S|\$\(['"]/.test(m[2])) found.push(`${f}:${i + 1}  ${m[2].slice(0, 90)}`);
  });
  assert.deepEqual(found, [], 'statements after a // on the same line never run');
});
