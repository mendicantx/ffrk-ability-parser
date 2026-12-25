// Describes a status from its game config (from ffrk/battle_runtime) in the Status
// sheet's wording: one clause per effect, joined with ", " (docs/decisions.md
// "Describing statuses from game data"). A status is described only when every one
// of its effects is understood — no partial text.
//
// ctx: {
//   conf,                // battle.js Conf tables
//   element(key),        // ELEMENT_TYPE key → display name ('FIRE' → 'Fire')
//   category(key),       // ABILITY_CATEGORY_ID key → display name ('BLACK_MAGIC' → 'Black Magic')
//   statusName(id),      // status id → sheet name (for "removed if the user hasn't [X]")
//   abilityName(id),     // ability id → name (for ability-specific effects)
//   abilityNameFrom(id, source), // the Other-tab name of ability id listed under source
//   abilitySources(id),  // the Other-tab Sources ability id is listed under
//   abilityEffects(id),  // the Other-tab Effects of ability id
//   statusKey(id),       // status id → STATUS_AILMENTS_TYPE key
//   statusId(key),       // STATUS_AILMENTS_TYPE key → status id
//   selfKey,             // this status's STATUS_AILMENTS_TYPE key
//   statusParams(key),   // another status's game config
//   characterName(raw),  // coded name words ('FRIONIEL') → sheet character name ('Firion')
//   followUps(source),   // Other-tab ability names whose Source is source
//   followUpEffects(source), // the Effects of those Other-tab rows
// }

import { jobName, realmName } from 'ffrk/names';

const nameOf = (table, value) => Object.keys(table ?? {}).find(k => table[k] === value) ?? null;

// "A", "A and B", "A, B and C" (or "or").
function joinList(items, word) {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
}

// The abilities an abilityCondition applies to, e.g. "Fire", "Water and Holy",
// "Black Magic and Witch" — or null when the condition has parts we don't phrase.
// word '/' gives elements only, slash-joined ("Water/Holy").
function conditionSubject(cond, ctx, word = 'and') {
  if (!cond) return '';
  const known = new Set(['elementId', 'anyElementIds', 'categoryId', 'anyCategoryIds', 'isAbility', 'hasDamage']);
  if (Object.keys(cond).some(k => !known.has(k))) return null;
  const elements = [].concat(cond.elementId ?? cond.anyElementIds ?? []).sort((a, b) => a - b)
    .map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id)));
  const categories = [].concat(cond.categoryId ?? cond.anyCategoryIds ?? [])
    .map(id => ctx.category(nameOf(ctx.conf.ABILITY_CATEGORY_ID, id)));
  if (elements.length && categories.length) return null;
  if (word === '/') return elements.length ? elements.join('/') : null;
  return joinList(elements.length ? elements : categories, word);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "[125% ATB 1]" from an Other-tab Effects cell that only grants statuses to the user
// ("Grants [125% ATB 1] to user."), else null.
function grantsToUser(effects) {
  const m = /^Grants ((?:\[[^\]]+\](?:, | and )?)+) to (?:the )?user\.?$/.exec(effects ?? '');
  return m ? m[1] : null;
}
const percent = factor => factor - 100;
// castTimeFactor at or above this is instant cast.
const INSTANT_CAST = 10000000;

// "after using a Fire ability" / "after using two Fire abilities" (the sheet writes "a"
// before vowels too).
const COUNT_WORDS = { 1: 'a', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight' };

// One clause per effect type; each returns null when it can't phrase the effect.
const EFFECTS = {
  // Follow-ups that cast one ability: "Casts Retsu after using two Wind abilities".
  // In a Tactical status or a Crystal Force chase, a follow-up whose Other-tab row only
  // grants statuses to the user is described by what it grants: "Grants [125% ATB 1] after
  // using a Lightning ability". Elsewhere (Super Flash, Chain Force, Pursuit modes) the
  // sheet names the follow-up.
  // executerCondition { isValidSaId } only limits the follow-up to while the user has
  // a status; the "removed if …" clause already says so.
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    const known = new Set(['key', 'type', 'chaseType', 'abilityCondition', 'abilityUseCountCondition', 'chaseAbilityId', 'chaseAbilityDoneCountForIsDone', 'executerCondition']);
    if (e.chaseAbilityId == null || Object.keys(e).some(k => !known.has(k))) return null;
    if (e.executerCondition && Object.keys(e.executerCondition).some(k => k !== 'isValidSaId')) return null;
    const uses = e.abilityUseCountCondition?.multiple ?? 1;
    if (Object.keys(e.abilityUseCountCondition ?? {}).some(k => k !== 'multiple') || !COUNT_WORDS[uses]) return null;
    const name = ctx.abilityName(e.chaseAbilityId);
    const subject = conditionSubject(e.abilityCondition, ctx, 'or');
    if (!name || !subject) return null;
    const limit = e.chaseAbilityDoneCountForIsDone;
    if (limit != null && !COUNT_WORDS[limit]) return null;
    const removed = limit != null ? `, removed after triggering ${limit === 1 ? 'once' : `${COUNT_WORDS[limit]} times`}` : '';
    const after = `after using ${COUNT_WORDS[uses]} ${subject} ${uses === 1 ? 'ability' : 'abilities'}${removed}`;
    const grants = ctx.inlinesGrants ? grantsToUser(ctx.abilityEffects?.(e.chaseAbilityId)) : null;
    return grants ? `Grants ${grants} ${after}` : `Casts ${name} ${after}`;
  },
  // Follow-ups on another ally's ability: "Casts Turks Flurry after another ally uses a Fire or
  // Lightning ability, removed after triggering six times", "… after another V ally uses an
  // ability", "… after another ally uses a damaging ability" (docs/decisions.md "Chases on
  // allies' abilities"). The ability is always named: its grants go to whoever it targets.
  // "Casts Midnight Passage when any Damage Reduction Barrier is removed", as about 25 Status rows
  // read (2026-12-05). Only without a limit or a condition of its own; the limited ones word
  // their limit by family.
  REGISTER_CHASE_ABILITY_WHEN_CONSUME_DAMAGE_REDUCTION_BARRIER: (e, ctx) => {
    if (e.chaseAbilityId == null || Object.keys(e).some(k => !['key', 'type', 'chaseAbilityId'].includes(k))) return null;
    return `Casts ${ctx.abilityName(e.chaseAbilityId)} when any Damage Reduction Barrier is removed`;
  },
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE_REACT_ALL_ACTOR: (e, ctx) => {
    const known = new Set(['key', 'type', 'abilityCondition', 'targetActorCondition', 'isAbilityOwner', 'chaseAbilityId', 'chaseAbilityDoneCountForIsDone', 'executerCondition']);
    if (e.chaseAbilityId == null || e.isAbilityOwner !== false || Object.keys(e).some(k => !known.has(k))) return null;
    if (e.executerCondition && Object.keys(e.executerCondition).some(k => k !== 'isValidSaId')) return null;
    const who = e.targetActorCondition?.all ?? {};
    if (Object.keys(e.targetActorCondition ?? {}).some(k => k !== 'all') || Object.keys(who).some(k => !['isBuddy', 'buddySeriesId'].includes(k))) return null;
    const realm = who.buddySeriesId != null ? realmName(nameOf(ctx.conf.SERIES_ID, who.buddySeriesId)) : '';
    if (who.buddySeriesId != null && !realm) return null;
    const cond = e.abilityCondition ?? {};
    const rest = Object.keys(cond).filter(k => k !== 'isAbility' && k !== 'hasDamage');
    const subject = rest.length ? conditionSubject(Object.fromEntries(rest.map(k => [k, cond[k]])), ctx, 'or') : '';
    if (subject == null || (rest.length && !subject)) return null;
    const what = subject ? `${/^[AEIOU]/.test(subject) ? 'an' : 'a'} ${subject} ability`
      : cond.hasDamage ? 'a damaging ability' : 'an ability';
    const limit = e.chaseAbilityDoneCountForIsDone;
    if (limit != null && !COUNT_WORDS[limit]) return null;
    const removed = limit != null ? `, removed after triggering ${limit === 1 ? 'once' : `${COUNT_WORDS[limit]} times`}` : '';
    return `Casts ${ctx.abilityName(e.chaseAbilityId)} after another ${realm ? `${realm} ` : ''}ally uses ${what}${removed}`;
  },
  // "Increase ATB charge speed by x2.00"
  INCREASE_ATB_TIME_FACTOR: e => (e.atbTimeFactor == null || e.abilityCondition ? null
    : `Increase ATB charge speed by x${e.atbTimeFactor >= INSTANT_CAST ? '9999999' : (e.atbTimeFactor / 100).toFixed(2)}`),
  INCREASE_ELEMENT_ATK: (e, ctx) => {
    const subject = conditionSubject({ elementId: e.elementId }, ctx);
    if (!subject) return null;
    return e.level < 0 ? `Reduces ${subject} damage dealt by ${-e.level * 10}%` : `Increases ${subject} damage dealt by ${e.level * 10}%`;
  },
  INCREASE_ELEMENT_DEF: (e, ctx) => {
    const subject = conditionSubject({ elementId: e.elementId }, ctx);
    return subject ? `${subject} Resistance ${e.level < 0 ? '-' : '+'}${Math.abs(e.level) * 10}%` : null;
  },
  // "Dark abilities trigger 1 additional time, removed after triggering two times" (Tactical
  // multicasts with a limit; describeStatus joins the limit with "or if the character hasn't
  // [Tactical Awoken Mode]"), or on one use only: "the third Dark ability used triggers 5
  // additional times" (abilityUseCountCondition, counted from when the status is set).
  REGISTER_SEQ_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    if (e.registerProbability != null && e.registerProbability !== 100) return null;
    const limit = e.seqAbilityDoneCountForIsDone;
    if (limit != null && !COUNT_WORDS[limit]) return null;
    const use = e.abilityUseCountCondition;
    if (use && (Object.keys(use).join() !== 'equal' || !ORDINALS[use.equal])) return null;
    const subject = conditionSubject(e.abilityCondition, ctx, 'or');
    if (!subject) return null;
    const repeat = e.repeatNum ?? 1;
    const times = `${repeat} additional time${repeat === 1 ? '' : 's'}`;
    const text = use ? `The ${ORDINALS[use.equal]} ${subject} ability used triggers ${times}` : `${subject} abilities trigger ${times}`;
    return text + (limit != null ? `, removed after triggering ${limit === 1 ? 'once' : `${COUNT_WORDS[limit]} times`}` : '');
  },
  INCREASE_CAST_TIME_FACTOR: (e, ctx) => {
    if (e.castTimeFactor == null) return null;
    const cond = e.abilityCondition ?? {};
    const hasElements = cond.elementId != null || cond.anyElementIds != null;
    const instant = e.castTimeFactor >= INSTANT_CAST;
    const subject = hasElements && !instant ? conditionSubject(cond, ctx, '/') : conditionSubject(cond, ctx);
    if (!subject) return null;
    if (instant) return `Instant cast speed for ${subject}%NOUN%${cond.isAbility || !hasElements ? 'abilities' : 'attacks'}`;
    // %NOUN% marks where the noun goes: "while in X" variants drop it (see describeStatus).
    return `Cast speed x${(e.castTimeFactor / 100).toFixed(2)} for ${subject}%NOUN%${cond.isAbility || !hasElements ? 'abilities' : 'attacks'}`;
  },
  INCREASE_DAMAGE_THRESHOLD_LV: (e, ctx) => {
    const amount = e.damageThresholdLv * 10000;
    const cond = e.abilityCondition;
    if (!cond) return `Increases the damage/healing cap by ${amount}`;
    if (cond.abilityId != null && Object.keys(cond).length === 1) {
      const name = ctx.abilityName(cond.abilityId);
      return name ? `Increases the damage cap by ${amount} for ${name}` : null;
    }
    const elements = [].concat(cond.elementId ?? cond.anyElementIds ?? []);
    if (elements.length === 9) return `Increases the damage/healing cap for all elemental attacks by ${amount}`;
    const subject = conditionSubject(cond, ctx, 'or');
    return subject ? `Increases the damage/healing cap for ${subject} attacks by ${amount}` : null;
  },
  INCREASE_EXECUTED_DAMAGE: (e, ctx) => {
    // summationDamageFactor (Resonance) is the added percentage itself.
    const factor = e.damageFactor ?? e.maximumDamageFactor ?? (e.summationDamageFactor != null ? 100 + e.summationDamageFactor : null);
    if (factor == null || e.generalValueKey) return null;
    const cond = e.abilityCondition ?? {};
    if (cond.hasWeakness && Object.keys(cond).every(k => k === 'hasWeakness' || k === 'hasDamage')) {
      return `Increases damage dealt by ${percent(factor)}% when exploiting elemental weaknesses`;
    }
    if (cond.isAbility) {
      const subject = conditionSubject(cond, ctx, e.summationDamageFactor != null ? 'and' : 'or');
      return subject ? `${subject} abilities deal ${percent(factor)}% more damage` : null;
    }
    // Attacks of any kind: "Ranged attacks deal 30% more damage", "Fire, …, Dark and Poison attacks deal …"
    if (cond.isIndirectAttack && Object.keys(cond).every(k => ['isIndirectAttack', 'hasDamage'].includes(k))) {
      return `Ranged attacks deal ${percent(factor)}% more damage`;
    }
    if (cond.hasDamage && (cond.anyElementIds || cond.elementId) && Object.keys(cond).every(k => ['hasDamage', 'anyElementIds', 'elementId'].includes(k))) {
      const subject = conditionSubject(cond, ctx, 'and');
      return subject ? `${subject} attacks deal ${percent(factor)}% more damage` : null;
    }
    return null;
  },
  // "Ignores 50% of the target's DEF and RES"; "Fire abilities ignore 30% of the target's DEF and RES"
  DEF_AND_MDEF_PENETRATION: (e, ctx) => {
    if (e.penetrationFactorMapType == null) return null;
    if (!e.abilityCondition) return `Ignores ${e.penetrationFactorMapType}% of the target's DEF and RES`;
    const subject = conditionSubject(e.abilityCondition, ctx, 'or');
    return subject ? `${subject} abilities ignore ${e.penetrationFactorMapType}% of the target's DEF and RES` : null;
  },
  // "White Magic abilities restore 5% more HP"
  INCREASE_EXECUTED_HEAL: (e, ctx) => {
    const pct = e.summationDamageFactor ?? (e.damageFactor != null ? percent(e.damageFactor) : null);
    const cond = e.abilityCondition ?? {};
    const subject = cond.isAbility ? conditionSubject(Object.fromEntries(Object.entries(cond).filter(([k]) => k !== 'hasHeal')), ctx, 'or') : null;
    return pct != null && subject && !e.generalValueKey ? `${subject} abilities restore ${pct}% more HP` : null;
  },
  // "Critical chance =10%"
  INCREASE_CRITICAL_RATE: e => (e.rate == null || e.abilityCondition || e.generalValueKey ? null : `Critical chance =${e.rate}%`),
  // "Increases damage dealt by 5/10/15/20/25/30% at Dark Elemental Buff Level 1/2/3/4/5/6":
  // each step of the element's attack buff (10%, 20%, …) picks the next factor.
  INCREASE_EXECUTED_DAMAGE_BY_ELEMENT_ATK_ATTRIBUTE: (e, ctx) => {
    const elements = [].concat(e.elementIds ?? e.elementId ?? []).map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id)));
    if (!elements.length || !e.damageFactors?.length || Object.keys(e.abilityCondition ?? {}).some(k => k !== 'hasDamage')) return null;
    return `Increases damage dealt by ${e.damageFactors.map(percent).join('/')}% at ${joinList(elements, 'or')} Elemental Buff Level ${e.damageFactors.map((_, i) => i + 1).join('/')}`;
  },
};

