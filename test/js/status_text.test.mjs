// app/javascript/ffrk/status_text.js on real status configs from the snapshot's battle.js,
// with the sheet lookups stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { snapshot, runBattleJsInVm, ROOT } from './harness.mjs'; // also registers the ffrk/* specifiers

const { describeStatus } = await import('ffrk/status_text');

const underscoreJs = fs.readFileSync(path.join(ROOT, 'public/vendor/underscore-umd-1.13.7.min.js'), 'utf8');
const { conf, statusParams } = await runBattleJsInVm(snapshot().battleJs, underscoreJs);
const keyOf = new Map(Object.entries(conf.STATUS_AILMENTS_TYPE).map(([k, v]) => [v, k]));

// The follow-ups' Other-tab Effects, as the soul breaks' JSON gives them.
const FOLLOW_UPS = {
  31545796: 'Grants [125% ATB 1] to user.',
  31545797: 'Grants [200% ATB 2] to user.',
  31545798: 'Grants [200% ATB 3] to user.',
};
const nameOf = id => describeStatus(statusParams[id], {
  conf,
  selfKey: keyOf.get(id),
  statusKey: saId => keyOf.get(saId),
  statusName: saId => (keyOf.get(saId) === 'TACTICAL_AWAKE_MODE' ? 'Tactical Awoken Mode' : null),
  element: e => e[0] + e.slice(1).toLowerCase(),
  category: c => c,
  abilityName: id => `[${id}]`,
  abilityEffects: id => FOLLOW_UPS[id],
  characterName: raw => raw.split('_').map(w => w[0] + w.slice(1).toLowerCase()).join(' '),
})?.name;

test('a Tactical ATB status that triggers every time is a Quick Cycle; one removed after triggering is a Follow-Up', () => {
  assert.equal(nameOf(55763), 'Lightning 125% ATB Quick Cycle (Tactical)');
  assert.equal(nameOf(56127), 'Ice 200% ATB 2 Follow-Up (Tactical)');
  assert.equal(nameOf(56010), 'Ice 200% ATB 3 Follow-Up (Tactical)');
  assert.equal(nameOf(56134), 'Earth 200% ATB 2 Follow-Up (Tactical)');
  // A Tactical Chase Mode, which casts a Battle Strike twice, isn't one: it's named from its key.
  assert.equal(nameOf(56726), 'Tactical Chase Mode: Cloud (Dark)');
});
