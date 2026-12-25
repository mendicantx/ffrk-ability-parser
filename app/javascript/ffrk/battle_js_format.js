// Formats battle.js the way the ffrk-js repository stores it: js-beautify 1.15.4 with its
// default options. That gives the same bytes as `js-beautify battle.js -o battle.js`.
//
// In the browser the formatting runs in a Web Worker so the page stays responsive
// (about a second for the 6 MB file). formatJs has no outside references so the Worker
// can be built from its source text.

export const JS_BEAUTIFY_URL = '/vendor/js-beautify-1.15.4.js';

// Runs the vendored js-beautify source with a CommonJS-style `exports` object (its
// footer exports there when there's no AMD `define`) and formats js with the defaults.
export function formatJs(beautifySource, js) {
  const exports = {};
  new Function('exports', 'define', beautifySource)(exports, undefined);
  return exports.js_beautify(js, {});
}

// Resolves to battle.js formatted. Where Workers don't exist (the Node tests) it formats
// in-process.
export async function formatBattleJs(battleJs) {
  const beautifySource = await (await fetch(JS_BEAUTIFY_URL)).text();
  if (typeof Worker === 'undefined') return formatJs(beautifySource, battleJs);

  const source = `const formatJs = ${formatJs.toString()};
onmessage = e => {
  try { postMessage({ ok: true, text: formatJs(e.data.beautifySource, e.data.battleJs) }); }
  catch (err) { postMessage({ ok: false, error: String(err && err.message || err) }); }
};`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = e => (e.data.ok ? resolve(e.data.text) : reject(new Error(e.data.error)));
      worker.onerror = e => reject(new Error(e.message || 'formatting worker failed'));
      worker.postMessage({ beautifySource, battleJs });
    });
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}