// ─── Names ───────────────────────────────────────────────────────────────────
// Sheet names for single-effect statuses, e.g. "Buff Fire 20% (5s)", "Dualcast Fire,
// Dark 1", "Water/Holy Ability Quick Cast 1", "Fire, Holy Ability +15% Boost 3".
// The trailing number is the turn count; "(Tactical)" marks Tactical Awoken Mode.

// 5: the sheet's one such status, 3039 "Exacast Earth, Holy 1".
const MULTICAST = { 1: 'Dualcast', 2: 'Triplecast', 3: 'Quadracast', 4: 'Pentacast', 5: 'Exacast' };
const ORDINALS = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' };
const ALL_ELEMENTS = 9;

function elementNames(cond, ctx) {
  return [].concat(cond?.elementId ?? cond?.anyElementIds ?? []).sort((a, b) => a - b)
    .map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id)));
}
function categoryNames(cond, ctx) {
  return [].concat(cond?.categoryId ?? cond?.anyCategoryIds ?? [])
    .map(id => ctx.category(nameOf(ctx.conf.ABILITY_CATEGORY_ID, id)));
}

const NAMES = {
  // "200% ATB 1", "Instant ATB 2", "125% ATB (Synchro)", "200% ATB" (timed)
  INCREASE_ATB_TIME_FACTOR: (e, ctx, t) => (e.atbTimeFactor == null || e.abilityCondition ? null
    : `${e.atbTimeFactor >= INSTANT_CAST ? 'Instant' : `${e.atbTimeFactor}%`} ATB${t.suffix}`),
  // A Tactical follow-up that grants an ATB boost every time: "Lightning, Dark 125% ATB Quick
  // Cycle (Tactical)". One removed after a number of triggers is a "Follow-Up", named with
  // what it grants: "Ice 200% ATB 2 Follow-Up (Tactical)", "Holy 200% ATB 2, Instant Cast 2
  // Follow-Up (Tactical)" (docs/decisions.md, "Tactical ATB statuses").
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE: (e, ctx, t) => {
    const grants = grantsToUser(ctx.abilityEffects?.(e.chaseAbilityId)) ?? '';
    const elements = elementNames(e.abilityCondition, ctx);
    if (!t.tactical || !elements.length) return null;
    if (e.chaseAbilityDoneCountForIsDone != null) {
      // A Tactical Chase Mode casts a Battle Strike: "Tactical Chase Mode: Cloud (Dark)".
      if (/^CHASE_MODE_FOR_BATTLE_ATTACK_/.test(ctx.selfKey ?? '')) return null;
      const names = [...grants.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]);
      return /^(?:\d+%|Instant) ATB \d+$/.test(names[0] ?? '') ? `${elements.join(', ')} ${names.join(', ')} Follow-Up (Tactical)` : null;
    }
    const atb = /^\[((?:\d+%|Instant) ATB) \d+\]$/.exec(grants);
    return atb ? `${elements.join(', ')} ${atb[1]} Quick Cycle (Tactical)` : null;
  },
  INCREASE_ELEMENT_ATK: (e, ctx, t) => t.seconds && e.level
    ? `${e.level < 0 ? 'Debuff' : 'Buff'} ${elementNames(e, ctx).join(', ')} ${Math.abs(e.level) * 10}% (${t.seconds}s)` : null,
  INCREASE_ELEMENT_DEF: (e, ctx, t) => t.seconds && e.level
    ? `${e.level < 0 ? 'Imperil' : 'Resist'} ${elementNames(e, ctx).join(', ')} ${Math.abs(e.level) * 10}% (${t.seconds}s)` : null,
  REGISTER_SEQ_ABILITY_WHEN_ABILITY_DONE: (e, ctx, t) => {
    const elements = elementNames(e.abilityCondition, ctx);
    const what = elements.length === ALL_ELEMENTS ? 'Prismatic' : elements.join(', ') || categoryNames(e.abilityCondition, ctx).join(', ');
    // A Tactical one with a limit adds it: "Dualcast Dark (Tactical) 2" (11 of the 20 rows).
    const limit = t.tactical && e.seqAbilityDoneCountForIsDone ? ` ${e.seqAbilityDoneCountForIsDone}` : '';
    // One that waits for the Nth use names it before the element, nothing but "(Tactical)" in
    // the parentheses: "Exacast 3rd Dark (Tactical) 1".
    const use = e.abilityUseCountCondition?.equal;
    const nth = use != null ? `${use}${{ 1: 'st', 2: 'nd', 3: 'rd' }[use] ?? 'th'} ` : '';
    return MULTICAST[e.repeatNum] && what ? `${MULTICAST[e.repeatNum]} ${nth}${what}${t.suffix}${limit}` : null;
  },
  INCREASE_CAST_TIME_FACTOR: (e, ctx, t) => {
    const speed = e.castTimeFactor === 200 ? 'Quick Cast' : e.castTimeFactor >= INSTANT_CAST ? 'Instant Cast' : null;
    if (!speed) return null;
    const cond = e.abilityCondition ?? {};
    const elements = elementNames(cond, ctx);
    // Tactical Awoken Mode versions read "Fire, Wind Quick Cast (Tactical)".
    if (t.tactical) return elements.length ? `${elements.join(', ')} ${speed}${t.suffix}` : null;
    const what = (elements.length ? elements : categoryNames(cond, ctx)).join('/');
    if (!what) return null;
    return `${what}${cond.isAbility || !elements.length ? ' Ability' : ''} ${speed}${t.suffix || t.timeSuffix}`;
  },
  INCREASE_EXECUTED_DAMAGE: (e, ctx, t) => {
    const cond = e.abilityCondition ?? {};
    // Resonance: "Fire Resonance +5% Boost" (no duration in the name)
    if (e.summationDamageFactor != null) {
      const list = [...elementNames(cond, ctx), ...categoryNames(cond, ctx)];
      const what = list.length > 1 ? `(${list.join('/')})` : list[0];
      return what ? `${what} Resonance +${e.summationDamageFactor}% Boost` : null;
    }
    const pct = (e.damageFactor ?? e.maximumDamageFactor) - 100;
    const when = t.suffix || t.timeSuffix;
    if (cond.hasWeakness) return `Weakness +${pct}% Boost${when}`;
    if (cond.isIndirectAttack) return `Ranged +${pct}% Boost${when}`;
    const elements = elementNames(cond, ctx);
    if (!cond.isAbility && elements.length === ALL_ELEMENTS) return `Prismatic +${pct}% Boost${when}`;
    if (elements.length) return `${elements.join(', ')} Ability +${pct}% Boost${when}`;
    const categories = categoryNames(cond, ctx);
    return categories.length ? `${categories.join(', ')} +${pct}% Boost${when}` : null;
  },
  INCREASE_DAMAGE_THRESHOLD_LV: (e, ctx, t) => {
    const amount = e.damageThresholdLv * 10000;
    if (!e.abilityCondition) return `Damage Cap +${amount}${t.suffix}`;
    const elements = elementNames(e.abilityCondition, ctx);
    if (!elements.length) return null;
    return `${elements.length === ALL_ELEMENTS ? 'Prismatic' : elements.join(', ')} Damage Cap +${amount}${t.suffix}`;
  },
  // "Dancer Healing Resonance +5% Boost"
  INCREASE_EXECUTED_HEAL: (e, ctx) => {
    const what = [...elementNames(e.abilityCondition, ctx), ...categoryNames(e.abilityCondition, ctx)].join(', ');
    return e.summationDamageFactor != null && what ? `${what} Healing Resonance +${e.summationDamageFactor}% Boost` : null;
  },
  // "10% Critical 3"
  INCREASE_CRITICAL_RATE: (e, ctx, t) => (e.rate == null || e.abilityCondition ? null : `${e.rate}% Critical${t.suffix || t.timeSuffix}`),
  // "Dark Buff Damage Boost (15s)", "Holy, Water Buff Damage Boost (15s)"
  INCREASE_EXECUTED_DAMAGE_BY_ELEMENT_ATK_ATTRIBUTE: (e, ctx, t) => {
    const elements = [].concat(e.elementIds ?? e.elementId ?? []).map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id)));
    return elements.length ? `${elements.join(', ')} Buff Damage Boost${t.suffix || t.timeSuffix}` : null;
  },
  // "Fire, Lightning, Earth Ability DEF and RES 30% Piercing (Tactical)"
  DEF_AND_MDEF_PENETRATION: (e, ctx, t) => {
    if (!e.abilityCondition) return `DEF and RES ${e.penetrationFactorMapType}% Piercing${t.suffix || t.timeSuffix}`;
    const elements = elementNames(e.abilityCondition, ctx);
    const what = elements.length === ALL_ELEMENTS ? 'Prismatic' : elements.join(', ');
    return elements.length ? `${what} Ability DEF and RES ${e.penetrationFactorMapType}% Piercing${t.suffix || t.timeSuffix}` : null;
  },
};

