# Vendored scripts

Loaded by the app's own scripts in a Web Worker, never as page `<script>` tags.

| File | Used by | Source | SHA-512 (matches cdnjs SRI) |
|---|---|---|---|
| `underscore-umd-1.13.7.min.js` | the battle.js Worker (`app/javascript/ffrk/battle_runtime.js`) | https://cdnjs.cloudflare.com/ajax/libs/underscore.js/1.13.7/underscore-umd-min.js | `sha512-dvWGkLATSdw5qWb2qozZBRKJ80Omy2YN/aF3wTUVC5+D1eqbA+TjWpPpoj8vorK5xGLMa2ZqIeWCpDZP/+pQGQ==` |
| `js-beautify-1.15.4.js` | the dashboard's "Download formatted battle.js" (`app/javascript/ffrk/battle_js_format.js`) | https://cdnjs.cloudflare.com/ajax/libs/js-beautify/1.15.4/beautify.js (MIT) | `sha512-xfwmhDzMhK2tFmb0MJNU9KJRrlcuyWgt1yTT15A2o3FLInYe5mmXXr7ANuNIaL8hz+yySOmktYG1Aux6maTwaw==` |

battle.js was built against underscore 1.x; the Worker gives it this copy as `_` and the `underscore` AMD module.

js-beautify 1.15.4 with its default options is what the ffrk-js repository uses for its copy of battle.js, so the download matches that file byte for byte. Changing the version changes the output: `test/js/battle-js-format.test.mjs` pins it.
