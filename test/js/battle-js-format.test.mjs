// The dashboard's "Download formatted battle.js" (app/javascript/ffrk/battle_js_format.js)
// must give the same bytes as the ffrk-js repository, which formats battle.js with
// `js-beautify battle.js -o battle.js` (js-beautify 1.15.4, default options).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { snapshot, ROOT } from './harness.mjs';
import { formatJs, formatBattleJs, JS_BEAUTIFY_URL } from '../../app/javascript/ffrk/battle_js_format.js';

const beautifySource = fs.readFileSync(path.join(ROOT, 'public', JS_BEAUTIFY_URL), 'utf8');

test('formats with js-beautify defaults', () => {
  assert.equal(formatJs(beautifySource, 'define("a",["b"],function(b){if(b){return 1}else{return 2}});'),
    'define("a", ["b"], function(b) {\n    if (b) {\n        return 1\n    } else {\n        return 2\n    }\n});');
});

// Recorded on 2026-12-25 from the snapshot's battle.js. The same code formats the
// 2026-12-25 battle.js byte-for-byte as ffrk-js commit 87ec3a4 has it. A different hash
// means the vendored js-beautify or the snapshot changed.
test('formats the snapshot battle.js as the ffrk-js repository does', () => {
  const formatted = formatJs(beautifySource, snapshot().battleJs);
  assert.equal(crypto.createHash('sha256').update(formatted).digest('hex'),
    'fe76fe01e9e7e913704b3e185673bfdf2e311ce51af2a60bbd9b454057faebd3');
});

test('formatBattleJs fetches the vendored beautifier', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(url, JS_BEAUTIFY_URL);
    return { text: async () => beautifySource };
  };
  try {
    assert.equal(await formatBattleJs('var a=1'), 'var a = 1');
  } finally {
    globalThis.fetch = realFetch;
  }
});