// The turn count shared by effects that end the status when used up (countForIsDone).
function effectTurns(effects) {
  const counts = [...new Set((effects ?? []).map(e => e.countForIsDone))];
  return counts.length === 1 && counts[0] != null ? counts[0] : null;
}

function statusNameFor(params, ctx) {
  // "Tactical Chase Mode: Ignis", "Tactical Chase Mode: Cloud (Dark)": the character in the key,
  // with its element(s) when the key names them, as 6 of the 7 such rows do (Queen's leaves
  // Lightning out). Keys with more than a character and elements (RS, ALL) aren't named here.
  const chase = /^CHASE_MODE_FOR_BATTLE_ATTACK_(.+)$/.exec(ctx.selfKey ?? '');
  if (chase) {
    if (/(^|_)(RS|ALL)(_|$)/.test(chase[1])) return null;
    const { character, elements } = modeOwner(ctx.selfKey, 'CHASE_MODE_FOR_BATTLE_ATTACK_', ctx);
    return `Tactical Chase Mode: ${character}${elements.length ? ` (${elements.join(', ')})` : ''}`;
  }
  if (params.effects.length !== 1) return null;
  const allDone = (params.durations ?? []).some(d => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d.type) === 'UNSET_WHEN_ALL_EFFECTS_ARE_DONE');
  const turn = (params.durations ?? []).find(d => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d.type) === 'TURN')?.turn
    ?? (allDone ? effectTurns(params.effects) : null);
  const synchro = (params.durations ?? []).some(d => d.saId != null && ctx.statusKey?.(d.saId) === 'SYNCHRO_MODE');
  const time = (params.durations ?? []).find(d => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d.type) === 'TIME')?.time;
  const tactical = (params.durations ?? []).some(d => d.saId != null && ctx.statusKey?.(d.saId) === 'TACTICAL_AWAKE_MODE');
  const seconds = time ? time / 1000 : null;
  const timing = { suffix: turn ? ` ${turn}` : tactical ? ' (Tactical)' : synchro ? ' (Synchro)' : '', seconds, timeSuffix: seconds ? ` (${seconds}s)` : '', tactical };
  const e = params.effects[0];
  return NAMES[nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type)]?.(e, ctx, timing) ?? null;
}

// Modes whose statuses the sheet ends with "removed if the user hasn't [X]" (every row for
// Crystal Force, Extra and Master Mode). Other modes say "character"; Tactical depends on the text.
const USER_REMOVAL_MODES = new Set(['Crystal Force Mode', 'Extra Mode', 'Master Mode']);

// The status's Default Duration and any ", removed if …" suffix.
function describeDurations(durations, ctx, effects = []) {
  let duration = '-';
  const suffixes = [];
  for (const d of durations ?? []) {
    const type = nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d.type);
    if (type === 'TURN' && d.turn != null) duration = plural(d.turn, 'turn');
    else if (type === 'UNSET_WHEN_ALL_EFFECTS_ARE_DONE') {
      // Ends when its effects are used up: "200% ATB 1" lasts 1 turn.
      const turns = effectTurns(effects);
      if (turns == null) return null;
      duration = plural(turns, 'turn');
    }
    else if (type === 'TIME' && d.time != null) duration = plural(d.time / 1000, 'second');
    else if (type === 'USNET_WHEN_SPECIFIC_SA_UNSET' && d.saId != null) {
      const name = ctx.statusName(d.saId);
      if (!name) return null;
      suffixes.push({ removedUnless: name });
    } else if (type === 'UNSET_WHEN_SPECIFIC_EFFECT_IS_DONE') {
      // Ends when an effect finishes (e.g. after N follow-ups) — the effect's own text says so.
      // A multicast's limit is its Default Duration in turns, as all 20 Tactical rows have it.
      const seq = effects.find(e => e.key === d.effectKey)?.seqAbilityDoneCountForIsDone;
      if (seq != null && duration === '-') duration = plural(seq, 'turn');
    } else return null;
  }
  return { duration, suffixes };
}

// ─── Mode families ────────────────────────────────────────────────────────────
// Modes bundle several effects that the sheet describes as one sentence. Each family
// is recognised by its effects and composed in the sheet's own wording.

const effectName = (e, ctx) => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type);
const ELEMENT_KEYS = ['FIRE', 'ICE', 'LIGHTNING', 'EARTH', 'WIND', 'WATER', 'HOLY', 'DARK', 'POISON'];

// "MASTER_BUDDY_MODE_VIVI_ICE_LIGHTNING" → { character: 'Vivi', elements: ['Ice', 'Lightning'] }
// A second mode for the same character ends in a roman numeral: "RINOA_II" → 'Rinoa II'.
function modeOwner(key, prefix, ctx) {
  // KOKI marks a second version of a character's mode; the sheet doesn't show it.
  const words = key.slice(prefix.length).split('_').filter(w => w !== 'KOKI');
  const numeral = words.length > 1 && /^(II|III|IV)$/.test(words[words.length - 1]) ? ` ${words.pop()}` : '';
  const elements = [];
  while (words.length > 1 && ELEMENT_KEYS.includes(words[words.length - 1])) elements.unshift(ctx.element(words.pop()));
  return { character: ctx.characterName(words.join('_')) + numeral, elements };
}

// Master Mode: <character> — "Casts [Star Strike: X] every 2s (max 5), grants Damage Cap
// +20000/…/+70000 after 0/…/5 chases, casts [North Star: …] after 15s, removed if user
// hasn't Master Mode". Instant cast, SB cost and a Hero Boost that ramps with the Star
// Strikes belong to the base [Master Mode] status's row, so they're left out here as in the
// sheet; a flat cap reads "grants Damage Cap +40000", a flat Hero Boost "sets Hero Boost
// level to 5".
const MASTER_EFFECTS = new Set(['COUNT_ABILITY_DONE', 'REGISTER_CHASE_ABILITY_WHEN_AFTER_TIME_EXCEED', 'INCREASE_DAMAGE_THRESHOLD_LV',
  'INCREASE_CAST_TIME_FACTOR', 'REDUCE_CONSUME_POINT', 'IS_DONE_EFFECTS_WHEN_SPECIFIC_EFFECT_KEYS', 'BUDDY_ENHANCE',
  'REGISTER_CHASE_ABILITY_WHEN_EXISTS_CONDITIONAL_ACTOR']);

// "if any enemy gains a DEF/RES/MND buff" / "if the user gains an ATK/DEF/MAG/RES debuff",
// from a follow-up's condition on stat buffs or debuffs (PARAM_ID_OF ids).
function statChangeCondition(e, ctx) {
  const enemies = e.targetActorCondition?.all?.isEnemy ? e.targetActorCondition.all : null;
  const cond = enemies?.upParamsNum ? { who: 'any enemy', kind: 'buff', ids: enemies.upParamsNum.paramIds }
    : e.executerCondition?.downParamsNum ? { who: 'the user', kind: 'debuff', ids: e.executerCondition.downParamsNum.paramIds } : null;
  if (!cond) return null;
  const stats = cond.ids.map(id => STAT_NAMES[nameOf(ctx.conf.PARAM_ID_OF, id)]);
  if (stats.some(s => !s)) return null;
  return `if ${cond.who} gains ${/^[AEIOU]/.test(stats[0]) ? 'an' : 'a'} ${stats.join('/')} ${cond.kind}`;
}

function describeMasterMode(params, ctx) {
  const prefix = 'MASTER_BUDDY_MODE_';
  if (!ctx.selfKey?.startsWith(prefix) || !params.effects.every(e => MASTER_EFFECTS.has(effectName(e, ctx)))) return null;
  const chase = params.effects.find(e => effectName(e, ctx) === 'REGISTER_CHASE_ABILITY_WHEN_AFTER_TIME_EXCEED');
  const cap = params.effects.find(e => effectName(e, ctx) === 'INCREASE_DAMAGE_THRESHOLD_LV');
  if (!chase || chase.time == null || chase.chaseAbilityDoneCountForIsDone == null) return null;

  const { character, elements } = modeOwner(ctx.selfKey, prefix, ctx);
  const name = `Master Mode: ${character}${elements.length ? ` (${elements.join(', ')})` : ''}`;
  // One Star Strike can serve several modes; prefer the Other row listed under this mode.
  const chaseName = ctx.abilityNameFrom?.(chase.chaseAbilityId, name) ?? ctx.abilityName(chase.chaseAbilityId);
  const clauses = [`Casts [${chaseName}] every ${chase.time / 1000}s (max ${chase.chaseAbilityDoneCountForIsDone})`];
  // The cap rises with the Hero Boost level (each Star Strike raises it), or is flat: modes
  // differ (+10000 to +50000), so a flat one is written too, "grants Damage Cap +40000".
  // Level 0 raises nothing.
  if (cap && !cap.generalValueToDamageThresholdLvMap) {
    if (!Number.isInteger(cap.damageThresholdLv)) return null;
    if (cap.damageThresholdLv > 0) clauses.push(`grants Damage Cap +${cap.damageThresholdLv * 10000}`);
  } else if (cap) {
    const steps = cap.generalValueToDamageThresholdLvMap.map(m => [m.numberCondition.greaterEqual, m.damageThresholdLv]).sort((a, b) => a[0] - b[0]);
    clauses.push(`grants Damage Cap ${steps.map(([, lv]) => `+${lv * 10000}`).join('/')} after ${steps.map(([n]) => n).join('/')} chases`);
  }
  // A Hero Boost that doesn't ramp with the Star Strikes sets it outright: +50% is the
  // standard map's level 5 (+25% at level 0, +5% a level), "sets Hero Boost level to 5".
  const boost = params.effects.find(e => effectName(e, ctx) === 'BUDDY_ENHANCE' && !e.generalValueToEnhanceMap);
  if (boost) {
    const level = (boost.enhanceValue - 25) / 5;
    if (!Number.isInteger(level) || level < 0 || level > 5) return null;
    clauses.push(`sets Hero Boost level to ${level}`);
  }
  // The closing follow-up isn't part of this status: it's the soul break's, listed on the
  // Other tab under this mode, and cast when the base Master Mode's timer runs out.
  const northStar = ctx.followUps(name).find(n => /^North Star: /.test(n));
  const baseTimer = ctx.statusParams('MASTER_BUDDY_MODE')?.effects?.find(e => effectName(e, ctx) === 'REGISTER_CHASE_ABILITY_WHEN_AFTER_TIME_EXCEED');
  if (northStar && baseTimer?.time) clauses.push(`casts [${northStar}] after ${baseTimer.time / 1000}s`);
  // "casts Auto Revenge if any enemy gains a DEF/RES/MND buff"
  for (const e of params.effects.filter(x => effectName(x, ctx) === 'REGISTER_CHASE_ABILITY_WHEN_EXISTS_CONDITIONAL_ACTOR')) {
    const when = statChangeCondition(e, ctx);
    if (!when) return null;
    clauses.push(`casts ${ctx.abilityNameFrom?.(e.chaseAbilityId, name) ?? ctx.abilityName(e.chaseAbilityId)} ${when}`);
  }
  clauses.push("removed if user hasn't Master Mode");
  return { name, effects: clauses.join(', '), defaultDuration: '-' };
}

// Zenith Mode: <character> — "Increases [Fire/Earth Infusion] damage bonus by 20%, cast
// speed x1.10 for PHY attacks, Fire or Earth abilities trigger 1 additional time, casts
// Spirit Attack: Rain after using three Fire or Earth abilities (max 1), maximum HP +1500,
// grants [Astra] after taking the next action, removed if the character hasn't [Zenith
// Mode]". Clauses go in the sheet's most common order, whatever the effects' order.
const ZENITH_CAST_SUBJECTS = {
  physicalDamageAbilities: 'PHY attacks',
  magicDamageAbilities: 'BLK, WHT, BLU, SUM or NAT attacks that deal magical damage',
};
const ZENITH_CLAUSES = {
  ATTACH_ELEMENT_KIWAMI: (e, ctx) => {
    const elements = conditionSubject({ anyElementIds: e.attachElementIds }, ctx, '/');
    return elements && e.additionalFactor != null
      ? ['infusion', `Increases [${elements} Infusion] damage bonus by ${e.additionalFactor}%`] : null;
  },
  INCREASE_CAST_TIME_FACTOR: (e, ctx) => {
    const instant = e.castTimeFactor >= INSTANT_CAST;
    const conds = [].concat(e.condName ?? e.anyCondName ?? []);
    let subject;
    if (!e.abilityCondition && !conds.length) subject = '';
    else if (conds.length) subject = conds.every(c => ZENITH_CAST_SUBJECTS[c]) ? conds.map(c => ZENITH_CAST_SUBJECTS[c]).join(' and ') : null;
    else if (e.abilityCondition?.isFlightAttack && Object.keys(e.abilityCondition).length === 1) subject = 'Jump attacks';
    else subject = conditionSubject(e.abilityCondition, ctx, 'or') && `${conditionSubject(e.abilityCondition, ctx, 'or')} abilities`;
    if (subject == null || subject === false) return null;
    const forWhat = subject ? ` for ${subject}` : '';
    if (!instant) return ['cast', `cast speed x${(e.castTimeFactor / 100).toFixed(2)}${forWhat}`];
    return ['instant', `instant cast speed${forWhat}${e.turnCountForIsDone ? ` (max ${plural(e.turnCountForIsDone, 'turn')})` : ''}`];
  },
  REGISTER_SEQ_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    const subject = conditionSubject(e.abilityCondition, ctx, 'or');
    const repeat = e.repeatNum ?? 1;
    return subject ? ['seq', `${subject} abilities trigger ${repeat} additional time${repeat === 1 ? '' : 's'}`] : null;
  },
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => zenithChase(e, ctx, false),
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE_REACT_ALL_ACTOR: (e, ctx) => zenithChase(e, ctx, true),
  INCREASE_STATUS: e => (e.statusParams?.length === 1 && e.statusParams[0].name === 'maxHp'
    ? ['hp', `maximum HP +${e.statusParams[0].boostValue}`] : null),
  INFLICT_SA_AT_NEXT_ACTION: (e, ctx) => {
    const names = (e.saIds ?? []).map(id => ctx.statusName(id));
    return names.length && names.every(Boolean) && (e.actionRequiredNum ?? 1) === 1
      ? ['astra', `grants ${names.map(n => `[${n}]`).join(', ')} after taking the next action`] : null;
  },
  // Highlights the ability panels in the UI only; the sheet doesn't mention it.
  NORMAL_PANEL_HIGHLIGHT: () => ['none', ''],
};
const ZENITH_ORDER = ['infusion', 'cast', 'instant', 'seq', 'chase', 'hone', 'hp', 'astra'];

// "casts Spirit Attack: Rain after using three Fire or Earth abilities (max 1)", or
// "… after another ally uses a Lightning ability (max 4)" when allies' abilities count.
function zenithChase(e, ctx, byAllies) {
  if (e.chaseAbilityId == null) return null;
  if (byAllies && (e.isAbilityOwner !== false || !e.targetActorCondition?.all?.isBuddy)) return null;
  const uses = e.abilityUseCountCondition?.multiple ?? 1;
  const subject = conditionSubject(e.abilityCondition, ctx, 'or');
  if (!subject || !COUNT_WORDS[uses]) return null;
  const what = `${COUNT_WORDS[uses]} ${subject} ${uses === 1 ? 'ability' : 'abilities'}`;
  const when = byAllies ? `after another ally uses ${what}` : `after using ${what}`;
  const max = e.chaseAbilityDoneCountForIsDone != null ? ` (max ${e.chaseAbilityDoneCountForIsDone})` : '';
  return ['chase', `casts ${ctx.abilityName(e.chaseAbilityId)} ${when}${max}`];
}

function describeZenithMode(params, ctx) {
  const prefix = 'ULTIMATE_BUDDY_MODE_';
  if (!ctx.selfKey?.startsWith(prefix)) return null;
  const clauses = [];
  for (const e of params.effects) {
    const clause = ZENITH_CLAUSES[effectName(e, ctx)]?.(e, ctx);
    if (!clause) return null;
    if (clause[0] !== 'none') clauses.push(clause);
  }
  // Hero Abilities a Zenith swaps in are Kiwami panels, which never use up charges
  // (AbilityPanel.isNoConsumption in battle.js). The owner wants it on every Zenith.
  clauses.push(['hone', 'Hero Abilities have zero hone cost']);
  const durations = describeDurations(params.durations, ctx);
  if (!durations) return null;
  const ordered = ZENITH_ORDER.flatMap(kind => clauses.filter(c => c[0] === kind).map(c => c[1]));
  for (const { removedUnless } of durations.suffixes) ordered.push(`removed if the character hasn't [${removedUnless}]`);
  ordered[0] = ordered[0].charAt(0).toUpperCase() + ordered[0].slice(1);

  // The Spirit Attack's Other-tab Source is the mode's sheet name ("Zenith Mode: Ace (Fire)").
  const chase = params.effects.find(e => e.chaseAbilityId != null);
  const listed = chase && (ctx.abilitySources?.(chase.chaseAbilityId) ?? []).find(s => s.startsWith('Zenith Mode: '));
  const { character, elements } = modeOwner(ctx.selfKey, prefix, ctx);
  const name = listed ?? `Zenith Mode: ${character}${elements.length ? ` (${elements.join(', ')})` : ''}`;
  return { name, effects: ordered.join(', '), defaultDuration: durations.duration };
}

// Soul Drive Mode: <character> — "Reduces the SB points cost for Soul Breaks by 250, instant
// cast speed for Soul Breaks, increases the damage/healing cap by 10000 for Soul Breaks,
// Soul Breaks deal 50% more damage, grants [Instant ATB 1] after using a Soul Break,
// removed after triggering, removed if the character hasn't [Soul Drive Mode]".
// What the Soul Break use grants isn't in this status: the base [Soul Drive Mode] casts
// the soul break's own follow-up (its arg2), which battle.js doesn't link to the mode.
// It comes from the Other-tab row listed under this mode, or is the usual placeholder.
const isSoulBreakOnly = cond => cond?.isSoulStrike === true && cond.isAbility === false && cond.isLimitBreak === false;
const SOUL_DRIVE_CLAUSES = {
  REDUCE_CONSUME_POINT: e => (isSoulBreakOnly(e.abilityCondition) && e.reduceConsumePoint
    ? `Reduces the SB points cost for Soul Breaks by ${e.reduceConsumePoint}` : null),
  INCREASE_CAST_TIME_FACTOR: e => (isSoulBreakOnly(e.abilityCondition) && e.castTimeFactor >= INSTANT_CAST
    ? 'instant cast speed for Soul Breaks' : null),
  INCREASE_DAMAGE_THRESHOLD_LV: e => (isSoulBreakOnly(e.abilityCondition)
    ? `increases the damage/healing cap by ${e.damageThresholdLv * 10000} for Soul Breaks` : null),
  INCREASE_EXECUTED_DAMAGE: e => (isSoulBreakOnly(e.abilityCondition) && e.damageFactor
    ? `Soul Breaks deal ${percent(e.damageFactor)}% more damage` : null),
};

function describeSoulDriveMode(params, ctx) {
  if (!/^LIMIT_BREAK_SOUL_DRIVE_(?!MODE$)/.test(ctx.selfKey ?? '')) return null;
  const clauses = [];
  for (const e of params.effects) {
    const clause = SOUL_DRIVE_CLAUSES[effectName(e, ctx)]?.(e, ctx);
    if (!clause) return null;
    clauses.push(clause);
  }
  const durations = describeDurations(params.durations, ctx);
  if (!durations || durations.suffixes.length !== 1) return null;

  const prefix = /^LIMIT_BREAK_SOUL_DRIVE_MODE_/.test(ctx.selfKey) ? 'LIMIT_BREAK_SOUL_DRIVE_MODE_' : 'LIMIT_BREAK_SOUL_DRIVE_';
  const { character, elements } = modeOwner(ctx.selfKey, prefix, ctx);
  const name = `Soul Drive Mode: ${character}${elements.length ? ` (${elements.join(', ')})` : ''}`;
  // "Grants [X] and [Y] to all XI allies" → "grants [X] and [Y] to all XI allies after using a Soul Break"
  const listed = ctx.followUpEffects?.(name)?.find(t => /^Grants /.test(t));
  // Not listed: the standard mode (with the cap and damage boosts) grants [Instant ATB 1] in
  // 102 of 107 sheet rows, so it's assumed (owner decision); plain modes vary too much.
  const standard = params.effects.some(e => effectName(e, ctx) === 'INCREASE_EXECUTED_DAMAGE');
  const instantAtb = ctx.statusName(ctx.statusId?.('INCREASE_ATB_TIME_FACTOR_MAX_TURN_1'));
  // A follow-up that grants just [Instant ATB 1] to the user reads as the sheet's rows do.
  const onlyInstantAtb = listed && listed.replace(/\.$/, '') === `Grants [${instantAtb}] to the user`;
  clauses.push(onlyInstantAtb ? `grants [${instantAtb}] after using a Soul Break`
    : listed ? `${listed.replace(/^Grants /, 'grants ').replace(/\.$/, '')} after using a Soul Break`
    : standard && instantAtb ? `grants [${instantAtb}] after using a Soul Break`
    : 'casts <ability missing from Other Tab> after using a Soul Break');
  clauses.push('removed after triggering', `removed if the character hasn't [${durations.suffixes[0].removedUnless}]`);
  return { name, effects: clauses.join(', '), defaultDuration: durations.duration };
}

// Dual Awoken <subject> Mode I/II (<character>) — "Sharpshooter abilities deal 5/10/15/20/30%
// more damage at ability rank 1/2/3/4/5, Sharpshooter abilities trigger 2 additional times,
// cast speed x2.00/x2.50/x3.00 and critical chance =50%/75%/100% for equipped Sharpshooter
// abilities after casting 1/2/3+ Sharpshooter abilities". Clauses go in the sheet's most
// common order.
const DUAL_AWAKE_ORDER = ['cap', 'rank', 'seq', 'cast', 'tiers', 'damage', 'crit', 'chase', 'onRemove'];
const tierValues = (map, field, fmt) => [...map].sort((a, b) => a.numberCondition.greaterEqual - b.numberCondition.greaterEqual).map(m => fmt(m[field]));
const tierCounts = map => {
  const counts = [...map].map(m => m.numberCondition.greaterEqual).sort((a, b) => a - b);
  return counts.map((n, k) => (k === counts.length - 1 ? `${n}+` : `${n}`)).join('/');
};
// "Ice and Water abilities": the sheet joins subjects with "and" (79 rows vs 76 with slashes).
const dualSubject = (cond, ctx) => {
  if (!cond) return '';
  const ids = [].concat(cond.elementId ?? cond.anyElementIds ?? []);
  // Elements keep the game's order ("Dark and Fire"), as most Dual Awoken sheet rows do.
  if (ids.length > 1 && Object.keys(cond).every(k => ['elementId', 'anyElementIds', 'isAbility', 'hasDamage'].includes(k))) {
    return joinList(ids.map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id))), 'and');
  }
  return conditionSubject(cond, ctx, 'and');
};
const DUAL_AWAKE_CLAUSES = {
  DUAL_AWAKE_MODE_FIRST: () => ['none'],
  DUAL_AWAKE_MODE_SECOND: () => ['none'],
  COUNT_ABILITY_USED: () => ['none'],   // read by the tiered effects below
  INCREASE_DAMAGE_THRESHOLD_LV: e => (e.abilityCondition ? null : ['cap', `Increases the damage/healing cap by ${e.damageThresholdLv * 10000}`]),
  ABILITY_BOOST: (e, ctx) => {
    const subject = dualSubject(e.abilityCondition, ctx);
    return subject && e.damageFactorMapType === 1
      ? ['rank', `${subject} abilities deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5`] : null;
  },
  REGISTER_SEQ_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    if (e.repeatNum === 0) return ['none'];
    const subject = dualSubject(e.abilityCondition, ctx);
    const n = e.repeatNum ?? 1;
    return subject ? ['seq', `${subject} abilities trigger ${n} additional time${n === 1 ? '' : 's'}`] : null;
  },
  INCREASE_CAST_TIME_FACTOR: (e, ctx) => {
    if (e.generalValueToCastTimeFactorMap) return ['tierCast', tierValues(e.generalValueToCastTimeFactorMap, 'castTimeFactor', f => `x${(f / 100).toFixed(2)}`).join('/')];
    if (e.castTimeFactor == null) return null;
    const subject = e.abilityCondition ? dualSubject(e.abilityCondition, ctx) : '';
    if (subject == null) return null;
    // "for X abilities": the sheet's Mode I rows split 30/30 with "for equipped X
    // abilities", and Mode II rows use the plain form.
    const what = subject ? ` for ${subject} abilities` : '';
    return ['cast', e.castTimeFactor >= INSTANT_CAST ? `instant cast speed${what}` : `cast speed x${(e.castTimeFactor / 100).toFixed(2)}${what}`];
  },
  INCREASE_CRITICAL_RATE: e => (e.generalValueToCriticalRateMap
    ? ['tierCrit', tierValues(e.generalValueToCriticalRateMap, 'rate', r => `${r}%`).join('/')]
    : e.rate != null && !e.abilityCondition && !e.generalValueKey ? ['crit', `critical chance =${e.rate}%`] : null),
  INCREASE_EXECUTED_DAMAGE: (e, ctx) => {
    const subject = dualSubject(e.abilityCondition, ctx);
    if (!subject) return null;
    if (e.generalValueToAbilityDamageRateMap) {
      const map = e.generalValueToAbilityDamageRateMap;
      if (!map.every(m => m.damageFactor != null)) return null;
      return ['damage', `${subject} abilities deal ${tierValues(map, 'damageFactor', f => `${percent(f)}%`).join('/')} more damage after casting ${tierCounts(map)} ${subject} abilities`];
    }
    return e.damageFactor ? ['damage', `${subject} abilities deal ${percent(e.damageFactor)}% more damage`] : null;
  },
  // "casts Dual Arrow Force after using Sharpshooter abilities", or "after using two Ice
  // abilities" when it takes several uses.
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    const subject = dualSubject(e.abilityCondition, ctx);
    const uses = e.abilityUseCountCondition?.multiple ?? 1;
    if (!e.chaseAbilityId || !subject || e.generalValueKey || !COUNT_WORDS[uses]) return null;
    const after = uses === 1 ? `${subject} abilities` : `${COUNT_WORDS[uses]} ${subject} abilities`;
    return ['chase', `casts ${ctx.abilityName(e.chaseAbilityId)} after using ${after}`];
  },
  REGISTER_ABILITY_WHEN_UNSET_SA: (e, ctx) => (e.abilityId ? ['onRemove', `casts ${ctx.abilityName(e.abilityId)} when removed`] : null),
};

// The sheet name, from the Other-tab Source of the mode's chase ("Dual Awoken Sharpshooter
// Mode II (Trey)"). Mode I has no chase of its own, so it borrows its Mode II partner's.
function dualAwakeName(params, ctx, roman) {
  const fromChases = p => p?.effects?.map(e => e.chaseAbilityId ?? e.abilityId).filter(Boolean)
    .flatMap(id => ctx.abilitySources?.(id) ?? []).find(s => /^Dual Awoken .* Mode II? \(/.test(s));
  const own = fromChases(params);
  if (own) return own.replace(/ Mode II? \(/, ` Mode ${roman} (`);
  const partner = ctx.selfKey.replace(/^DUAL_AWAKE_MODE_FIRST_/, 'DUAL_AWAKE_MODE_SECOND_');
  const fromPartner = partner !== ctx.selfKey && fromChases(ctx.statusParams(partner));
  if (fromPartner) return fromPartner.replace(/ Mode II? \(/, ` Mode ${roman} (`);
  // The other mode of the pair on the Status tab: its form, so a pair reads alike
  // ("Dual Awoken Dark Mode I (Garland II)" → "Dual Awoken Dark Mode II (Garland II)").
  const other = ctx.selfKey.replace(/^DUAL_AWAKE_MODE_(FIRST|SECOND)_/, (_, n) => `DUAL_AWAKE_MODE_${n === 'FIRST' ? 'SECOND' : 'FIRST'}_`);
  const otherName = /^(Dual Awoken .+ Mode) II? (\(.+\))$/.exec(ctx.statusName?.(ctx.statusId?.(other)) ?? '');
  if (otherName) return `${otherName[1]} ${roman} ${otherName[2]}`;
  // Not on the Other tab: "DUAL_AWAKE_MODE_FIRST_BIGGS_EARTH" → "Dual Awoken Earth Mode I (Biggs)".
  const words = ctx.selfKey.replace(/^DUAL_AWAKE_MODE_(FIRST|SECOND)_/, '').split('_');
  // A character's second Dual Awoken soul break has II: "(Fang v2)", the sheet's usual form (83
  // names, vs 11 "(Ysayle II)"). It ends the key (FANG_DRAGOON_II) or comes before the element or
  // school (GARLAND_II_DARK, TIFA_II_MONK).
  const at = words.length - 1 - [...words].reverse().findIndex(w => w === 'II' || w === 'III');
  const versioned = at < words.length && at >= words.length - 2 && at > 0;
  const version = versioned ? { II: ' v2', III: ' v3' }[words[at]] : '';
  if (versioned) words.splice(at, 1);
  const last = words[words.length - 1];
  let subject = ELEMENT_KEYS.includes(last) ? ctx.element(last)
    : ctx.conf.ABILITY_CATEGORY_ID?.[last] != null ? ctx.category(last) : null;
  let character = words.slice(0, -1);
  // 16 keys put the element first: "DUAL_AWAKE_MODE_SECOND_LIGHTNING_SHERUKU_II" is
  // "Dual Awoken Lightning Mode II (Shelke v2)". An element at the end still wins, so
  // "…_LIGHTNING_HOLY" is the character Lightning's Holy mode.
  if (!subject && ELEMENT_KEYS.includes(words[0])) { subject = ctx.element(words[0]); character = words.slice(1); }
  if (!subject || words.length < 2) return null;
  return `Dual Awoken ${subject} Mode ${roman} (${ctx.characterName(character.join('_'))}${version})`;
}

function describeDualAwakeMode(params, ctx) {
  const m = /^DUAL_AWAKE_MODE_(FIRST|SECOND)_/.exec(ctx.selfKey ?? '');
  if (!m) return null;
  const roman = m[1] === 'FIRST' ? 'I' : 'II';
  const found = [];
  for (const e of params.effects) {
    const clause = DUAL_AWAKE_CLAUSES[effectName(e, ctx)]?.(e, ctx);
    if (!clause) return null;
    if (clause[0] !== 'none') found.push(clause);
  }
  // Use-count tiers: "cast speed x2.00/x2.50/x3.00 and critical chance =50%/75%/100% for
  // equipped Sharpshooter abilities after casting 1/2/3+ Sharpshooter abilities"
  const tierCast = found.find(c => c[0] === 'tierCast'), tierCrit = found.find(c => c[0] === 'tierCrit');
  if (tierCast || tierCrit) {
    const counted = params.effects.find(e => effectName(e, ctx) === 'COUNT_ABILITY_USED');
    const mapOf = params.effects.find(e => e.generalValueToCastTimeFactorMap ?? e.generalValueToCriticalRateMap);
    const subject = counted && dualSubject(counted.abilityCondition, ctx);
    if (!subject) return null;
    const parts = [tierCast && `cast speed ${tierCast[1]}`, tierCrit && `critical chance =${tierCrit[1]}`].filter(Boolean);
    const map = mapOf.generalValueToCastTimeFactorMap ?? mapOf.generalValueToCriticalRateMap;
    found.push(['tiers', `${parts.join(' and ')} for equipped ${subject} abilities after casting ${tierCounts(map)} ${subject} abilities`]);
  }
  const clauses = DUAL_AWAKE_ORDER.flatMap(kind => found.filter(c => c[0] === kind).map(c => c[1]));
  if (!clauses.length) return null;
  clauses[0] = clauses[0].charAt(0).toUpperCase() + clauses[0].slice(1);

  // Mode I lasts 15 seconds. Mode II lasts as long as its soul break's Dual Shift pattern
  // (arg4: [3,3,2,1,0] or [1] turns), which the status doesn't know; "1 turn" is the
  // sheet's most common.
  const time = (params.durations ?? []).find(d => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d.type) === 'TIME')?.time;
  const defaultDuration = time ? plural(time / 1000, 'second') : roman === 'II' ? '1 turn' : '-';
  return { name: dualAwakeName(params, ctx, roman), effects: clauses.join(', '), defaultDuration };
}

// Awoken <subject> — "Sharpshooter abilities don't consume uses and deal 5/10/15/20/30%
// more damage at ability rank 1/2/3/4/5, Sharpshooter abilities trigger 1 additional
// time" for 15 seconds. The name comes from the Other-tab Source of the mode's chase
// ("Awoken Savior"), else from the coded name ("Awoken Fire", "Awoken Sharpshooter").
const RANK_BOOST = 'deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5';
const AWAKE_CLAUSES = {
  AWAKE_MODE: () => ['none'],
  INFINITY_ABILITY_NUM: (e, ctx) => dualSubject(e.abilityCondition, ctx) && ['infinity', dualSubject(e.abilityCondition, ctx)],
  ABILITY_BOOST: (e, ctx) => (e.damageFactorMapType === 1 && dualSubject(e.abilityCondition, ctx) ? ['boost', dualSubject(e.abilityCondition, ctx)] : null),
  INCREASE_CAST_TIME_FACTOR: (e, ctx) => {
    const cond = e.abilityCondition ?? {};
    if (cond.isFlightAttack && e.castTimeFactor >= INSTANT_CAST) return ['cast', 'instant cast speed for Jump attacks'];
    const subject = dualSubject(cond, ctx);
    if (!subject) return null;
    if (e.gradeToCastTimeFactorMapType === 1) return ['cast', `cast speed x2.00/2.25/2.50/2.75/3.00 for ${subject} abilities at ability rank 1/2/3/4/5`];
    if (e.castTimeFactor == null) return null;
    return ['cast', e.castTimeFactor >= INSTANT_CAST ? `instant cast speed for ${subject} abilities` : `cast speed x${(e.castTimeFactor / 100).toFixed(2)} for ${subject} abilities`];
  },
  REGISTER_SEQ_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    const subject = dualSubject(e.abilityCondition, ctx);
    const n = e.repeatNum ?? 1;
    return subject ? ['seq', `${subject} abilities trigger ${n} additional time${n === 1 ? '' : 's'}`] : null;
  },
  REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE: (e, ctx) => {
    const subject = dualSubject(e.abilityCondition, ctx);
    if (!e.chaseAbilityId || !subject) return null;
    // "after using two Summoning or Bard abilities" when it takes several uses.
    const uses = e.abilityUseCountCondition?.multiple ?? 1;
    if (!COUNT_WORDS[uses]) return null;
    const after = uses > 1 ? `after using ${COUNT_WORDS[uses]} ${conditionSubject(e.abilityCondition, ctx, 'or')} abilities` : `after using ${subject} abilities`;
    const grants = grantsToUser(ctx.abilityEffects?.(e.chaseAbilityId));
    return ['chase', grants ? `grants ${grants} ${after}` : `casts ${ctx.abilityName(e.chaseAbilityId)} ${after}`];
  },
};

function describeAwakeMode(params, ctx) {
  if (!/^AWAKE_MODE_/.test(ctx.selfKey ?? '')) return null;
  const found = [];
  for (const e of params.effects) {
    const clause = AWAKE_CLAUSES[effectName(e, ctx)]?.(e, ctx);
    if (!clause) return null;
    if (clause[0] !== 'none') found.push(clause);
  }
  const infinity = found.find(c => c[0] === 'infinity'), boost = found.find(c => c[0] === 'boost');
  const clauses = [];
  if (infinity && boost && infinity[1] === boost[1]) clauses.push(`${infinity[1]} abilities don't consume uses and ${RANK_BOOST}`);
  else {
    if (infinity) clauses.push(`${infinity[1]} abilities don't consume uses`);
    if (boost) clauses.push(`${boost[1]} abilities ${RANK_BOOST}`);
  }
  for (const kind of ['cast', 'seq', 'chase']) clauses.push(...found.filter(c => c[0] === kind).map(c => c[1]));
  if (!clauses.length) return null;
  clauses[0] = clauses[0].charAt(0).toUpperCase() + clauses[0].slice(1);
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;

  const chase = params.effects.find(e => e.chaseAbilityId != null);
  const listed = chase && (ctx.abilitySources?.(chase.chaseAbilityId) ?? []).find(s => /^Awoken /.test(s));
  const words = ctx.selfKey.replace(/^AWAKE_MODE_/, '');
  const subject = ELEMENT_KEYS.includes(words) ? ctx.element(words)
    : ctx.conf.ABILITY_CATEGORY_ID?.[words] != null ? ctx.category(words) : titleCaseKey(words);
  return { name: listed ?? `Awoken ${subject}`, effects: clauses.join(', '), defaultDuration: durations.duration };
}

const titleCaseKey = key => key.toLowerCase().split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// Surging Power: damage +damageFactor% scaled by the user's remaining HP (battle.js adds
// damageFactor × HP/max HP), "Provides Surging Power (Max 30%)", named "Surging Power +30% 6"
// for turns (the tab's 282481) or "Surging Power +30% (15s)" for seconds. The duration goes
// in Default Duration, as the tab's 650 "(Ns)" rows have it; 282481 is the only row that
// repeats it in Effects ("… for 6 turns"). One tied to [Tactical Awoken Mode] is named
// "Surging Power +30% (Tactical)" and ends "removed if the character hasn't [Tactical Awoken
// Mode]", as the decoder's other Tactical statuses that don't start with "Grants".
// Hand of Vengeance (…_RATE) is the inverse, damage up as HP fall (battle.js adds
// floor((1 - HP%)³ × damageFactor)), and is written the same way: "Hand of Vengeance +50%
// (Tactical)", "Provides Hand of Vengeance (Max 50%)", the name the sheet gives it in Dark
// Cecil's weapon skill ("Hand of Vengeance (max 50%)").
const HP_SCALED_BOOSTS = { INCREASE_EXECUTED_DAMAGE_BY_REMAINING_HP: 'Surging Power', INCREASE_EXECUTED_DAMAGE_BY_REMAINING_HP_RATE: 'Hand of Vengeance' };
function describeSurgingPower(params, ctx) {
  if (params.effects.length !== 1) return null;
  const e = params.effects[0];
  const boost = HP_SCALED_BOOSTS[effectName(e, ctx)];
  if (!boost || !e.damageFactor
    || Object.keys(e).some(k => !['key', 'type', 'damageFactor'].includes(k))) return null;
  const d = params.durations ?? [];
  const type = d.length === 1 ? nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d[0].type) : null;
  const tactical = type === 'USNET_WHEN_SPECIFIC_SA_UNSET' && d[0].saId != null && ctx.statusKey?.(d[0].saId) === 'TACTICAL_AWAKE_MODE';
  const suffix = type === 'TURN' && d[0].turn ? ` ${d[0].turn}` : type === 'TIME' && d[0].time ? ` (${d[0].time / 1000}s)` : tactical ? ' (Tactical)' : null;
  if (!suffix) return null;
  const durations = describeDurations(d, ctx, params.effects);
  if (!durations) return null;
  const removal = durations.suffixes.map(({ removedUnless }) => `, removed if the character hasn't [${removedUnless}]`).join('');
  return { name: `${boost} +${e.damageFactor}%${suffix}`, effects: `Provides ${boost} (Max ${e.damageFactor}%)${removal}`, defaultDuration: durations.duration };
}

// Soul Break Gauge +N (INCREASE_SS_POINT_WHEN_SET): adds N SB points once, when set, and
// ends there (the effect marks itself done). "Grants 250 SB points when set", "Soul Break
// Gauge +250", or "Removes 250 SB points when set", "Soul Break Gauge -250", as the tab's
// rows have them (7 of 8 say "SB points"; 55215 says "soul break points").
function describeSbGauge(params, ctx) {
  if (params.effects.length !== 1) return null;
  const e = params.effects[0];
  if (effectName(e, ctx) !== 'INCREASE_SS_POINT_WHEN_SET' || !e.ssPoint
    || Object.keys(e).some(k => !['key', 'type', 'ssPoint'].includes(k))) return null;
  const d = params.durations ?? [];
  if (d.length !== 1 || nameOf(ctx.conf.STATUS_AILMENTS_PARAM_DURATION_TYPE, d[0].type) !== 'UNSET_WHEN_ALL_EFFECTS_ARE_DONE') return null;
  const n = Math.abs(e.ssPoint);
  return { name: `Soul Break Gauge ${e.ssPoint > 0 ? '+' : '-'}${n}`, effects: `${e.ssPoint > 0 ? 'Grants' : 'Removes'} ${n} SB points when set`, defaultDuration: '-' };
}

// Use counters for a follow-up: "Keeps track of the number of uses of Kindred Guidance:
// Cloud (0~2), removed after reaching 2", named "Kindred Guidance: Cloud Uses".
function describeDoneCount(params, ctx) {
  const names = params.effects.map(e => effectName(e, ctx));
  if (names.join() !== 'COUNT_ABILITY_DONE,IS_DONE_WHEN_SPECIFIC_ABILITY_DONE') return null;
  const [count, done] = params.effects;
  const id = count.abilityCondition?.abilityId;
  const max = done.abilityDoneCountCondition?.greaterEqual;
  if (id == null || id !== done.abilityCondition?.abilityId || max == null) return null;
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;
  const ability = ctx.abilityName(id);
  return { name: `${ability} Uses`, effects: `Keeps track of the number of uses of ${ability} (0~${max}), removed after reaching ${max}`, defaultDuration: durations.duration };
}

// Natural Cure: <character> (ULTIMATE_AUTOLICARE_*, the Zenith soul breaks' オートリケア):
// once, when the user's HP fall to 20%, casts a follow-up that grants to the user. The sheet
// describes the grant (docs/decisions.md "Follow-ups described in their status"): "Grants
// [HP Stock (3000)] and [Quick Cast 1] when HP fall below 20%, removed after triggering",
// 15 seconds (20 of the 22 filled rows on 2026-11-28). The grant is the follow-up's
// Other-tab Effects, or the placeholder.
const NATURAL_CURE_KEYS = new Set(['key', 'type', 'chaseType', 'interruptPriority', 'chaseAbilityId', 'abilityOptions', 'actorCondition', 'chaseAbilityDoneCountForIsDone']);
function describeNaturalCure(params, ctx) {
  const prefix = 'ULTIMATE_AUTOLICARE_';
  if (!ctx.selfKey?.startsWith(prefix) || params.effects.length !== 1) return null;
  const e = params.effects[0];
  if (effectName(e, ctx) !== 'REGISTER_CHASE_ABILITY_WHEN_BUDDY_HP_RATE_IS_LOW' || Object.keys(e).some(k => !NATURAL_CURE_KEYS.has(k))) return null;
  const hp = e.actorCondition?.hpRate?.lessEqual;
  if (hp == null || Object.keys(e.actorCondition).length !== 1 || Object.keys(e.actorCondition.hpRate).length !== 1 || e.chaseAbilityDoneCountForIsDone !== 1) return null;
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;
  const effects = ctx.abilityEffects?.(e.chaseAbilityId);
  const grants = effects ? grantsToUser(effects) : ctx.abilityName(e.chaseAbilityId);
  if (!grants) return null;
  return {
    name: `Natural Cure: ${modeOwner(ctx.selfKey, prefix, ctx).character}`,
    effects: `Grants ${grants} when HP fall below ${hp}%, removed after triggering`,
    defaultDuration: durations.duration,
  };
}

// Linked Assist Mode: <realm or job> (LINK_ASSIST_MODE_*), granted by Bond CSBs: once per
// element, an ally of that realm or job dealing that element's damage makes the user cast the
// mode's follow-up. "Casts [Link Assist: IX] when a IX ally uses an ability that deals
// elemental damage, once per element (max 3)", 15 seconds (docs/decisions.md "Linked Assist
// Mode"). Core comes before Beyond, as in every sheet row that names both.
const LINK_ASSIST_KEYS = new Set(['key', 'type', 'chaseType', 'chaseAbilityParams', 'abilityCondition', 'chaseAbilityDoneCountForIsDone', 'targetActorCondition']);
function describeLinkAssistMode(params, ctx) {
  if (!/^LINK_ASSIST_MODE_/.test(ctx.selfKey ?? '') || params.effects.length !== 1) return null;
  const e = params.effects[0];
  if (effectName(e, ctx) !== 'REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE_REACT_ALL_ACTOR' || Object.keys(e).some(k => !LINK_ASSIST_KEYS.has(k))) return null;
  if (nameOf(ctx.conf.STATUS_AILMENTS_PARAM_SUB_EFFECT_TYPE?.CHASE, e.chaseType) !== 'DETECTED_ELEMENT_ID') return null;
  // "an ability that deals elemental damage": any of the nine elements.
  const cond = e.abilityCondition ?? {};
  if (Object.keys(cond).some(k => k !== 'anyElementIds') || new Set(cond.anyElementIds ?? []).size !== ELEMENT_KEYS.length) return null;
  const chases = e.chaseAbilityParams ?? [];
  const chaseIds = new Set(chases.map(c => c.chaseAbilityId));
  const oncePerElement = chases.every(c => Object.keys(c).every(k => ['elementId', 'chaseAbilityId', 'chaseAbilityRegisterCountCondition'].includes(k))
    && JSON.stringify(c.chaseAbilityRegisterCountCondition) === '{"less":1}');
  if (chaseIds.size !== 1 || new Set(chases.map(c => c.elementId)).size !== ELEMENT_KEYS.length || !oncePerElement) return null;
  const limit = e.chaseAbilityDoneCountForIsDone;
  const who = e.targetActorCondition?.all ?? {};
  if (limit == null || who.isBuddy !== true || Object.keys(who).some(k => !['isBuddy', 'buddySeriesId', 'anyBuddySeriesId', 'hasJobId'].includes(k))) return null;
  const series = [].concat(who.buddySeriesId ?? who.anyBuddySeriesId ?? []).map(id => nameOf(ctx.conf.SERIES_ID, id));
  const jobs = [].concat(who.hasJobId ?? []).map(id => nameOf(ctx.conf.JOB_ID, id));
  if (series.length + jobs.length === 0 || [...series, ...jobs].some(k => !k)) return null;
  const groups = [...series.sort((a, b) => (b === 'JOB') - (a === 'JOB')).map(realmName), ...jobs.map(jobName)];
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;
  const ability = ctx.abilityName([...chaseIds][0]);
  if (!ability) return null;
  return {
    name: `Linked Assist Mode: ${groups.join('/')}`,
    effects: `Casts [${ability}] when a ${groups.join(' or ')} ally uses an ability that deals elemental damage, once per element (max ${limit})`,
    defaultDuration: durations.duration,
  };
}

// Semi-Prime Mode: <character> (EIKON_AWAKENING_*; Clive's is plain EIKON_AWAKENING), granted
// by the XVI characters' Glint++ and their CASB or ZSB: three stats +50%, one more effect,
// instant cast, for 8 seconds. "DEF, MAG and RES +50%, increases the damage/healing cap by
// 10000, instant cast speed", as all 3 filled rows read on 2026-12-01 (docs/decisions.md
// "Semi-Prime Mode"). The middle effect is worded as on its own.
function describeEikonAwakening(params, ctx) {
  const m = /^EIKON_AWAKENING(?:_(.+))?$/.exec(ctx.selfKey ?? '');
  if (!m) return null;
  let stats = null, instant = false;
  const others = [];
  for (const e of params.effects) {
    const type = effectName(e, ctx);
    if (type === 'INCREASE_STATUS' && !stats && !e.abilityCondition) {
      const changes = (e.statusParams ?? []).map(p => ({ stat: STAT_NAMES[p.name], value: p.rate }));
      if (!changes.length || changes.some(c => !c.stat || !c.value)) return null;
      stats = statList(changes, '%');
    } else if (type === 'INCREASE_CAST_TIME_FACTOR' && !e.abilityCondition && e.castTimeFactor >= INSTANT_CAST) instant = true;
    // A count of the mode's own follow-up's casts is for the follow-up to read (Barnabas's grants
    // [200% ATB 1] every third cast); it isn't part of the mode's text.
    else if (type === 'COUNT_ABILITY_DONE' && e.abilityCondition?.abilityId != null && Object.keys(e.abilityCondition).length === 1
      && params.effects.some(x => x.chaseAbilityId === e.abilityCondition.abilityId)) continue;
    else {
      const clause = EFFECTS[type]?.(e, ctx);
      if (!clause || clause.includes('%NOUN%')) return null;
      others.push(clause.charAt(0).toLowerCase() + clause.slice(1));
    }
  }
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!stats || !durations || durations.suffixes.length) return null;
  return {
    name: m[1] ? `Semi-Prime Mode: ${ctx.characterName(m[1])}` : null,
    effects: [stats, ...others, instant ? 'instant cast speed' : null].filter(Boolean).join(', '),
    defaultDuration: durations.duration,
  };
}

// Chain Force Mode: <character> from a Spinning Bond soul break (CHASE_MODE_FOR_SPINNING_BOND_*):
// casts its Guidance follow-up each time the party's Chain of an element, realm or job reaches a
// multiple of 50, at most twice, for 15 seconds. "Casts Kindred Guidance: Xezat after a V Chain
// reaches a count of 50 or 100, removed after triggering two times", as 68 of 71 filled rows read
// on 2026-12-01, with "a" before a vowel as in 16 of 18 rows ("a Earth Chain") (docs/decisions.md
// "Spinning Bond Chain Force Modes"). The name is the follow-up's character, with the element or
// job in brackets ("Chain Force Mode: Zeid (Dark)", "Chain Force Mode: Nine (Dragoon)"), and
// without the realm, as in 21 of the 22 realm rows ("Chain Force Mode: Xezat").
const COMBO_GROUP = {
  ELEMENT_TYPE: (c, ctx) => [].concat(c.elementType ?? []).map(id => ctx.element(nameOf(ctx.conf.ELEMENT_TYPE, id))),
  SERIES:       (c, ctx) => [].concat(c.seriesId ?? c.anySeriesIds ?? []).map(id => nameOf(ctx.conf.SERIES_ID, id))
    .sort((a, b) => (b === 'JOB') - (a === 'JOB')).map(realmName),
  // The Status tab writes the Summoner job "Summoning" (6 rows: "Summoning Chain", "Seymour (Summoning)"; none "Summoner").
  ABILITY_CATEGORY: (c, ctx) => [].concat(c.jobId ?? []).map(id => nameOf(ctx.conf.JOB_ID, id)).map(k => k === 'SUMMONER' ? 'Summoning' : jobName(k)),
};
function describeSpinningBond(params, ctx) {
  const types = params.effects.map(e => effectName(e, ctx));
  if (types.join() !== 'REGISTER_CHASE_ABILITY_WHEN_COMBO_THRESHOLD,COUNT_ABILITY_REGISTERED,IS_DONE_WHEN_SPECIFIC_ABILITY_REGISTERED') return null;
  const [chase, , done] = params.effects;
  const step = chase.comboCountStepRequiredForRegisterAbility, times = done.abilityRegisteredCountCondition?.greaterEqual;
  if (!step || !times || Object.keys(done.abilityRegisteredCountCondition).length !== 1 || done.abilityCondition?.abilityId !== chase.chaseAbilityId) return null;
  const kind = nameOf(ctx.conf.COMBO_CONDITION_TYPE, chase.comboCondition?.type);
  const groups = COMBO_GROUP[kind]?.(chase.comboCondition, ctx) ?? [];
  if (!groups.length || groups.some(g => !g)) return null;
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;
  const ability = ctx.abilityName(chase.chaseAbilityId);
  const counts = Array.from({ length: times }, (_, i) => step * (i + 1));
  // The Other tab names a few follow-ups with the group too ("Lightning Guidance: King (Lightning)").
  const group = groups.join('/');
  const character = ability?.includes(': ') ? ability.split(': ')[1].replace(` (${group})`, '') : null;
  return {
    name: character ? `Chain Force Mode: ${character}${kind === 'SERIES' ? '' : ` (${group})`}` : null,
    effects: `Casts ${ability} after a ${group} Chain reaches a count of ${joinList(counts.map(String), 'or')}, `
      + `removed after triggering ${times === 1 ? 'once' : `${COUNT_WORDS[times]} times`}`,
    defaultDuration: durations.duration,
  };
}

// Tactical Awoken Mode: <character> for the healers' TASBs (TACTICAL_AWAKE_MODE_YUNA_II,
// _SELPHIE, _DEUCE, _RELM, _HILDA; battle.js's "devotee" Tactical helper): unlimited uses and
// x2.00 cast speed for its abilities, [111% ATB 1] after each while in Tactical Awoken Mode, and
// a Battle Strike that changes once a Weapon Skill has been used. Written as Yuna II's, Selphie's
// and Deuce's rows read on 2026-12-04 (Relm's words the Weapon Skill part differently, with an HP
// condition its config doesn't have) (docs/decisions.md "Tactical Battle Strike modes"). The
// TP counters aren't on any row and are left out.
function describeTacticalBattleStrike(params, ctx) {
  const m = /^TACTICAL_AWAKE_MODE_(.+)$/.exec(ctx.selfKey ?? '');
  if (!m) return null;
  let subject = null, cast = null, atb = null, before = null, after = null, counted = false;
  const sameSubject = e => { const s = dualSubject(e.abilityCondition, ctx); if (!s || (subject && s !== subject)) return false; subject = s; return true; };
  for (const e of params.effects) {
    const type = effectName(e, ctx);
    const done = e.executerCondition?.generalValue && Object.values(e.executerCondition.generalValue)[0]?.abilityDoneCount;
    if (type === 'INFINITY_ABILITY_NUM' || type === 'COUNT_ABILITY_USED') { if (!sameSubject(e)) return null; }
    else if (type === 'COUNT_UP_TP_WHEN_RECEIVE_DAMAGE_OBJECT' || type === 'COUNT_UP_TP_WHEN_ABILITY_DONE_REACT_ALL_ACTOR') continue;
    else if (type === 'COUNT_ABILITY_DONE' && e.abilityCondition?.isWeaponSkill) counted = true;
    else if (type === 'INCREASE_CAST_TIME_FACTOR' && e.castTimeFactor && e.castTimeFactor < INSTANT_CAST && sameSubject(e)) cast = (e.castTimeFactor / 100).toFixed(2);
    else if (type === 'REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE' && sameSubject(e)) {
      if (e.executerCondition?.isValidSaId != null && ctx.statusKey?.(e.executerCondition.isValidSaId) === 'TACTICAL_AWAKE_MODE') atb = grantsToUser(ctx.abilityEffects?.(e.chaseAbilityId));
      else if (done?.less === 1) before = ctx.abilityName(e.chaseAbilityId);
      else if (done?.greaterEqual === 1) after = ctx.abilityName(e.chaseAbilityId);
      else return null;
    } else return null;
  }
  if (!subject || !cast || !atb || !before || !after || !counted) return null;
  const abilities = `${subject} abilities`;
  return {
    name: `Tactical Awoken Mode: ${modeOwner(ctx.selfKey, 'TACTICAL_AWAKE_MODE_', ctx).character}`,
    effects: `Cast speed x${cast} for ${abilities}, ${abilities} have zero hone cost, grants ${atb} after using ${abilities}, `
      + `triggers [${before}]/[${after}] after using ${abilities} before/after using Weapon Skill; removed if the character hasn't [Tactical Awoken Mode]`,
    defaultDuration: '-',
  };
}

// Devotion Mode: <character> (DEVOTION_MODE_*), from the healers' TASBs: a level (0~2) their
// TP MAX raises, and Hero Boost by level. "Keeps track of Devotion Mode: Deuce level (0~2),
// Hero Boost +10/15/20% at Devotion Mode: Deuce level 0/1/2", as all 5 rows read on 2026-12-04
// (docs/decisions.md "Devotion Modes"). Elarra's URARA_RS is "Devotion Mode: Elarra (RS)".
function describeDevotionMode(params, ctx) {
  const m = /^DEVOTION_MODE_(.+?)(_RS)?$/.exec(ctx.selfKey ?? '');
  if (!m) return null;
  const level = params.effects.find(e => e.options?.length === 1 && e.options[0].maxLevel != null)?.options[0];
  const boost = params.effects.find(e => e.generalValueToEnhanceMap);
  if (!level || !boost || boost.generalValueKey !== `${level.key}.stateLevel` || Object.keys(boost.abilityCondition ?? {}).length) return null;
  if (params.effects.some(e => e !== boost && !e.options && !e.generalValueKeys?.every(k => k === level.key))) return null;
  const steps = boost.generalValueToEnhanceMap.map(s => ({ at: s.numberCondition?.greaterEqual, value: s.enhanceValue })).sort((a, b) => a.at - b.at);
  if (steps.some((s, i) => s.at !== level.minLevel + i) || steps.length !== level.maxLevel - level.minLevel + 1) return null;
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations || durations.suffixes.length) return null;
  const name = `Devotion Mode: ${ctx.characterName(m[1])}${m[2] ? ' (RS)' : ''}`;
  return {
    name,
    effects: `Keeps track of ${name} level (${level.minLevel}~${level.maxLevel}), Hero Boost +${steps.map(s => s.value).join('/')}% at ${name} level ${steps.map(s => s.at).join('/')}`,
    defaultDuration: durations.duration,
  };
}

const MODE_FAMILIES = [describeDevotionMode, describeTacticalBattleStrike, describeSpinningBond, describeMasterMode, describeZenithMode, describeNaturalCure, describeSoulDriveMode, describeDualAwakeMode, describeAwakeMode, describeDoneCount, describeLinkAssistMode, describeSurgingPower, describeSbGauge, describeEikonAwakening];

// ─── Stat changes ────────────────────────────────────────────────────────────
// The sheet's stat names, and its stat lists: equal values grouped in the order they
// appear, increases before decreases — "MND +30%, DEF and RES -30%".
const STAT_NAMES = { ATK: 'ATK', MATK: 'MAG', DEF: 'DEF', MDEF: 'RES', MND: 'MND', atk: 'ATK', matk: 'MAG', def: 'DEF', mdef: 'RES', mnd: 'MND' };

function statList(changes, unit) {
  const groups = [];
  for (const sign of [1, -1]) {
    for (const { stat, value } of changes.filter(c => Math.sign(c.value) === sign)) {
      const group = groups.find(g => g.value === value);
      if (group) group.stats.push(stat); else groups.push({ value, stats: [stat] });
    }
  }
  return groups.map(g => `${joinList(g.stats, 'and')} ${g.value > 0 ? '+' : '-'}${Math.abs(g.value)}${unit}`).join(', ');
}

// Older statuses with no game config spell their values out in the coded name:
// CUSTOM_PARAM_MULTI_ATK_30_DEF_M30_8000 → "ATK +30%, DEF -30%" for 8 seconds. A
// trailing number is milliseconds (8000) or turns (2); LARGE is 25 seconds; with no
// duration the sheet's most common value is 25 seconds (18 rows, vs 13 for 8s and 12 "-").
// The names the sheet gives many of these ("Dark Bargain") can't be derived; the rest
// read "ATK +30%, DEF -30% (8s)", "100% Critical 2". (The custom names come from the
// English Global version's localization; statuses added after Global closed have none,
// so the generated form is what new rows use.)
export function describeStatusFromKey(key) {
  // Single stats read the same way: CUSTOM_ATK_10_WITH_DURATION_SMALL_8000.
  const m = /^CUSTOM_PARAM_MULTI_(.+)$/.exec(key ?? '') ?? /^CUSTOM_((?:ATK|MATK|DEF|MDEF|MND|CRITICAL)_M?\d+(?:_.+)?)$/.exec(key ?? '');
  if (!m) return null;
  const tokens = m[1].split('_');
  // Templates whose value is set by the ability: CUSTOM_ATK_DEF → "ATK and DEF +X%".
  if (!m[0].startsWith('CUSTOM_PARAM_MULTI_') && tokens.every(t => STAT_NAMES[t] || t === 'CRITICAL')) {
    if (tokens.includes('CRITICAL')) return tokens.length === 1 ? { name: 'Critical Chance X%', effects: 'Critical chance =X%', defaultDuration: '-' } : null;
    const text = `${joinList(tokens.map(t => STAT_NAMES[t]), 'and')} +X%`;
    return { name: text, effects: text, defaultDuration: '-' };
  }
  const changes = [];
  let critical = null, i = 0;
  while (i + 1 < tokens.length && /^M?\d+$/.test(tokens[i + 1]) && (STAT_NAMES[tokens[i]] || tokens[i] === 'CRITICAL')) {
    const value = (tokens[i + 1].startsWith('M') ? -1 : 1) * parseInt(tokens[i + 1].replace('M', ''));
    if (tokens[i] === 'CRITICAL') critical = value; else changes.push({ stat: STAT_NAMES[tokens[i]], value });
    i += 2;
  }
  // What's left is the duration: [WITH_DURATION_][SMALL_|LARGE|<ms>|<turns>][_FOR_…]
  // A size word before a number (MEDIUM_15000) only names the duration the number gives.
  let rest = tokens.slice(i).filter(t => !['WITH', 'DURATION', 'SMALL'].includes(t));
  if (rest[0] === 'MEDIUM' && /^\d+$/.test(rest[1] ?? '')) rest = rest.slice(1);
  const end = rest.indexOf('FOR');
  const dur = (end < 0 ? rest : rest.slice(0, end));
  if (dur.length > 1 || (!changes.length && critical == null)) return null;
  let defaultDuration = '25 seconds', nameSuffix = ' (25s)';
  if (dur[0] === 'LARGE' || dur.length === 0) { /* 25 seconds */ }
  else if (dur[0] === 'MEDIUM') { defaultDuration = '15 seconds'; nameSuffix = ' (15s)'; }
  else if (/^\d+$/.test(dur[0]) && +dur[0] >= 1000) { defaultDuration = plural(+dur[0] / 1000, 'second'); nameSuffix = ` (${+dur[0] / 1000}s)`; }
  else if (/^\d+$/.test(dur[0])) { defaultDuration = plural(+dur[0], 'turn'); nameSuffix = ` ${dur[0]}`; }
  else return null;
  const parts = [changes.length ? statList(changes, '%') : null, critical != null ? `Critical chance =${critical}%` : null].filter(Boolean);
  const name = changes.length ? `${statList(changes, '%')}${nameSuffix}` : `${critical}% Critical${nameSuffix}`;
  return { name, effects: parts.join(', '), defaultDuration };
}

// Older stat changes, from their game config rather than their coded name: an older-form
// config (no `effects`) with isPrimitiveParamBoost, `boosts` [{ paramName, rate }] or
// [{ paramName: 'critical', absolute }], and `duration` { a: 0, b: 0, c: <ms> } (c 0: the
// ability sets it, "-") or false (unlimited, "(unlimited)" in the name). Reads like the
// coded-name form, "ATK and DEF -70% (8s)", "10% Critical (10s)"; a template (every value 0)
// reads "ATK and DEF +X%" with duration "-". Anything else in the config (Iron Wall's ironWallBoostRate, say)
// leaves it to the other readers (docs/decisions.md "Simple statuses (decoder)").
const BOOST_STATS = { atk: 'ATK', def: 'DEF', matk: 'MAG', mdef: 'RES', mnd: 'MND', acc: 'ACC', eva: 'EVA', spd: 'SPD' };
const PARAM_BOOST_KEYS = new Set(['isCustomParam', 'isPrimitiveParamBoost', 'duration', 'boosts', 'funcMap', 'exclusive']);
export function describeParamBoost(params) {
  if (!params?.isPrimitiveParamBoost || params.effects || params.durations) return null;
  if (Object.keys(params).some(k => !PARAM_BOOST_KEYS.has(k) && !/^isCustomParamOf/.test(k))) return null;
  const f = params.funcMap ?? {};
  if (Object.keys(f).length !== 3 || f.entry !== 'entryParamBooster' || f.update !== 'updateTimerParamBooster' || f.exit !== 'exitParamBooster') return null;
  const d = params.duration;
  let defaultDuration, suffix;
  if (d === false) { defaultDuration = '-'; suffix = ' (unlimited)'; }
  else if (d && !d.a && !d.b && Number.isFinite(d.c) && d.c % 1000 === 0) {
    defaultDuration = d.c ? plural(d.c / 1000, 'second') : '-';
    suffix = d.c ? ` (${d.c / 1000}s)` : '';
  } else return null;
  const changes = [];
  let critical = null;
  for (const b of params.boosts ?? []) {
    const keys = Object.keys(b).sort().join(',');
    if (b.paramName === 'critical' && keys === 'absolute,applyHighest,paramName' && critical == null) critical = b.absolute;
    else if (BOOST_STATS[b.paramName] && keys === 'paramName,rate') changes.push({ stat: BOOST_STATS[b.paramName], value: b.rate });
    else return null;
  }
  if (!changes.length && critical == null) return null;
  const values = [...changes.map(c => c.value), ...(critical == null ? [] : [critical])];
  // A template's ability sets the value and usually the duration: "-", as the coded-name form
  // has it (2 of the 3 templates on the Status tab with a duration in their config say "-").
  if (values.every(v => v === 0)) {
    if (changes.length && critical != null) return null;
    if (critical != null) return { name: 'Critical Chance X%', effects: 'Critical chance =X%', defaultDuration: '-' };
    const text = `${joinList(changes.map(c => c.stat), 'and')} +X%`;
    return { name: text, effects: text, defaultDuration: '-' };
  }
  if (values.some(v => v === 0)) return null;
  const parts = [changes.length ? statList(changes, '%') : null, critical != null ? `Critical chance =${critical}%` : null].filter(Boolean);
  const name = changes.length ? `${statList(changes, '%')}${suffix}` : `${critical}% Critical${suffix}`;
  return { name, effects: parts.join(', '), defaultDuration };
}

// { name, effects, defaultDuration } in the sheet's wording (name may be null), or null when any part of the
// status isn't understood yet.
export function describeStatus(params, ctx) {
  if (!params?.effects?.length) return null;
  for (const family of MODE_FAMILIES) {
    const described = family(params, ctx);
    if (described) return described;
  }
  const clauses = [];
  // A Crystal Force ability grants its chase; nothing in the chase's config says so, but its
  // coded name does (CHASE_MODE_FOR_CRYSTAL_BUDDY_MODE_REM_HOLY, CHASE_MODE_FOR_CRYSTAL_FORCE_II_ZIDANE).
  const effectCtx = { ...ctx, inlinesGrants: (params.durations ?? []).some(d => d.saId != null && ctx.statusKey?.(d.saId) === 'TACTICAL_AWAKE_MODE')
    || /^CHASE_MODE_FOR_CRYSTAL_(BUDDY_MODE|FORCE)_/.test(ctx.selfKey ?? '') };
  for (const e of params.effects) {
    const describe = EFFECTS[nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type)];
    const clause = describe?.(e, effectCtx);
    if (!clause) return null;
    clauses.push(clause);
  }
  const durations = describeDurations(params.durations, ctx, params.effects);
  if (!durations) return null;
  // OVERLAP statuses stack with themselves: "cumulable".
  if (nameOf(ctx.conf.STATUS_AILMENTS_PARAM_OVERLAP_TYPE, params.overlap?.type) === 'OVERLAP'
      && params.effects.every(e => ['INCREASE_ELEMENT_ATK', 'INCREASE_ELEMENT_DEF'].includes(nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type)))) {
    clauses.push('cumulable');
  }
  // Tied to another status: cast speed reads "… while in X", everything else
  // ", removed if the character hasn't [X]" (the sheet's majority wordings).
  const allCaps = params.effects.every(e => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type) === 'INCREASE_DAMAGE_THRESHOLD_LV');
  const allCast = params.effects.every(e => nameOf(ctx.conf.STATUS_AILMENTS_PARAM_EFFECT_TYPE, e.type) === 'INCREASE_CAST_TIME_FACTOR');
  for (const { removedUnless } of durations.suffixes) {
    if (allCast) clauses[clauses.length - 1] = clauses[clauses.length - 1].replace(/%NOUN%\w+$/, '') + ` while in ${removedUnless}`;
    else {
      // Tactical statuses that grant something say "user" (56 rows, none say "character").
      const user = allCaps || USER_REMOVAL_MODES.has(removedUnless) || (removedUnless === 'Tactical Awoken Mode' && /^Grants /.test(clauses[0]));
      const unless = `the ${user ? 'user' : 'character'} hasn't [${removedUnless}]`;
      // A multicast's limit joins it, as the sheet's Tactical multicasts have it: "removed
      // after triggering two times or if the character hasn't [Tactical Awoken Mode]".
      const last = clauses.length - 1;
      if (/additional times?, removed after triggering [\w ]+$/.test(clauses[last])) clauses[last] += ` or if ${unless}`;
      else clauses.push(`removed if ${unless}`);
    }
  }
  for (let i = 0; i < clauses.length; i++) clauses[i] = clauses[i].replace('%NOUN%', ' ');
  // Follow-ups on the same trigger merge: "Casts A and B after using a Support ability".
  for (let i = clauses.length - 1; i > 0; i--) {
    const a = /^Casts (.+?) (after using .+)$/.exec(clauses[i - 1]);
    const b = /^Casts (.+?) (after using .+)$/.exec(clauses[i]);
    if (a && b && a[2] === b[2]) clauses.splice(i - 1, 2, `Casts ${a[1]} and ${b[1]} ${a[2]}`);
  }
  // Later clauses continue the sentence: ", casts …".
  for (let i = 1; i < clauses.length; i++) clauses[i] = clauses[i].replace(/^Casts /, 'casts ');
  return { name: statusNameFor(params, ctx), effects: clauses.join(', '), defaultDuration: durations.duration };
}
