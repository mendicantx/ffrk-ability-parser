# Decisions & Domain Knowledge

Decisions made during development: field meanings, naming conventions, sheet column mappings, and parsing choices. Add a new entry whenever something non-obvious is established so future sessions have context.

---

## Sub-action arg field meanings

### `shouldIgnoreDefAndMdef: 1`
Maps to the word **"piercing"** inserted before "attack" in the generated effects text.
Example: "One single **piercing** attack (11.00 each) capped at 199,999"
In the sheet: this ability ignores DEF and MDEF on the target.

### `shouldIgnoreReflection: 1`
Maps to the **Counter** column in the sheet — set to **"N"** (cannot be countered / ignores reflect).
A value of 1 means the attack bypasses magic reflection and cannot trigger enemy counter-attacks.
A value of 0 (or absent) means Counter = "Y".
The parser also uses `counter_enable` from the top-level options: 0 = "N", 1 = "Y".
When either `shouldIgnoreReflection: 1` OR `counter_enable: "0"`, the Counter column is "N".

### `damageThresholdLv: N`
Damage cap boost of N × 10,000 per hit.
`capVal = 9,999 + (N * 10,000)` → e.g. `damageThresholdLv: 1` → cap 19,999.

### `secondaryDamageThresholdLv: N`
Hard cap at **199,999** per hit (ignores the normal 9,999 cap entirely).

### `increaseLv: N` + `maxLv: M` (in a type-8 or type-18 sub-action)
Increases the character's element attachment level by N, up to a maximum of M.
- `maxLv: 5` → "with Secondary Stacking"
- `maxLv: 3` → "with Stacking"
Generated as: `[Attach <Element> N with Secondary Stacking]`
Level 1 omits the number: `[Attach Holy with Secondary Stacking]`

---

## Sheet column mappings

### Soul Breaks sheet "Tier" column
Tier values used for different soul strike categories:
- `XSB` — Extra Zetsugi (soul_strike_category_id: 27, ExtraZetsugiAction)
- `CASB` — Crystal Awakening (Crystal Force abilities)
- `ESB` — Eternal (soul_strike_category_id: 28 `ETERNAL_SHINGI`, EternalShingiAction, action 244). The owner chose the label on 2026-12-25, when the type appeared in battle.js and before the Soul Breaks tab had a row for one. `test/js/parser.tiers.test.mjs` accepts it as an approved label until the tab uses it.

### Eternal soul breaks (ESB), action 244
Added to battle.js in the 2026-12-25 maintenance. The game's `EternalShingiAction` reads these args (`ACTION_ARG_SUPPLEMENTS` fills them in, because the Action Args sheet has no row for 244 yet):

| Arg | Name | Meaning |
|---|---|---|
| arg1 | `wrappedAbilityId` | The ability the soul break casts |
| arg2 | `eternalOpeningAbilityId` | Cast automatically at the start of battle |
| arg3 | `eternalForceStatusAilmentsId` | The user's Eternal Force: Alpha (300000), Beta (300001), Gamma (300002) or Omega (300003) |
| arg4, arg5 | `eternalAttackAbilityId`, `eternalAttackAbilityMaxNum` | Replaces the Attack command, usable arg5 times |
| arg6, arg7 | `eternalDefenseAbilityId`, `eternalDefenseAbilityMaxNum` | Replaces the Defend command, usable arg7 times |

The soul break's JSON also carries an `eternal_shingi_info` block with `force_self_description`, `force_party_description` and `boost_description`. How these go on the sheet (Soul Breaks rows, Other tab, or a new tab as Extra got) is open until the owner has an Eternal soul break's JSON.

### SB Ver
On the Soul Breaks tab, SB Ver is usually a formula that works itself out (owner, 2026-10-27). The Ability Parser's copyable Soul Breaks row leaves that cell blank. Pasting a blank cell clears what's under it, so after pasting, fill the formula back into SB Ver, for example by copying it down from the row above. The preview table still shows the parser's value for reference. The Crystal Commands and Extra rows keep their SB Ver value.

### Counter column
"Y" = enemy can counter-attack; "N" = cannot be countered.
Driven by `counter_enable` (top-level) and `shouldIgnoreReflection` (sub-action arg).

### Status decoder: assignment scanning and decoder dispatch
battle.js assigns statuses as `X[Y.STATUS_KEY]=helper(args)`. `X`, `Y` and `helper` are minified names that change on every repack (for example `A[v.` became `O[m.`, and the Learning Mode helper went from `Or` to `qr`/`Rr`/`zr` to `Wr`).

Decision: the decoder depends on none of those names.
- **Scanning:** `buildStatusAssignments` detects each block's `X[Y.` prefix as the one used most often with known `STATUS_AILMENTS_TYPE` keys (`detectAssignmentPrefix`).
- **Dispatch:** `STATUS_DECODERS` in `status_decoder.js` picks a decoder by the define() module plus a fingerprint of the helper's body: the effect types and option names it uses (`INCREASE_RECEIVED_DAMAGE`, `generalValueToAbilityDamageRateMap`, `ABILITY_BOOST`, `chaseAbilityDoneCountForIsDone`, …). These are game-logic strings, which the minifier leaves alone. When several fingerprints match, the first decoder that accepts the arguments wins.

`test/js/repack.test.mjs` renames the minified names in the snapshot and checks the decoder still gives the same output. If a real repack stops a family decoding, check its fingerprint against the helper body (the decoder page's "Source" panel shows it).

Switching to fingerprints fixed three name-dispatch bugs from the July 2026 repack:
- 74 `LEARNING_MODE_*` statuses weren't decoded (helper now `Wr`).
- `REDUCE_CONSUME_POINT_SHIN_OUGI_FOR_GORDON` wasn't decoded (helper now `hi`).
- 20 `SEQ_ABILITY_REPEAT_*_WHILE_TACTICAL_AWAKE_MODE` statuses were mis-decoded as "Reduced SS Cost" (`oi` now builds sequence abilities).

---

## Extra Zetsugi (XSB) parsing — `ExtraZetsugiAction` (action_id: 243)

### What it is
Soul strike category **27** (`SOUL_STRIKE_CATEGORY.EXTRA_ZETSUGI`). The newest type as of this work,
added after BusterShingi (26). Tier label: **XSB**.

### Arg map (from battle.js `ExtraZetsugiAction`)
| Arg | Meaning |
|-----|---------|
| `arg1` | `wrappedAbilityId` — the main ability executed by the soul strike |
| `arg2` | `abilityCrushSoulStrikeId` — triggered after if a personal ability is equipped |
| `arg3` | extraKiwamiAbilityId #1 |
| `arg4` | replacePersonalAbilityId #1 (hero ability being replaced) |
| `arg5` | extraKiwamiAbilityId #2 |
| `arg6` | replacePersonalAbilityId #2 |
| `arg7–arg12` | same pattern for pairs #3, #4, #5 |

### Wrapped ability (arg1)
A standard ability that executes as the soul strike's main effect.
Has its own sub-actions (the actual attack hit numbers, element, damage factor, etc.).
Also applies statuses to self including:
- `EXTRA_BUDDY_MODE` (status 56415) — the base extra mode status
- Character-specific `EXTRA_BUDDY_MODE_*` (e.g. `EXTRA_BUDDY_MODE_WOL`) — the per-character extra mode

The wrapped ability sub-action 2 contains the attach element effect:
- `type: 8` (INFLICT_SA) OR `type: 18` (ATTACH_ELEMENT_BY_ATTACK_ELEMENT) — varies by character
- Args: `elementIds: [N], processOrder: 1, increaseLv: 3, maxLv: 5`
- Generates: `[Attach <Element> 3 with Secondary Stacking]` grouped with "to user" statuses

### Ability Crush (arg2)
A second soul strike (also EXTRA_ZETSUGI category) triggered AFTER the wrapped ability completes,
**conditional on the character having one of their personal abilities (arg4/6/8/10/12) equipped**
in a PANEL_FLEXIBLE_1 or PANEL_FLEXIBLE_2 receptor slot.
- Appears in the **Other** tab of the spreadsheet
- Shown in generated effects as: "Immediately casts [Ability Crash] if <PersonalAbilityName> is equipped"
- The ability crush is identified in parsing as the EXTRA_ZETSUGI sub-ability that is NOT the wrapped ability

### Extra Kiwami abilities (arg3/5/7/9/11)
The "ultra-crystallized" versions of the character's personal abilities — they replace the personal abilities
during Extra Mode. These go in the **Extra** sheet (gid: 1700445928, tier: XSB).
Identified in parsing by reading `arg3/5/7/9/11` directly from `opts` (not from sub-abilities,
since they appear in the `abilities` array and are found by the heuristic scan).

### Personal abilities (arg4/6/8/10/12)
The hero abilities being replaced by the extra kiwami versions.
These are **NOT in the `abilities` array** of the parsed JSON — they are hero abilities that the character
already owns. They are stored in `parsed.extraZetsugiPersonalAbilityIds` during `parseAbility`
by reading `opts.arg4/6/8/10/12` directly (skips the heuristic scan).
Look up names from the **Hero Abilities** sheet (gid: 329671300, `DB.heroAbilityNameMap`).

### Extra Buddy Mode statuses (`EXTRA_BUDDY_MODE_*`)
Defined in `scenes/battle/statusAilmentsConfig/ExtraBuddyMode`.
Assignment pattern: `c[s.KEY]=p({...})` — same `c[s.KEY]` pattern as BusterAttack.
The base `EXTRA_BUDDY_MODE` (id: 56415) is applied by the soul strike itself; the character-specific
variant (e.g. `EXTRA_BUDDY_MODE_WOL`) is applied by the wrapped ability.

Status decoder (`buildStatusAssignments`) scans this module by searching the raw JS directly
for `c\[s\.(EXTRA_BUDDY_MODE_[A-Z_0-9]+)\]=` — bypasses `extractDefineBlock` which was unreliable
for this module's structure. Decoded by `decodeEbmP`.

### extraRepeat always says "Extra Abilities"
The `extraRepeat: !0` effect uses `abilityCondition:{isExtraKiwamiAbility:true}` — it fires for the specific extra kiwami abilities defined in the soul strike (arg3/5/7/9/11), NOT for all element-matching abilities.

**Decision**: always render as `Extra Abilities trigger 1 additional time (max 5)`. Reason: new extra kiwami abilities are added over time and a dynamic name lookup would go stale without re-parsing every affected soul break.

**Discarded approach**: an earlier implementation looked up ability names from the Extra sheet via `DB.extraByCharacter[charName]` (character → [Name] from the Extra sheet). The infrastructure is still in place (the Extra sheet is loaded into `DB.extraByCharacter` in the status decoder) in case it becomes useful elsewhere.

### Key effect parameters (h() function in ExtraBuddyMode config)
| Parameter | Effect |
|-----------|--------|
| `attachElementIds` | Attach element damage boost by Attach level 1–5: 10/20/30/40/50% |
| `abilityCondition: {anyElementIds:[...]}` | Which element the above applies to (always matches attachElementIds so far) |
| `repeatNum: 1` (default from p()) | Matching element abilities trigger 1 additional time |
| `extraRepeat: !0` | Extra kiwami abilities trigger 1 additional time (max 5) — uses `isExtraKiwamiAbility:true` condition |
| `increaseExecutedDamage: !0` | +30% damage (MEDIUM factor) for matching element abilities |
| `increaseCastTimeFactor: !0` | Instant Cast for matching element abilities (CAST_TIME_FACTOR.MAX) |
| `chaseAbilityAtb: !0` | Triggers [200% ATB 1] after using matching abilities (max 3); default ability ID: 31547024 |
| `flightDuration: N` | No air time for jump abilities (e.g. Kain) |

### Parser implementation files
- **Ability parser**: `app/views/ability_parser/index.html.erb`
  - `parseAbility`: stores `extraZetsugiPersonalAbilityIds` from raw args for action_id 243
  - `generateEffectsText` section 3c: emits "Immediately casts [Ability Crash] if X is equipped"
  - `renderAbility`: calls `renderExtraSheetPreview` (Extra tab) and `renderFollowUpSheetPreview` (ability crush → Other tab)
  - `renderExtraSheetPreview`: generates XSB column preview with tier "XSB"
  - `extraKiwamiParentMap`: built from raw `opts.arg3/5/7/9/11`, maps extra kiwami ability IDs → parent SB info
  - `extraAbilityCrushOtherMap`: built from raw `opts.arg2`, maps ability crush ID → parent SB name
- **Status decoder**: `app/views/status_decoder/index.html.erb`
  - `decodeEbmP`: decodes `EXTRA_BUDDY_MODE_*` statuses
  - EBM scan in `buildStatusAssignments`: raw JS scan for `c[s.(EXTRA_BUDDY_MODE_*)]` pattern

---

## Running battle.js

Decision (owner, 2026-10-23): the tools may run battle.js to read the game's own data, instead of picking values out of the source text.

`app/javascript/ffrk/battle_runtime.js` runs battle.js's AMD modules with stand-ins for what the game framework provides:
- a stub `define`/`require`;
- an auto-creating `FF` namespace;
- underscore 1.13.7 (`public/vendor/`);
- small shims for the game's `util` and `lib/ClassBase`.

It builds the `Conf` modules first, because other modules read `FF.ns.battle.Conf` at build time without declaring it. It returns plain data:
- `conf`: the 194 battle constant tables;
- `statusParams`: the real config (effects, durations, values) for about 6,700 of the 7,965 statuses, via the game's own `StatusAilmentsConfig.getParam`.

In the browser it runs in a Web Worker, isolated from the page. In the Node tests it runs in a `vm` context. The Status Decoder shows this data for every status ("Game data (battle.js)"), and it is the base for describing statuses from the game's data rather than from regex-decoded helper calls. The Ability Parser runs it too, to name statuses the Status tab doesn't have yet.

This depends on battle.js being unpacked byte-for-byte, so the unpacker undoes the packed payload's JS string escapes, keeps UTF-8 (Japanese text), and uses ASCII-only word boundaries.

---

## Describing statuses from game data

Statuses that no helper decoder handles are described from their battle.js config by `app/javascript/ffrk/status_text.js`: one clause per game effect, joined with ", ". A status is described only when every effect is understood, so there is never partial text. Duration comes from the config: TURN gives "N turns", TIME gives "N seconds".

Where the Status sheet words the same thing more than one way, the wording that matches more of the sheet's rows for the statuses being described wins:
- **Element damage and resistance:** "Increases Fire damage dealt by 20%, cumulable" / "Reduces …"; "Fire Resistance +10%" / "-10%".
- **Multicast:** "Fire or Holy abilities trigger 1 additional time".
- **Ability damage:** "Fire or Holy abilities deal 15% more damage".
- **Cast speed:**
  - "Cast speed x2.00 for Fire abilities"; elements slash-joined ("Water/Holy"); "attacks" when the condition isn't ability-only.
  - "Cast speed x… for Fire while in Tactical Awoken Mode" when tied to another status.
- **Tied to another status (other effects):** ", removed if the character hasn't [X]".
- **Category names:** follow the sheet (SHOOTER is "Sharpshooter").

Elements are listed in game order (Fire, Ice, … Poison).

**Names** for single-effect statuses follow the sheet's patterns:
- "Buff Fire 20% (5s)" / "Debuff …", "Resist …" / "Imperil …".
- "Dualcast / Triplecast / Quadracast / Pentacast Fire, Dark 1" ("Prismatic" for all nine elements).
- "Water/Holy Ability Quick Cast 1" and "… Instant Cast …" (`castTimeFactor` 10000000 is instant).
- "Fire, Holy Ability +15% Boost 3", "Summoning +15% Boost 1", "Weakness +9% Boost 1".
- "Damage Cap +20000 1".

The trailing number is the turn count, "(15s)" a timed duration, and "(Tactical)" a status tied to Tactical Awoken Mode.

`decoder.sheet-match.test.mjs` tracks the result. For the 1486 decoded statuses with sheet rows, names matching went from 481 to 1226 and effects from 329 to 1049.

**Mode families** bundle several effects into one sentence, so each is recognised by its effects and composed in the sheet's wording (`MODE_FAMILIES` in `status_text.js`). **Master Mode: <character>** reads: "Casts [Star Strike: X] every 2s (max 5), grants Damage Cap +20000/…/+70000 after 0/…/5 chases, casts [North Star: …] after 15s, removed if user hasn't Master Mode".
- The North Star isn't part of the status. It is the Master soul break's closing follow-up, found on the Other tab under the mode's Source.
- The 15s is the base Master Mode status's timer.
- Instant cast, SB cost and Hero Boost belong to the base [Master Mode] row and are left out, as the sheet does.
- When one ability is listed under several modes on the Other tab, the row under this mode wins.

**Abilities not yet on the Other tab** are written as `<ability missing from Other Tab>` (the old decoder's convention), so a new status is still described and the gap is obvious to fill.

---

## Sheet conventions (owner decisions, 2026-10-23)

The community sheet is the reference: where the tools and the sheet disagree, the tools should match the sheet.

### Element column includes NE
A non-elemental hit is listed as `NE` alongside the real elements (for example `Dark, NE`), in every tab. If a boss resists every other element, the attack falls back to NE, so NE matters. The sheet already does this, including in Other-tab follow-up rows (`Water, NE`).

### Elements that depend on a condition are joined with "or"
When the element depends on a condition, such as the character's attach element, the alternatives are joined with ` or `. Example: Kiros's Buster chase is `Ice, NE or Dark, NE`.

### Hybrid formula
`Hybrid` in the Formula column means the attack deals two damage types (for example physical and magical). It does not mean "Type is NAT": a NAT ability can be Hybrid or not. The Type column is the ability's class (NAT for INBORN abilities). Formula comes from the attacks' sub-action types: PHYSICAL_ATTACK is Physical; BLACK_MAGIC, WHITE_MAGIC, SUMMON and NINJUTSU attacks are Magical; both kinds together, or an INBORN attack, is Hybrid. For example, Firion's "North Star: Rose Requiem" is NAT / Physical. Hybrid rows show both multipliers in the effects, such as "(8.00 or 26.50 each)", and `-` in the Multiplier column.

### Naming
- **Realms (series):** the Soul Breaks sheet's Realm column values: `Core`, `I`–`XVI`, `FFT`, `Type-0`, `KH`, `Beyond`. Effects text uses the same names ("if the character's Realm is VII", "VII characters"). Both tools use `realmName()` in `app/javascript/ffrk/names.js`.
- **Element label:** `NE`.
- **Ability names come from the Other tab** as it has them, Japanese included: the Tactical ATB follow-ups 31545795 and 31545796 are "ATB短縮_10%" and "ATB短縮_20%", (owner decision, 2026-10-24). A follow-up and the status it grants are different things, even when similarly named: 31545795 is a follow-up that grants [111% ATB 1]. The "[ATB_10%]" / "[ATB_20%]" in 34 Status-tab Tactical rows is not these follow-ups' names; those rows are shown as the tab has them, since the Status tab comes first for statuses.
- **Characters:** the Characters sheet is the master list. The decoder corrects JP romanisations in `CHAR_CORRECTIONS` (`app/views/shared/_ffrk_constants.html.erb`): for example `SHERUKU` is Shelke, `ARDEN` is Ardyn, `ORLANDU` is Orlandeau and `CID_HIGHWIND` is Cid (VII). The Cids are `Cid (IV)`, `Cid (VII)`, `Cid (XIV)`, `Cid Raines` (FFXIII) and `Cidolfus` (FFXVI).
- **School "Special":** battle.js names no ability category 18 (Spirit Attacks such as "Spirit Attack: Rain", and Crystal Force abilities). The sheet calls them "Special" (104 Spirit Attack rows in the Other tab), so the parser does too.
- **Tier column:** use the Soul Breaks sheet's Tier when the soul break already has a row. Otherwise derive it from the soul strike category, using the sheet's own labels (Glint, Glint+, CSB, LBG, LBGS, ADSB, …).

### Decoder wording follows the sheet
Where the Status Decoder generates a name or effects text for a status family the sheet already covers (for example Learning Mode), it should produce the sheet's wording.

### Target and Auto Target
- **Target:** the first attack's target. With no attack, the widest target among the sub-actions; otherwise the ability's own range.
- **Auto Target:** repeats the Target ("All enemies", "Self", "All allies") unless the game picks a specific target: "Lowest HP% enemy" (lowercase, the sheet's majority), "Random enemy", and so on.
- **Other-tab follow-ups:** the same rule. A single-target follow-up is "Lowest HP% enemy" (902 rows in the Other tab), and the SB column is "0" (1189 rows vs 389 for "-").

All four previews take these columns, plus Type, Formula, Multiplier, Element and Counter, from `combatColumns()` in `ability_parser.js`. Where the sheet is ambiguous, the most common form in the sheet wins.

### Buster soul breaks
A Buster has two Soul Breaks rows:
- **Break Glint**, under the Buster's own ID. It describes the first use, and its Points is the first use's cost from `buster_shingi_abilities[0]` (0).
- **Break Arte**, under the repeat ability's ID (`arg2`).

### Master soul breaks
A Master (MASB) soul break's Soul Breaks row lists its statuses by name ("Grants [Master Mode], [Master Mode: Firion], …"). Each status is described in its own Status-tab row, which is the style the owner prefers. Its `arg2` (`masterFinishAbilityId`, the follow-up cast when Master Mode ends, "North Star: …") goes on the Other tab with Source "Master Mode: <character>". The Action Args sheet has no arg names for action 239, so `ACTION_ARG_SUPPLEMENTS` fills them in. Supplements fill blanks in a sheet row and never override it.

### Tactical soul breaks
A Tactical (TASB) soul break has two Soul Breaks rows with the same ID (166 of 280 TASB IDs in the sheet):
- **The mode:** NAT, Self.
- **"<name> (Weapon Skill)":** the `weaponSkillAbilityId` attack, Points 0, the same SB Ver.

The parser shows the weapon skill under the soul break's ID and "(Weapon Skill)" name; its on-page ids carry a `-ws` suffix. The mode row's Effects in the sheet is a hand-written summary of the Tactical Awoken Mode status, which the parser doesn't produce yet. TP MAX follow-ups without an Other row are named `TPMAX: <Character>`, like the other follow-ups ("Star Strike: <Character>"). This is a contributor's choice (2026-11-01), accepted by the owner on 2026-11-20, and it goes against the sheet's most common form. On 2026-10-30, 92 of the 93 TP MAX rows used the Japanese middle dot (U+30FB, `TPMAX・Squall (Fire)`); only `TPMAX: Kefka (Dark)` (31547329) used the colon. Existing rows are shown as the sheet has them, so the sheet is mixed until those 92 are renamed.

### Tactical multicasts with a limit (2026-12-05, a contributor's choice; not yet reviewed by the owner)
`SEQ_ABILITY_REPEAT_<N>_TIMES_FOR_ELEMENT_<…>_MAX_<M>_WHILE_TACTICAL_AWAKE_MODE` statuses make abilities of some elements trigger N more times, until they have triggered M times (`seqAbilityDoneCountForIsDone`) or Tactical Awoken Mode ends. The decoder used to give up on any multicast with a limit, so the two without Status rows (3093, 3100) had no text. Now, following the most common forms among the 20 rows on 2026-12-05:
- **Name:** "Dualcast Dark (Tactical) 2", the limit after "(Tactical)" (11 rows; 5 leave it out, 2 say "(Tactical, Max 5)", 1 "(Tactical, Max 1)"). Five additional triggers is "Exacast", the sheet's one name for it (3039 "Exacast Earth, Holy 1"). The parentheses hold only "Tactical" (the contributor's rule, 2026-12-05: the rows with more in them predate the current form). The batch lists the three "(Tactical, Max N)" rows and No Soul Break Cost (Tactical, max 1) (55876) as sheet errors, renamed "… (Tactical) N", along with the rows that name them.
- **Delayed:** one that waits for the Nth use names it before the element: "Exacast 3rd Dark (Tactical) 1" (the contributor's choice; no row has this yet).
- **Effects:** "Dark abilities trigger 1 additional time, removed after triggering two times or if the character hasn't [Tactical Awoken Mode]". Of the 12 rows without an instant cast clause, 6 give the limit with "or if" (3068, 3069, 3073, 3079, 3090, 3099), 4 only "removed if the user hasn't", 2 nothing. The count is in words ("once", "two times") as the decoder's other "removed after triggering" clauses have it; these rows use digits 3 to 1 ("5 times"; 3090 "five times"), and the two with a limit of 1 say "removed after triggering or if".
- **Default Duration:** the limit in turns ("2 turns"), as all 20 rows have it.
- **On one use only** (`abilityUseCountCondition: { equal: 3 }`, counted from when the status is set): "The third Dark ability used triggers 5 additional times, removed after triggering once or if the character hasn't [Tactical Awoken Mode]" (3100, Barnabas's TASB). No row has this yet, so the wording is new.

The "or if" join applies only to multicasts; other statuses with a trigger limit (chases) keep ", removed if …" as a clause of its own. Seven rows of this family also say "Cast speed x999999 for … abilities" (3072, 3078, 3080, 3081, 3083, 3088, 3092), but their game configs have only the multicast effect; worth checking whether that instant cast belongs to another status the soul break grants.

### Tactical Battle Strike modes (2026-12-04, a contributor's choice; not yet reviewed by the owner)
The healers' TASBs give a Tactical Awoken Mode built by battle.js's "devotee" Tactical helper: TACTICAL_AWAKE_MODE_YUNA_II, _SELPHIE, _DEUCE, _RELM and _HILDA. Each has unlimited uses and x2.00 cast speed for its abilities, casts the [111% ATB 1] follow-up while in Tactical Awoken Mode, and casts a Battle Strike that changes once a Weapon Skill has been used. The decoder writes them as Yuna II's, Selphie's and Deuce's rows read on 2026-12-04: "Cast speed x2.00 for White Magic and Bard abilities, White Magic and Bard abilities have zero hone cost, grants [111% ATB 1] after using White Magic and Bard abilities, triggers [Battle Strike: Deuce]/[Battle Strike: Deuce (Activated)] after using White Magic and Bard abilities before/after using Weapon Skill; removed if the character hasn't [Tactical Awoken Mode]", with Default Duration "-".
- Selphie's and Deuce's rows match exactly. Yuna II's differs only by one capital ("Summoning Abilities").
- Relm's row reads "triggers [111% ATB 1]" and "if Weapon Skill hasn't/has been activated when HP was over 30%". Its config is the same as the others', with no HP condition, so it's the one that differs.
- The TP counters (`COUNT_UP_TP_*`) aren't on any row and are left out.
- Hilda's (56884) Battle Strikes, 31547489 戦撃・ヒルダ and 31547491 戦撃・ヒルダ改, aren't on the Other tab yet, so they show as the missing-ability placeholder. The siblings' pairs are named "Battle Strike: X" and "Battle Strike: X (Activated)".

### Chases on allies' abilities (2026-12-05, a contributor's choice; not yet reviewed by the owner)
A follow-up cast when another ally uses an ability (`REGISTER_CHASE_ABILITY_WHEN_ABILITY_DONE_REACT_ALL_ACTOR` with `isAbilityOwner: false`) reads "Casts Turks Flurry after another ally uses a Fire or Lightning ability, removed after triggering six times". A realm limit reads "after another V ally uses an ability", and a condition on damage only reads "after another ally uses a damaging ability" (Ignis's Tactical Chase Mode, 56803; Nabaat's, 56645). The decoder couldn't describe these before. On 2026-12-05, 112 statuses use this effect and 101 have Effects on the Status tab: 31 say "after another ally uses/casts", 10 "when another ally …", 21 "after a/an ally …" (most of them the Link Burst modes, "after a XI ally uses an elemental attack", which cast per element and aren't covered by this wording), and 39 other forms, such as Nabaat's "Chases an ally's damaging attack with [Battle Strike: Nabaat] (max 5)". With it, 31 more statuses decode and 20 more Status rows' Effects match. "uses" is written where some rows say "casts" (52415, 51370, 51976).
- **Gogo's Water Guidance (54696)** says "after using a Water ability", but the game casts it on another ally's Water ability.

**Tactical Chase Mode names.** "Tactical Chase Mode: <character>", with the key's element(s) in brackets: "Tactical Chase Mode: Cloud (Dark)", "Tactical Chase Mode: Ignis". Of the 14 rows whose keys have no RS or ALL, the decoder's name matches 12. Queen's row leaves out the key's Lightning, and Terra's (55895, key CHASE_MODE_FOR_BATTLE_ATTACK_TINA) adds a Fire the key doesn't have. Keys with RS or ALL aren't named.

### Devotion Modes (2026-12-04, a contributor's choice; not yet reviewed by the owner)
The healers' TASBs also grant a Devotion Mode (DEVOTION_MODE_YUNA, _SELPHIE, _DEUCE, _RELM, _HILDA, and Elarra's _URARA_RS): a level from 0 to 2 that the TP MAX follow-up raises, with Hero Boost by level, for 15 seconds. The decoder writes "Keeps track of Devotion Mode: Deuce level (0~2), Hero Boost +10/15/20% at Devotion Mode: Deuce level 0/1/2". All 5 rows on the Status tab read that way on 2026-12-04, with Default Duration "15 seconds", and the decoder matches each exactly. Elarra's RS version is "Devotion Mode: Elarra (RS)", as its row names it. Hilda's (56883) isn't on the tab yet.

### Dual Awoken soul breaks
A Dual Awoken (DASB) soul break has two Soul Breaks rows with the same ID, like a Tactical soul break:
- **The soul break itself.**
- **"<name> (Dual Shift)":** the `dualShiftAbilityId` (arg2) ability, Self, with the same SB Ver.

The parser shows the Dual Shift under the soul break's ID and "(Dual Shift)" name; its on-page ids carry a `-ds` suffix. Both kinds of second row ("(Weapon Skill)" and "(Dual Shift)") come from `SECOND_ROWS` in `ability_parser.js`.

### Action 226 arg1 is not a wrapped ability
`SubActionAction` (action 226) never reads its own arg1: battle.js uses only arg6 and the parent ability's args. arg1 points at a related ability, such as a mode's chase (Trey's Dual Shift points at the Dual Awoken Mode II chase, Rain's Zenith at its Spirit Attack). `ACTION_ARG_SUPPLEMENTS` names it `relatedAbilityId`, so the parser no longer describes the related ability's effects as the ability's own.

### Party conditions on Infusions
A party condition that counts allies with an Infusion reads "…if there are 0-1/2+ allies with Attach Dark" (the sheet writes "2+ allies with Attach Earth"). A wrapped ability's party-condition IF/ELSE is one conditional clause, like a direct ability's. Crystal Force I is a Crystal soul break's arg2 and Crystal Force II its arg3.

### Weapon skill Gold conditions
A Tactical soul break's weapon skill grants its Gold effect when its condition is met, and its Blue effect otherwise. A party-count IF/ELSE on a weapon skill is written in the weapon skills' usual form, Gold first: "grants [Earth Ability FFV Boost (Tactical)] to the user if there are 3+ V allies in the party, grants [Earth Ally 200% ATB 1 Follow-Up (Tactical)] to the user if not" (Bartz). The sheet writes 72 weapon-skill rows this way, "grants [X] to user if Level 2+ EnEarth, grants [Y] to user if not" (41 of them mined), and 12 in the tier form "[Blue]/[Gold] if there are 0-2/3+ …" (4 mined). For party counts alone it's close: Gold first in 9 rows (5 mined: Celes, Cyan, Zell, Ward, Kimahri), tiers in 12 (4 mined: Matoya, Josef, Cid (IV), Xezat). The user asked for Gold first, to match the other weapon skills. Grants to enemies keep the tier form. 41 weapon skills in the toolkit export change. (2026-11-16, a contributor's choice, accepted by the owner on 2026-11-20.)

### Party conditions whose branches grant several things
When each branch of a party-condition IF/ELSE grants to more than one target, what both branches grant is listed as usual and only the difference is conditional. Eiko's AASB grants [Critical Chance +50% (25s)], [High Quick Cast 2] and her Awoken mode in both branches, plus [100% Critical (25s)] to all allies with 4+ IX allies or [Soul Break Gauge +250] to the user otherwise: "grants [Critical Chance +50% (25s)] and [High Quick Cast 2] to all allies, grants [Awoken …] to the user, grants [Soul Break Gauge +250] to the user/[100% Critical (25s)] to all allies if there are 0-3/4+ IX allies in the party", as the sheet's row has it. If the ELSE branch has nothing left, the block is a one-sided grant, and an IF that only checks for the allies it grants to isn't shown ("Grants to the allies of one job, series or Infusion"): "grants [Dark +70% Boost 1] to all allies with Attach Dark" (Vayne's Glint++, as on the sheet). Before this the parser read only the first grant in each branch: it lost the grants to the user and listed the shared ones in both tiers. 11 rows in the toolkit export change (Eiko, Amarant, Freya and Cinque CASB, Yuffie and Leo ZSB, Leo DASB, Penelo, Vayne and Reynn Glint++, Sice). (2026-11-16, a contributor's choice, accepted by the owner on 2026-11-20.)

### Status blocks inside a hybrid attack's branches (2026-11-17, a contributor's choice, accepted by the owner on 2026-11-20)
A hybrid attack is an IF/ELSE on ATK < MAG, with the magic attack in one branch and the physical in the other. When both branches hold the same status block after their attack, that block is read once, like a top-level one. Wedge's Triple Star causes Imperil Prismatic 30% with 4+ Thief/XIX/XX allies and 10% otherwise, after either attack: "causes [Imperil Prismatic 10% (15s)]/[Imperil Prismatic 30% (15s)] on enemy if there are 0-3/4+ Thief/Beyond/Core allies in the party". Before this the parser listed both tiers as if both applied. Vincent's SASB and Vayne's AASB change the same way. A status a block grants to "whoever sub-action N hit" (HIT_ACTOR with `processOrder: N`) goes to that sub-action's target, as for ungrouped statuses. So tiers on enemies are caused ("causes … on enemy"), where the parser used to write "grants" with no target. 24 rows in the toolkit export change: the 3 hybrid ones, 14 party-count imperils and debuffs that are now caused (Wakka, Edgar, Steiner, Sazh, Curilla, Reks, Sice, …), 5 whose tiers go to allies and enemies, and Terra's and Serah's weapon skills ("causes [Blind] on enemy", in its place among the clauses). Tiers that go to allies and to enemies keep "grants" with each target ("[Quick Cast 1] to all allies/[ATK, DEF, MAG, RES and MND -50% (15s)] to enemy", Barret's SASB). The sheet writes those as two clauses.

### Party conditions with several thresholds
IF / ELSE IF / ELSE blocks on the same kind of ally are listed fewest allies first, as in the sheet's "0-3/4/5 VII allies": "Grants [A]/[A], [B]/[A], [C] to the user if there are 0-2/3/4+ Sharpshooter allies in the party". Job names follow "Job names" below.

When every tier goes to the same target, the target is written once, after the last tier; tiers with different targets keep their own. On 2026-11-16, 102 sheet rows (Soul Breaks and Other tabs) write "[A]/[B]/[C] <target> if …" or leave the target out, and 25 repeat it per tier. Tiers that all go to enemies are caused: "causes [Imperil Fire 10% (5s)]/[Imperil Fire 20% (5s)]/[Imperil Fire 30% (5s)] on enemies if there are 0-1/2-3/4+ allies with Attach Fire" (Genesis's and Wedge's mined rows say "causes"; the parser used to write "grants … to enemies/… to enemies").

The clause goes where its IF block is in the ability, not after all the grants. For the element CSB+ that's right after the chain, as on the sheet. Over the 150 rows in the toolkit export that change, the order of the bracketed statuses agrees with the sheet more in 65 rows and less in 8.

The older Infusion count, `partyCondition: { attachElementIdCount: { 100: { greaterEqual: 4 } } }`, is read like `countMatchedByBuddyCondition` with `hasAnyAttachElementByElementIds`. Before this the parser didn't recognise it, and listed all three tiers as if all were granted ("causes [Imperil Fire 30% (5s)], [Imperil Fire 20% (5s)] and [Imperil Fire 10% (5s)] on enemies"): 12 imperil and 22 Buff CSB+.

Open for the owner: the 21 mined "Buff" CSB+ rows (Kain, Rydia, Zell …) put the tiers first, "grants [Buff Dark 10% (5s)]/…/[Buff Dark 30% (5s)] if 0-1/2-3/4+ allies have any [Attach Dark], grants [ATK +50% (25s)]". In 17 of them the game grants [ATK +50% (25s)] first, so the parser lists it first. Their "if 0-1/2-3/4+ allies have any [Attach Dark]" (18 rows) is also less common than "allies with Attach Dark" (84 rows), which the parser keeps. (A contributor's choice, accepted by the owner on 2026-11-20.)

### Grants to the allies of one job, series or Infusion (2026-11-07, a contributor's choice, accepted by the owner on 2026-11-20)
A sub-action can target only the alive allies matching an actor condition (`ALIVE_BUDDIES_BY_ACTOR_CONDITION` with `target_arg: actorCondition: { anyJobId: [600017], isAlive: true }`). When that condition is a job or series, the grant reads "to all <job/series> allies": "grants [Master +30% Boost 1] to all Witch allies". Several are joined with "or" ("to all Spellblade or XII allies"). This follows the sheet's most common form for such grants: 20 rows say "to all <X> allies" ("to all Knight allies", "to all FF7 allies"), 6 say "to <X> allies" ("to Summoner allies"). When the condition is an Infusion, the grant reads "to all allies with Attach Ice", with several joined as "Attach Ice or Attach Dark". On the sheet, 5 rows say "to all allies with Attach <X>" and 2 say "to allies with Attach <X>". Of those that name several elements, 3 use "or Attach" and 1 uses "/Attach". The sheet has no rows for "has any Infusion" or "has none", so those read "allies with an Infusion" and "allies without an Infusion". Other actor conditions (a status the ally has, 65 grants in the toolkit and mined exports; a character ID, about 20) aren't read yet and keep no target.

Such a grant is often inside an IF that only checks one of those allies is alive (party condition, 1+ of the same job, series or Infusion, no ELSE). That IF changes nothing, so it isn't shown. The parser compares the two conditions as game data, too, so an Infusion condition with "or no Infusion" (`any: { hasAttachElement: false, hasAnyAttachElementByElementIds: [102] }` in both) is dropped like the rest: Cidolfus's and Wakka's soul drives read "grants [Attach Lightning] to all allies with Attach Lightning or without an Infusion" (2026-11-10). The parser used to write these as "if there are 0/1+ Witch allies in the party", which reads as if the user or the party gets the status. 7 North Star rows on the Other tab still say that (2026-11-07): Lion Slash 23420022, King of the Ring 20670030, Master General 22490033, Rookie's Fury 23020031, Strange Bedfellow 20810040, Dark Cloud Lightning Strike 20460023 and King of the Blitz 22090035. North Star: Princess's Racket (20360065) says "to Summoner allies". For Infusions, 5 North Stars say "if there are 0/1+ allies with Attach <X>": Beacon for the Future 20320028, The End 20510026, Lunar Shot 20990023, Odin's Painting 22160023 and Water Veil 22960020. Two more say "grants [200% ATB 1] if EnFire" (Wings of Gloceana 20200028) and "if EnHoly" (Guiding Melody 22300023), the parser's old reading of a party condition on a single element (`hasAttachElementByElementId: 100`, 1+ allies with Attach Fire), which it now reads like the list form.

Super Raiments for two Infusions (Edea, Ultimecia, Noel) check the user's own Infusion first: IF the user has Attach Dark, the grant goes to the allies with Attach Dark; ELSE IF an ally has Attach Ice, to the allies with Attach Ice. The user's Infusion decides who gets it, so the row says so, in the sheet's "if the user has Attach Fire, … otherwise" form (8 rows say "if the user has Attach", 12 "otherwise"; "element of entry damage changes to Fire/NE if the user has Attach Fire, Wind/NE otherwise"): "grants [Sorcery +15% Boost (15s)] to all allies with Attach Dark if the user has Attach Dark, to all allies with Attach Ice otherwise". The ELSE IF's own check (an ally has Attach Ice) only says who gets it, so it isn't shown. This spells out more than the sheet did. On 2026-11-16 its one mined row said "to allies with Attach Dark or Attach Wind" (Ultimecia), and the older rows said "to En-Ice/Dark members". Neither says that a user with Attach Dark grants nothing to the allies with Attach Ice. Edea's (22200038) and Noel's (22450040) rows have since been entered in this form (2026-11-17). Before this the parser wrote only the first branch ("to all allies with Attach Dark if EnDark"). (2026-11-16, a contributor's choice, accepted by the owner on 2026-11-20.)

A stat choice inside such a grant (Wedge's Super Raiment: IF an ally has Attach Wind, then IF ATK < MAG Sorcery, ELSE Deadly Strikes) is an either/or grant ("Either/or grants" below): "grants [Deadly Strikes +15% (15s)] or [Sorcery +15% Boost (15s)] to all allies with Attach Wind based on ATK or MAG". The sheet's rows say "Deadly Strikes or Sorcery Damage +15% to En-Wind members" (Wedge, Ultros, Vayne). Before this the parser left out Deadly Strikes.

### Learning Mode and Devotion Mode levels (2026-11-07, a contributor's choice, accepted by the owner on 2026-11-20)
A Star Strike or TP MAX follow-up raises the level of a mode its soul break gave the party (Learning Mode, Devotion Mode). In the game data this grants "Increase Status Level" (50694) with a level key (`learningModeEcho`, `devotionModeSelphie`), sent to the alive allies who have that mode (`actorCondition: { hasSaId: 56773 }`). The parser names the mode from that status ID, from the Status tab: "increases Devotion Mode: Selphie level by 1 to all allies". It goes after the grants, and "Increase Status Level" isn't listed as a grant. On 2026-11-07 the sheet words these "increases <mode> level by N to all allies" in 25 of 35 rows. The others say "for all allies" (3), have no target (3) or leave out "by N" (6).

A soul break with two Learning Modes raises one or the other by what the user has: Realm Synergy (12 in the toolkit and mined exports), Job Synergy (3) or a status (2, "[Learning Mode: Mog II]"). That reads "increases Learning Mode: Rosa (IV) or Learning Mode: Rosa (Holy) level by 1 to all allies if the user has/does not have Realm Synergy", after the sheet's own "[Damage] or [Ice Damage] +5% to party if user has/does not have Realm Synergy" (Starry The End). The sheet spells out two of these (Star Strike: Mog, Star Strike: Eiko II, in prose). Ten leave the Learning Mode out and say only "increases Hero Boost level by 1": Lenna, Vanille, Selphie, Yuna II, Sazh, Rosa, Relm, Cait Sith, Sarah and Aria.

### Chains (CSB and LBC) (2026-11-08, a contributor's choice, accepted by the owner on 2026-11-20)
A chain soul break starts a chain that counts the abilities of one element, job or realm. A CSB (action 184, `ComboAction`) wraps the ability that grants its statuses through arg1, which the Action Args sheet calls `_getFirstAbilityId`. The parser follows it like any other wrapped ability. An LBC (action 232, `LimitBreakComboAction`) wraps its attack the same way. Both list up to four (comboType, comboCondition, boostCoefficient) triples. comboType 1 is an element, 2 a job and 3 a realm. boostCoefficient 150 is a +50% field. The chain clause uses the sheet's most common wording (2026-11-08):
- **CSB:** "Activates Dragoon Chain (max 150, field +50%)", first, before the grants. 173 of 219 CSB and CSB+ rows use it. 44 use older forms ("Activates Fire Limit Chain (150) & 50% Fire Field").
- **LBC:** "activates Ice Chain (max 150, field +0%) or adds 25 to the current Ice Chain maximum limit", after the attack. An LBC that finds a matching chain running extends it instead (arg8, `addComboMaxNum`). When arg7 (`addComboNum`) is set, the extension also raises the chain's count, and the clause adds "and increases the current chain count on all enemies by 10". 174 of 229 LBC rows use this form (173 with the extension clause). 55 use the older "activates Ice Chain (150 or +25), Chain Force Mode & Instant ATB 1 to user".
- **Several conditions:** the chain is named with "/" ("Core/Beyond", 6 rows; "Core or Beyond", 1). Core comes first in all 7, though the LBC data lists Beyond first.

On the 264 mined chain soul breaks whose sheet rows use these forms, the parser's chain clause matches 244. The 20 that don't:
- 13 sheet rows leave out the count increase that the data has. Their IDs: 20510020, 20550022, 20570031, 20780017, 20970031, 22220019, 22230025, 22470021, 22610022, 22660016, 23010019, 23070018 and 23190022.
- Two sheet rows mention a count increase the data doesn't have: 20270039 and 20500031.
- Two say "Summoning Chain" (see "Job names").
- One says "Core or Beyond".
- One says "Tactics Chain" for FFT (22140015). The realm stays "FFT", as in the Realm column. The sheet's three FFT chain rows say "Tactics" (1) or "T" (2), and elsewhere it writes "FFT allies" (2) and "Tactics allies" (1). This one is for the owner.

### Job names (2026-11-08, a contributor's choice, accepted by the owner on 2026-11-20)
Jobs (`JOB_ID`, in chains, party conditions and actor-condition targets) use the sheet's names: DRAGON_KNIGHT is "Dragoon" (16 rows vs 1 "Dragon Knight"), MYSTIC_KNIGHT is "Spellblade" (8, none "Mystic Knight"), SORCERER_I and SORCERER_II are "Mage I" and "Mage II" (11, none "Sorcerer"), SHOOTER is "Sharpshooter". The others read like schools: "Summoner" (6 rows vs 3 "Summoning"), "Warrior I", "Witch". `jobName()` in `ffrk/names.js`, in both tools.

### Nine-element statuses in Effects (2026-11-08, a contributor's choice, accepted by the owner on 2026-11-20)
The same status for all nine elements is written once as "Prismatic", as in the Status tab's names ("Prismatic +30% Boost 1"): "Causes [Imperil Prismatic 10% (15s)]" for [Imperil Fire 10% (15s)], …, [Imperil Poison 10% (15s)]. All 10 Link Assist rows on the Other tab write it so (one as "Prismatic Imperil"). So do all 15 Linked Burst Mode rows on the Status tab ("[Buff Prismatic 10% (15s)]").

### Attack wording
The Effects text follows the sheet's majority wording:
- A hit on all enemies is a **group** attack: "One group attack (8.00)".
- "(x each)" is used only for more than one hit: "Six single attacks (0.90 each)", but "One single attack (26.50)".
- Ranged, piercing and jump go between "single"/"group" and "attack(s)", in that order: "Seven single ranged attacks (0.90 each)", "One single piercing attack (11.00)", "One single ranged jump attack". Counts over the Soul Breaks and Other tabs on 2026-11-10: "single ranged" 591, "group ranged" 113, "single ranged jump" 142, "single piercing" 108, "single ranged piercing" 22 vs "single piercing ranged" 4; the trailing ", ranged" / ", ranged, jump" only 14, and "piercing single" none. This raised the mined-soul-break check from 86.8% to 87.0%. (A contributor's choice, accepted by the owner on 2026-11-20.) "Hybrid" isn't generated yet; where it is, its place next to "ranged" is close in the sheet ("hybrid ranged" 43, "ranged hybrid" 40) and needs the owner.

### Either/or grants
A soul break that grants one thing if the user's ATK is below their MAG (or MND) and another otherwise (an IF/ELSE on `actorCondition: isAParamLessThanBParam`) reads "grants [ATK +50% (25s)] or [MAG +50% (25s)] to all allies based on ATK or MAG", as a clause of its own in the grants' place, so that "based on" covers only it: "grants [ATK and MND +50% (25s)] or [MAG and MND +50% (25s)] to the user based on ATK or MAG, grants [Attach Fire with Stacking], [Damage Cap +10000], … to the user" (Vincent's row splits it out the same way). The ELSE branch (the physical side, as in "0.90 or 3.05 each") comes first, and the stats follow the same order: "[Critical Chance +50% (25s)] or [DEF and MND +30% (25s)] to the user based on ATK or MND". "Based on X or Y" is the sheet's form for one or the other (18 rows, one of them a grant: Chaos Eclipse's Weapon Skill, "[Chaos Form ATK Boost]/[Chaos Form MAG Boost] based on ATK or MAG"), like the EnElement splits ("based on EnFire or EnIce", 67 rows); "based on X and Y" is an attack's damage stats (58 rows), so it isn't used for a grant. It doesn't say "whichever is higher" or that a tie goes to the first; neither do the EnElement rows. Counts over the Soul Breaks rows with this form on 2026-11-15: ELSE branch first 10 (Cecil (Paladin), Reno and Rude DASB and CSB, Vincent, Vayne SASB and DASB, Wedge, Kurasame DASB), IF branch first 3 (Vayne ZSB and CSB, Kurasame CSB); no condition 11, "if the user's ATK < MAG/ATK >= MAG" 1, "depending on whether the user's ATK or MAG is higher" 1; the prose rows (Ultros, Wedge CSB) put ATK first too. Spelling the split out goes beyond the sheet's majority (11 rows leave it out), because "[Critical Chance +50% (25s)] or [DEF and MND +30% (25s)]" doesn't say which stat decides; readers know the conditional form from Tactical weapon skills. No status grant on the sheet says "based on ATK and MAG", which the parser used to write. What both branches grant is listed as usual, and a hybrid attack's branches count too. Branches that grant to different targets each keep theirs: "[Buff Prismatic 20% (15s)] and [Instant Cast 1] to all allies or [Tactical Chase Mode: Shadowsmith (RS) (Prismatic)] to the user based on ATK or MAG" (the sheet's one such row puts the IF branch first with "if the user's MAG is higher than ATK, … otherwise"). Before this the parser listed both branches as if both were granted ("grants [MAG +50% (25s)] and [ATK +50% (25s)]"); 17 rows in the toolkit export change. A condition written with commas (`{ a: atk, b: matk }`) used to read "based on ATK, and MAG"; 14 hybrid Buster and Weapon Skill attacks now read "based on ATK and MAG". (A contributor's choice, accepted by the owner on 2026-11-20.)

The Status tab has Vincent's Chaos Form statuses the other way round from the game data: 51629 `CHAOS_MODE_ATKUP` raises ATK, DEF and RES, but the tab calls it "Chaos Form MAG Boost" with "MAG, DEF and RES +50%"; 51630 `CHAOS_MODE_MAGIC_ATKUP` raises MAG and is called "Chaos Form ATK Boost". The parser uses the tab's names, so its follow-up 31542012 reads "[Chaos Form MAG Boost] or [Chaos Form ATK Boost] to the user based on ATK or MAG" with the ATK branch first. For the owner.

### Hidden counters
Some soul breaks keep a count for their own mode in a shared status, keyed by an option: `saId: 50713, option: { key: gogekiBiggs, stateLevel: 0, maxLevel: 2 }` (Biggs's ASB, whose follow-up goes up a Cap Break level per Earth ability, "1/2/3+"). The shared statuses are `STATE_LEVEL_BY_GENERAL_VALUE` (50713; its Status-tab row is only the coded name) and `STATE_LEVEL_BY_GENERAL_VALUE_WHILE_ACCEL_BUDDY_MODE` (55193, not on the Status tab; Faris, Lightning (Holy) and Jill's Accel ASBs). The grants leave them out, as they do "Status Level …" trackers: on 2026-11-16 none of the 27 mined Soul Breaks rows whose soul break grants 50713 lists it, nor do the rows for the 5 Accel ASBs (Biggs, Cloud (Dark), Faris, Lightning (Holy), Jill). What the count does is in the mode's or follow-up's own row. The named trackers ("Final Heaven Level", "Apex Jump Level", and the other `STATE_LEVEL_BY_GENERAL_VALUE_WHILE_*` statuses) are still listed, as the sheet lists them (199 of 200). 55193 still gets a Status row in the "Not on the Status tab" list. 33 rows in the toolkit export change, 12 of which now match the sheet. (A contributor's choice, accepted by the owner on 2026-11-20.)

### Heals
A party heal that also revives (sub-action type 12, `HEAL_HP_OR_HEAL_DEATH`: `factorForHealHp`, `rateOfMaxHpForHealDeath`) reads "Restores HP (105), removes KO [Raise: 100%]", first in the Effects. With a raised cap (`damageThresholdLv`), both clauses carry it: "Restores HP (105) capped at 19999, removes KO [Raise: 100%] capped at 19999". Counts over Soul Breaks rows that start with a heal, on 2026-11-11: 189 heal only, 38 heal and revive without a cap; of the capped ones, 28 cap both clauses and 7 only the heal. [Raise: N%] is the Status tab's name (-3 to -8). The parser used to read `factorForHealHp` but never wrote it, so these soul breaks lost the heal and the revive (71 in `toolkit/` and `mined/`, all of them healers' DASBs, ZSBs, AASBs and SASBs). (A contributor's choice, accepted by the owner on 2026-11-20.)

A heal with no attack leaves Formula blank. That's every heal-only Soul Breaks row (238) and 35 of the 42 heal-only Other rows (2026-11-17). The 7 that say "Magical" are the Battle Strikes and Spirit Attacks of Yuna, Selphie and Elarra. Before this, the parser wrote "Magical" on all of them. (A contributor's choice, accepted by the owner on 2026-11-20.)

### Rank of the triggering ability
Many follow-ups of Awoken and Dual Awoken modes scale with the rank of the ability that triggered them. In the game data this is an IF / ELSE IF … / ELSE chain on `abilityCondition: { grade: { greaterEqual: N } }`, highest rank first, and the ELSE is rank 1. The sheet writes every rank's value in rank order and then "at rank 1/2/3/4/5 of the triggering ability". That's 31 Other rows on 2026-11-17, against 1 with "at triggering ability rank" and 1 with "at ability rank". So the parser writes:

- **Heals:** "Restores HP (10/15/25/35/45) at rank 1/2/3/4/5 of the triggering ability". If the same chain appears in both branches of another condition, it's written once (Aria's D: Tears of the Priestess).
- **Attacks:** "Six single attacks (0.24/0.37/0.45/0.63/0.76 each) at rank 1/2/3/4/5 of the triggering ability". Caps are listed the same way when they differ: "capped at 19999/29999/39999/49999/59999".
- **Grants:** "Grants [HP Stock (500/1000/1500/2000/3000)] at rank 1/2/3/4/5 of the triggering ability".
  - Names that differ in one number are merged inside one pair of brackets. The sheet does this in 5 rows (4 HP Stock, 1 Barrier Dance) and writes "[HP Stock (500)]/[HP Stock (1000)]/…" in 1.
  - Names that differ any other way stay "[A]/[B]/…".
  - The sheet leaves out "to all allies" on these, 5 rows to 1, so the parser does too. Other targets are kept.
  - Anything every rank grants is listed as a normal grant.

A chain whose ranks skip some would read "1-2/3+". None of the exports has one.

Before this, heals were listed once per rank ("Restores HP (45), restores HP (35), …"). Grants showed only the top and bottom rank ("[HP Stock (3000)] or [HP Stock (500)]"), and so did attacks ("(0.24 or 0.76 each)"). Across `toolkit-combined/` that's 24 follow-ups. 18 now read as the sheet does, Eiko's 乙女の想い included. Not yet handled:

- Trailing Combo, a fixed-damage attack ("deals 10000/20000/… damage").
- Dual Clearsight Grimoire, a hybrid attack.
- A rank attack's "100% hit rate". The parser doesn't write that for these follow-ups yet.

(A contributor's choice, accepted by the owner on 2026-11-20.)

### Statuses that cast a follow-up (decoder)
- **Natural Cure / Zenith Cure:** all 21 Natural Cure statuses describe their follow-up ("Grants [HP Stock (6000)] when HP fall below 20%, removed after triggering"); 8 of the follow-ups also have an Other row ("Zenith Cure: X", Source "Natural Cure: X"; Yuna's says "Zenith Mode: Yuna"), 13 have none. They're inlined: the 13 get no row, and the 8 rows are to be removed from the Other tab (the batch doesn't remove rows; on 2026-11-28 they were rows 1099, 1104, 1106, 1108, 1119, 2152, 2200 and 2511; after the 2026-11-29 reload, 1100, 1105, 1107, 1109, 1120, 2153, 2201 and 2514).
  - **The decoder writes them** (2026-11-29): "Natural Cure: <character>", "Grants [X] when HP fall below 20%, removed after triggering", Default Duration "15 seconds", as 20 of the 22 filled rows do (3 of the 20 start with a stray space; Rosa's has "-" for its duration). [X] is the follow-up's Other-tab Effects ("Grants [X] to the user"), or `<ability missing from Other Tab>` without one. All 23 `ULTIMATE_AUTOLICARE_*` statuses in battle.js have the same config, so they're recognised by that and their coded-name prefix (オートリケア, "auto-recare", romanized with an L in every one). Relm's (54813) and Ovelia's (55640, Effects blank) are the ones the tab still needs; Relm's follow-up 31543795 has an Other row, so it reads "Grants [HP Stock (3000)] and [Quick Cast 1] …". Two coded names needed character corrections: POLOM → Porom, ERIA → Aria (their Crystal Force Modes too).
- **Dual Awoken mode names from the coded name** (2026-12-01, a contributor's choice; not yet reviewed by the owner). When neither the Other tab nor its partner's follow-ups name a Dual Awoken mode, the decoder now takes the form of the other mode of the pair if the Status tab names it: Dual Awoken Dark Mode II (50498030) reads "(Garland II)", as its Mode I row does. Pairs on the tab are named alike, so this raised decoder.sheet-match's Dual Awoken name matches from 341 to 448 (all names 3211 → 3318). Otherwise a second soul break's II is "v2" wherever it is in the key: at the end (`FANG_DRAGOON_II`) or before the element or school (`TIFA_II_MONK` → "(Tifa v2)"); the tab writes "v2" in 83 names and "II" in 11. Before this, a mid-key II was title-cased ("(Garland Ii)", "(Tifa Ii)"). With the 2026-12-01 data, those two are the only statuses without a Status-tab name whose name changed.
- **Tactical ATB statuses: Quick Cycle or Follow-Up.** A status tied to [Tactical Awoken Mode] that casts an ATB follow-up after every matching ability is a Quick Cycle: each use speeds up the next, so the boost keeps cycling ("Lightning 125% ATB Quick Cycle (Tactical)", named with the granted ATB without its count). One removed after a number of triggers (`chaseAbilityDoneCountForIsDone`, usually 1) is a Follow-Up, named with everything it grants, counts included: "Ice 200% ATB 2 Follow-Up (Tactical)", "Holy 200% ATB 2, Instant Cast 2 Follow-Up (Tactical)". On 2026-11-28, 59 of the 62 Quick Cycle rows on the tab have no trigger limit in the game data. All 6 Follow-Up rows have one: 5 trigger once (56010, 56075, 56127, 56455, 56722), and 56443 "Earth Ally 200% ATB 1 Follow-Up (Tactical)" four times. The other 3 Quick Cycle rows have a limit of 1: 56195 "Lightning 200% ATB Quick Cycle (Tactical)", and 55811 and 55812, named as 125% Quick Cycles though the game data has them casting the one-shot 200% follow-ups (backlog). The decoder names ones with a limit Follow-Up from then on (56008, 56076, 56134 in the batch). Since these follow-ups have no Other row, the parser hands the decoder the Effects of an ability in the paste that the Other tab doesn't have, from its card (2026-12-05). Before that, a new one such as 56802 (Ardyn's TASB, casting the shared 31546558 ATB短縮, "Grants [200% ATB 2] and [Instant Cast 2] to the user") had no name and read "Casts <ability missing from Other Tab> after using a Fire or Dark ability, …". It now reads "Fire, Dark 200% ATB 2, Instant Cast 2 Follow-Up (Tactical)": "Grants [200% ATB 2] and [Instant Cast 2] after using a Fire or Dark ability, removed after triggering once, removed if the user hasn't [Tactical Awoken Mode]". Tactical Chase Modes (`CHASE_MODE_FOR_BATTLE_ATTACK_*`, "Tactical Chase Mode: Cloud (Dark)") also have a limit, but cast a Battle Strike, so they're left out. (A contributor's choice, from the user's reading of the name; not yet reviewed by the owner.)

### Effects punctuation
Effects text is one sentence in the sheet's most common style:
- Clauses are joined with ", ", and a following verb is lower-case ("…capped at 19999, grants [X] to the user").
- No final period.
- Statuses are listed as "[A], [B] and [C]", in follow-ups too.
- An attach element chosen by the entry attack: "grants [Attach Fire 2 with Stacking]/[Attach Earth 2 with Stacking] if entry damage was Fire/Earth" (42 rows, vs 22 for "based on").
- "to the user".
- Caps have no thousands separator ("19999").

This holds in every ID range of the sheet, including the newest soul breaks (about 2:1). Rows written in the other style ("capped at 99,999. Grants … to user.") are the minority.

### Learning Mode wording (decoder)
The Status sheet's Learning Mode rows use several wordings, so the decoder uses the most common one:
- **Name:** `Learning Mode: <Character>`, plus `(<Element or category>)` only when the character has more than one Learning Mode and this one is conditional, for example `Learning Mode: Aerith (Wind)`.
- **Effects:** `Keeps track of Learning Mode: <Character> level (0~5), <Qualifier> attacks deal 5/10/…% more damage at Learning Mode: <Character> level 0/1/2/3/4/5`, or `increases damage dealt by 5/10/…%` when there is no condition. No trailing period.
- **Damage table:** taken from the status's arguments, otherwise the helper's own default (some helpers use 25–50%), otherwise 5–30%.

About 20 older sheet rows use the decoder's previous wording and now differ. `test/js/decoder.sheet-match.test.mjs` tracks how many names and effects match the sheet; the counts may only go up.

### Zenith Mode wording (decoder)
`Zenith Mode: <Character>` statuses (`ULTIMATE_BUDDY_MODE_*`) use the sheet's most common order (176 of 307 rows): Infusion, cast speed, extra triggers, Spirit Attack, zero hone cost, maximum HP, Astra, "removed if the character hasn't [Zenith Mode]". For example: "Increases [Fire/Earth Infusion] damage bonus by 20%, cast speed x1.10 for PHY attacks, Fire or Earth abilities trigger 1 additional time, casts Spirit Attack: Rain after using three Fire or Earth abilities (max 1), Hero Abilities have zero hone cost, maximum HP +1500, grants [Astra] after taking the next action, removed if the character hasn't [Zenith Mode]".
- **Name:** the Spirit Attack's Other-tab Source ("Zenith Mode: Ace (Fire)"). Without one, it's built from the coded name, with a trailing roman numeral kept ("Zenith Mode: Rinoa II").
- **Elements:** in element order ("Fire/Ice/Holy", "Fire, Ice or Holy"), the sheet's majority (22 rows vs 13 in game-config order).
- **Cast speed:** `physicalDamageAbilities` is "PHY attacks"; `magicDamageAbilities` is "BLK, WHT, BLU, SUM or NAT attacks that deal magical damage". With no condition it's just "cast speed x1.10".
- **Chases:** "(max N)" only when the chase has a limit; "after another ally uses …" when allies' abilities trigger it.
- **"Hero Abilities have zero hone cost"** is on every generated Zenith, just before "maximum HP" (owner decision, 2026-10-23). It isn't a per-status effect: the Hero Abilities a Zenith swaps in are Kiwami panels, and battle.js's `AbilityPanel.isNoConsumption()` is always true for those. Only 64 of 307 sheet rows (mostly the newer Zeniths) have the line, so `decoder.sheet-match.test.mjs` counts a row as matching if the sheet has the decoder's text with or without that line.

### The Status tab comes first
For a status, both tools use what the Status tab actually has, and generate text only for what it doesn't (owner decision, 2026-10-24). The Ability Parser names statuses from their Status-tab row. The Status Decoder page shows the tab's Common Name, Effects and Default Duration when the tab has them, labels the card "From the Status tab" or "Not on the Status tab: generated by the decoder", and lists the decoder's own text underneath only where it reads differently. The sheet-match tests still compare the decoder's generated text with the tab, to measure the generator.

### Status names in the Ability Parser
The Ability Parser names a status from its Status-tab row. When the sheet has no row, it uses the Status Decoder's description (`ffrk/status_decoder`, the same engine as the Status Decoder page: its helper decoders and its game-data descriptions), so new modes appear by name ("[Dual Awoken Sharpshooter Mode II (Trey v2)]") instead of by coded name. The parser runs battle.js in the background; parsing doesn't wait for it, and the last parse is shown again when the game data arrives.

**A follow-up's Source names the status that casts it, even before that status is on the tab** (2026-11-15). The Other row's Source is the Other tab's own when it has the row. Otherwise it's the casting status's name: its Status-tab row's, or else the name the parser gives its new Status row (listed below), so the follow-up and the status can be pasted together. The casting status is the one in the chase key (`CHASE_ABILITY_FOR_<status>`). When that key names no status (it's named after the ability, `CHASE_ABILITY_FOR_DRAGON_TEMPEST`, or has a suffix, `…_SHERUKU_II_MODE`), it's the one status whose game config casts the ability. A follow-up with several casters, such as the shared Tactical ATB ones, gets none. A status with no name yet (most Dual Awoken modes with a themed name, such as Alma's) leaves the Source blank. On the toolkit export of 2026-11-15 this gave 13 of the batch's 123 new Other rows a Source; 58 are still blank. (A contributor's choice, accepted by the owner on 2026-11-20.)

Statuses without a Status-tab row are marked and listed for pasting:
- In the sheet previews, their "[Name]" has a dotted underline and the tooltip "Not on the Status tab yet". The copyable TSV is unchanged.
- A "Not on the Status tab" section after the results has one row per status in the Status tab's column order (ID, Common Name, Effects, Default Duration, MND Modifier, Exclusive Status, Coded Name, Notes), with "Copy row". The tab is kept in ascending ID order and rows are added one at a time, so there is no "copy all": each row says where it goes, after the existing status with the highest ID below it, or "its row is there but blank: fill it in" when the tab already has a row with that ID and no name. MND Modifier and Exclusive Status are "-", as in the Status Decoder. A status the decoder can't describe yet keeps blank Common Name, Effects and Default Duration cells and the note "Not decoded yet".

### Dual Awoken Mode wording (decoder)
`DUAL_AWAKE_MODE_FIRST_*` / `_SECOND_*` statuses use the sheet's most common order and wording: damage cap, rank boost ("Sharpshooter abilities deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5"), extra triggers, cast speed, use-count tiers ("cast speed x2.00/x2.50/x3.00 and critical chance =50%/75%/100% for equipped Sharpshooter abilities after casting 1/2/3+ Sharpshooter abilities"), damage, critical chance, chase ("casts Dual Arrow Force after using Sharpshooter abilities"), "casts X when removed".
- **Subjects** join with "and" (79 rows vs 76 with slashes). Elements keep the game's order ("Dark and Fire", 28 rows vs 2 sorted), unlike Zenith rows.
- **Cast speed:** "instant cast speed" (191 vs 31 for "x999999"); fixed speeds are "for X abilities" (Mode I rows split 30/30 with "for equipped X abilities"; Mode II rows are plain).
- **Chases** that need several uses: "after using two X abilities".
- **Name:** from the Other-tab Source of the mode's chase; Mode I borrows its Mode II partner's. Otherwise built from the coded name: "Dual Awoken Earth Mode I (Biggs)", and a trailing `II` is "(Fang v2)", the sheet's usual form (53 Dual Awoken rows end in "v2" or "v3", 10 in "II", 2026-11-15). 16 coded names put the element first ("DUAL_AWAKE_MODE_SECOND_LIGHTNING_SHERUKU_II" is "Dual Awoken Lightning Mode II (Shelke v2)"), and the 10 of them on the tab are named this way, except Gabranth's "(Gabranth II)". An element at the end still comes first: "…_LIGHTNING_HOLY" is the character Lightning's Holy mode. (A contributor's choice, accepted by the owner on 2026-11-20.)
- **Default Duration:** Mode I is 15 seconds. Mode II lasts as long as its soul break's Dual Shift pattern (`dualShiftPatternId`, arg4: pattern 0 is [3,3,2,1,0] turns, pattern 1 is [1]), which the status doesn't know, so the decoder uses the sheet's most common value, "1 turn" (149 vs 120 for "3/3/2/1/0 turns (Dual Shift)").

### Awoken Mode wording (decoder)
`AWAKE_MODE_*` statuses: "Sharpshooter abilities don't consume uses and deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5", then cast speed ("cast speed x3.00 for X abilities", "cast speed x2.00/2.25/2.50/2.75/3.00 for X abilities at ability rank 1/2/3/4/5", "instant cast speed for Jump attacks"), extra triggers, and the chase ("casts Holy Wave after using White Magic abilities": plural, 54 rows vs 36 singular; "after using two X or Y abilities" when it takes several uses). 15 seconds. The name is the Other-tab Source of the chase (the English localization, e.g. "Awoken Savior"), else "Awoken <element or school>" from the coded name.

### Linked Assist Mode wording (decoder) (2026-11-08, a contributor's choice, accepted by the owner on 2026-11-20)
`LINK_ASSIST_MODE_*` statuses, granted by Bond CSBs, are named "Linked Assist Mode: <realm or job>" ("Linked Assist Mode: Mage I", "Linked Assist Mode: Core/Beyond"), as all 20 Status-tab rows are. Once per element, an ally of that realm or job dealing that element's damage makes the user cast the mode's follow-up. The effects read "Casts [Link Assist: IX] when a IX ally uses an ability that deals elemental damage, once per element (max 3)" ("a Core or Beyond ally" for two realms), 15 seconds. The 8 filled rows split evenly. 4 say "Casts [Link Assist: IX] …": IX, Mage I, XIII and Sharpshooter, the four newest IDs. The other 4 say "Cast Link Assist: Type-0 …": Type-0, Monk, Dragoon and Core/Beyond. The decoder uses the first form, with "Casts" as every other mode has it. The owner should settle this tie. Duration: 15 seconds in 5 rows, "?" in 2. Linked Burst Mode, the older family with the same game config, is described by what its follow-up grants. All its rows are filled, and it isn't decoded yet.

### Simple statuses (decoder)
- **ATB:** "Increase ATB charge speed by x2.00" (x9999999 for instant), named "200% ATB 1", "Instant ATB 2", "125% ATB (Synchro)"; a status that ends when its effects are used up lasts `countForIsDone` turns.
- **Follow-ups that only grant statuses:** in a status tied to [Tactical Awoken Mode], or a Crystal Force chase (`CHASE_MODE_FOR_CRYSTAL_BUDDY_MODE_*`, `CHASE_MODE_FOR_CRYSTAL_FORCE_II_*`), when the follow-up's Other-tab Effects is "Grants [X] to user.", the status reads "Grants [X] after using a Lightning ability", and one granting an ATB boost is named "Lightning 125% ATB Quick Cycle (Tactical)". Other statuses name the follow-up ("Casts Super Flash Strike: Leila after using a Water or Poison ability, removed after triggering once"), even when it only grants statuses to the user (2026-11-24, a contributor's choice; not yet reviewed by the owner). On 2026-11-24 the sheet said:
  - **Super Flash: X Follow-Up** (`CHASE_MODE_FOR_*_SUPER_FLASH`): 18 of 21 filled rows name the follow-up. That includes 7 of the 10 whose follow-up only grants to the user (Cecil (Dark Knight), Fang, Gladiolus, Guy, Maria, Meia, Rubicante). Rinoa (56035), Ayame (56101) and Seven (56859) write the granted status instead, and are listed for the owner.
  - **Chain Force Mode:** all 193 filled rows say "Casts …". This includes Cloud (Wind) (54331), whose follow-up only grants [Buff Wind 30% (5s)] and [Quick Cast 1] to the user.
  - **Lightning Pursuit Mode** (54472) says "Casts Lightning Pursuit after using a Lightning ability".
  - **Crystal Force chases** write what the follow-up grants in all 4 filled rows (Zidane 55011, Rem 55051, Rude 55134, Dr. Mog 56746: "Grants [Instant ATB 1] after using a Holy ability"), so they keep that form. Their config doesn't say a Crystal Force ability grants them; their coded name does.
  - **Open question for the owner:** how a Super Flash row words the named follow-up. "Casts X after using a … ability, removed after triggering once" has 7 rows, including the newest (Deuce, Relm). "Triggers [X] … (max 1)" has 5 and "Casts [X] … (max 1)" has 4; 2 rows are one-offs. The decoder writes the first, as its other chase modes do.
- **"removed if the user/character hasn't [X]":** "user" for Crystal Force, Extra and Master Mode (every sheet row) and for Tactical statuses that start with "Grants" (56 rows, none say "character"); "character" otherwise.
- **Stat changes:** stats are ATK, MAG, DEF, RES, MND; equal values are grouped in the order they appear, increases first ("MND +30%, DEF and RES -30%"). Older statuses with no game config (`CUSTOM_PARAM_MULTI_*`, `CUSTOM_ATK_*`, `CUSTOM_CRITICAL_*`) are read from the coded name: a trailing number is milliseconds or turns, LARGE is 25 seconds, MEDIUM 15 seconds, and no duration means 25 seconds (the sheet's most common). Templates without a value read "ATK and DEF +X%".
  - **From the game config first** (2026-11-27, a contributor's choice; not yet reviewed by the owner). These statuses do have a config, in the game's older form: one `duration` ({ c: milliseconds }, or false for unlimited), `boosts` ([{ paramName: 'atk', rate: -70 }], critical as `absolute`) and the behaviour named in `funcMap`. The game's `hasParamV2` turns down any config without `effects` and `durations`, so the runtime used to skip all 1230 of them. It now keeps them, and a plain stat change (`isPrimitiveParamBoost`, entry/update/exit ParamBooster and nothing else) is read from its values, in the same wording as the coded-name form; the coded name stays the fallback. A template (every value 0) still reads "+X%" with duration "-": 2 of the 3 templates on the tab whose config has a duration say "-" (634, 643; 642 says "25 seconds"). On 2026-11-27 this decoded 171 more statuses, 18 of them blank on the Status tab (Relm's `CUSTOM_CRITICAL_*_MILKY_WAY`, `CUSTOM_ATK_*_BREATH_OF_THE_BREEZE`, `CUSTOM_ATK_DEF_M70_WITH_DURATION_SMALL_8000`, …). Of the 153 with tab Effects, 147 match; the rest are 627/628 (below), the 4 `*_FOR_AI_TIMER` rows' "(ignoring the buff stacking caps)", which the config doesn't show, 633141's "ATK, DEF, and MAG", and Awoken Keeper Mode's critical template, which the tab spells out per Support use. No coded-name description changed text.
  - **For the owner:** the Status tab has 627 and 628 the other way round from the game data. 627 `CUSTOM_MATK_FOR_AI_TIMER` raises MAG (config `matk`) but is "Special Timer DEF +X%"; 628 `CUSTOM_DEF_FOR_AI_TIMER` raises DEF but is "Special Timer MAG +X%".
- **Names of stat changes:** "ATK +30%, DEF -30% (8s)", "100% Critical 2". Many older rows have names from the English Global version's localization ("Dark Bargain", "Focus") that can't be derived; statuses added after Global closed have none, so the generated form is what new rows use.
- **Resonance:** "Fire abilities deal 5% more damage", named "Fire Resonance +5% Boost"; several elements read "Wind and Dark abilities…" and "(Wind/Dark) Resonance +5% Boost"; healing: "Dancer abilities restore 5% more HP", "Dancer Healing Resonance +5% Boost".
- **Damage by elemental buff level:** "Increases damage dealt by 5/10/15/20/25/30% at Dark Elemental Buff Level 1/2/3/4/5/6", named "Dark Buff Damage Boost (15s)" (each 10% of the element's attack buff is one level).
- **Damage boosts on attacks:** "Ranged attacks deal 30% more damage" ("Ranged +30% Boost 2"); all nine elements are "Prismatic +30% Boost".
- **Follow-up use counters** (`COUNT_ABILITY_DONE` + `IS_DONE_WHEN_SPECIFIC_ABILITY_DONE`): "Keeps track of the number of uses of Kindred Guidance: Cloud (0~2), removed after reaching 2", named "Kindred Guidance: Cloud Uses".
- **Master Mode conditional follow-ups:** "casts Auto Revenge if any enemy gains a DEF/RES/MND buff" / "if the user gains an ATK/DEF/MAG/RES debuff", after the North Star clause. A flat damage cap (no per-chase steps) was left out until 2026-12-05, as in most sheet rows (on 2026-12-01, 35 of the 42 filled rows for modes whose game config has a flat cap, against 7 "Grants Damage Cap +N", such as Vincent (Dark/Poison) and Garnet); see "Master Mode caps" below for why it's now written.
- **Master Mode Hero Boost** (2026-12-05, a contributor's choice; not yet reviewed by the owner): a Master Mode whose Hero Boost is flat (`BUDDY_ENHANCE` with `enhanceValue: 50` and no per-level map) reads "sets Hero Boost level to 5", after the Star Strike and cap clauses and before the North Star: +50% is level 5 of the standard map (+25% at level 0, +5% a level), so the mode starts at the most a Star Strike could raise it to, which changes how it plays. The contributor asked for it to be spelled out. On 2026-12-05, 12 Master Modes had a flat +50%: 5 rows said "sets Hero Boost level to 5" (Y'shtola II, Squall, Kain after the cap; Vincent (Dark/Poison), Noctis (Fire) first), 7 left it out (Cloud (Dark), Sephiroth (Fire), Wrieg, Lightning (Holy), Serah, Terra, Barnabas), and the batch lists those 7 as sheet errors (with the caps below). A Hero Boost that ramps with the Star Strikes is still left out (it's the base [Master Mode]'s). Clive (55970) ramps from +50% to +75%, the only one off the standard map; his row says nothing about it, and it's left out too.
- **Master Mode caps** (2026-12-05, a contributor's choice; not yet reviewed by the owner, and against the sheet's majority): a flat cap is written too, "grants Damage Cap +40000", after the Star Strike clause and before the Hero Boost, because Master Modes differ: in battle.js on 2026-12-05, of the 136 Master Modes with a flat cap (leaving out the 4 "Sample" debug ones), 7 are level 0 (no raise, no clause), 16 level 1 (+10000), 68 level 2 (+20000), 44 level 4 (+40000) and 1 level 5 (+50000, Wrieg), against 143 whose cap rises with the Hero Boost level. Left out, Wol's +20000 and Squall's +40000 read the same. Of the 8 rows that gave a flat cap, 3 put it after the Star Strike (Y'shtola II, Eiko II, Rikku II) and 5 first (Garnet, Tyro II, Namingway, Vincent (Dark/Poison), Noctis (Fire)); after the Star Strike is where the 119 rows with a rising cap have it. The batch page's sheet errors now take every Master Mode row whose cap or flat Hero Boost is missing or differs from the decoder's (111 rows on 2026-12-05: 95 without their flat cap, 7 whose rising cap starts at +10000 after 1 chase instead of +20000 at 0, Wol's rising cap that is flat, Squall's and Kain's, and the Hero Boost rows). A clause a row has right stays where the row has it. Master Mode: Agrias (55316) now reads "…(max 5), grants Damage Cap +20000, casts …".
- **Piercing for some abilities:** "Fire abilities ignore 30% of the target's DEF and RES", named "Fire Ability DEF and RES 30% Piercing (Tactical)" ("Prismatic" for all elements).
- **Surging Power** (`INCREASE_EXECUTED_DAMAGE_BY_REMAINING_HP`, 2026-11-29, a contributor's choice; not yet reviewed by the owner): damage dealt +X% scaled by the user's remaining HP (battle.js adds `damageFactor` × HP ÷ max HP), so the full X% at full HP. "Provides Surging Power (Max 30%)", named as the tab's one row has it, "Surging Power +30% 6" (282481, 6 turns), and "Surging Power +30% (15s)" for a timed one (282499, Haurchefant's Blade of Honor weapon skill). The duration is left out of Effects, as in the tab's 650 timed "(Ns)" rows; 282481 is the only row on the tab whose Effects end with it ("… for 6 turns"). The Tactical one (55826, `…_WHILE_TACTICA_AWAKE_MODE`) is "Surging Power +30% (Tactical)", "Provides Surging Power (Max 30%), removed if the character hasn't [Tactical Awoken Mode]": "character", as for the tab's other Tactical rows that don't start with "Grants" (on 2026-11-29, 223 say "the character", 86 "the user"). Its row 6134 was an unfilled template ("[Condition] DEF and RES X% Piercing (Tactical)"), so the batch page lists it under "Status tab: template rows" to paste the decoder's Name, Effects and Default Duration over (any row with "[Condition]" in its name or Effects; it was the only one). The 0% placeholder (282488) isn't described.
- **Soul Break Gauge +N** (`INCREASE_SS_POINT_WHEN_SET`, 2026-11-29, a contributor's choice; not yet reviewed by the owner): "Soul Break Gauge +250", "Grants 250 SB points when set", Default Duration "-"; a negative one "Soul Break Gauge -250", "Removes 250 SB points when set". On 2026-11-29 the tab's 8 rows used these forms; 7 say "SB points", 55215 "soul break points". The value is the game's `ssPoint`, added as is (`SoulStrike.addPoint`): 55042 `…_SS_POINT_110` is "Soul Break Gauge +110", though the unmined Soul Breaks text for Morrow's Zenith Swift Chain (22830006), which grants it, says "100 SB Points".
- **Hand of Vengeance** (`INCREASE_EXECUTED_DAMAGE_BY_REMAINING_HP_RATE`, 2026-11-29, the user's name for it; not yet reviewed by the owner): the inverse of Surging Power, damage up as the user's HP fall (battle.js adds floor((1 − HP%)³ × `damageFactor`), so +0% at full HP and close to the full value near 0). Written as Surging Power is: "Hand of Vengeance +50% (Tactical)", "Provides Hand of Vengeance (Max 50%), removed if the character hasn't [Tactical Awoken Mode]" (56007, Dark Cecil's War-Awoken Eclipse Blade weapon skill). On 2026-11-29 the Status tab had no row for it (56007's row was blank); the only use of the name was that weapon skill's unmined Soul Breaks row, "WS Gold: During Tactical Awoken Mode, Hand of Vengeance (max 50%) & Quick Dark to user".

### Soul Drive Mode wording (decoder)
`Soul Drive Mode: <Character>` statuses (`LIMIT_BREAK_SOUL_DRIVE_*`) use the wording every one of the 160 sheet rows shares: "Reduces the SB points cost for Soul Breaks by 250, instant cast speed for Soul Breaks, increases the damage/healing cap by 10000 for Soul Breaks, Soul Breaks deal 50% more damage, grants [Instant ATB 1] after using a Soul Break, removed after triggering, removed if the character hasn't [Soul Drive Mode]". The cap and damage clauses appear only when the status has them.

What the Soul Break use grants isn't part of the status. The base [Soul Drive Mode] casts the soul break's own follow-up (its arg2), and battle.js doesn't link it to the character's mode. The decoder takes it from the Other-tab row listed under the mode (Source "Soul Drive Mode: <Character>"). Without one, a standard mode (with the cap and damage boosts) is assumed to grant [Instant ATB 1], as 102 of 107 sheet rows do (owner decision, 2026-10-23); a plain mode gets the usual placeholder, "casts <ability missing from Other Tab> after using a Soul Break", because plain modes grant different things.

The follow-up is the soul break's `soulDriveChaseAbilityId` (action 240's arg2; the Action Args sheet names it), and it's in the soul break's JSON. It has no Other-tab row (2026-11-10, a contributor's choice, accepted by the owner on 2026-11-20). Most of them are generic (in the toolkit export, 43 of the 56 that grant more than [Instant ATB 1] target only the user, mostly "[Instant ATB 1] and [Instant Cast 1]"), the sheet's 173 Soul Drive Mode rows say what the mode grants in their own Effects, and only one follow-up has a row (31547014, under "Soul Drive Mode: Curilla"). So the Ability Parser writes the follow-up's Effects into the mode's Status row from the pasted soul drive: "…grants [Lightning Ability +30% Boost 1], [200% ATB 1] to all allies with Attach Lightning after using a Soul Break…". A follow-up that grants just [Instant ATB 1] to the user reads "grants [Instant ATB 1] after using a Soul Break", as the sheet's rows do. An Other-tab row under the mode, where there is one, comes first. The Status Decoder looks up a mode on its own, without its soul drive, so it still shows the placeholder for a plain mode that isn't on the tab. One mode on the tab still has the placeholder (Setzer (Dark), 56027).

Names keep an element suffix (15 of 18 sheet rows) and drop the `KOKI` word from the coded name.

### Semi-Prime Mode (2026-12-01, a contributor's choice; not yet reviewed by the owner)
The XVI characters' Eikon Awakening statuses (`EIKON_AWAKENING`, Clive's, and `EIKON_AWAKENING_<CHARACTER>`), granted by their Glint++ and their CASB or ZSB, are 8 seconds of three stats +50%, one more effect and instant cast. On 2026-12-01 the Status tab named 3 of the 4 "Semi-Prime Mode: <character>" (Clive 55147, Joshua 55944, Cidolfus 56152), with Effects in one form: "DEF, MAG and RES +50%, increases the damage/healing cap by 10000, instant cast speed", "8 seconds". The decoder writes that form: the stats, then the middle effect as it's worded on its own (lower-cased), then "instant cast speed". Clive's and Cidolfus's come out exactly as their rows. Joshua's middle effect is a follow-up (31546076) with no Other row, so it reads "casts <ability missing from Other Tab> after using a Black Magic or White Magic ability"; his row inlines it ("grants [Stoneskin: 10%] to all allies after using Black Magic or White Magic abilities"). Jill's (55706) had a row named "Eikon Awakening" with blank Effects; the decoder writes "DEF, MAG and RES +50%, increases damage dealt by 30% when exploiting elemental weaknesses, instant cast speed" (the weakness wording is the Status tab's, 15 rows vs 2 for "Weakness attacks deal 30% more damage"). The name comes from the coded name's character; Clive's has none, so the decoder gives no name for it. Before this, none of the four decoded, because the general effect wordings have none for a stat change (`INCREASE_STATUS`).

Barnabas's (56810, `EIKON_AWAKENING_BARNABAS`, 2026-12-05) differs: 15 seconds, no instant cast, and a follow-up when a Damage Reduction Barrier is used up instead. It reads "ATK, DEF and RES +50%, casts 斬一閃 when any Damage Reduction Barrier is removed", the barrier wording about 25 Status rows use (Shadowhound Mode, Reborn Mode, …). The decoder's general wording for that effect is new too, for chases without a limit or condition; five statuses decode with it, all matching their rows (Reborn Mode, Avenging Fist Follow-Up, Boundless Dreams Follow-Up, Heartless Sorceress Mode, Stalwart Survivor Mode). The mode also counts its follow-up's casts (`COUNT_ABILITY_DONE`, `eikonAwakeningBarnabas`); the follow-up reads the count (every third cast also grants [200% ATB 1]), so the mode's text leaves it out. (A contributor's choice; not yet reviewed by the owner.)

### Soul break cost reductions (2026-12-01, a contributor's choice; not yet reviewed by the owner)
`REDUCE_CONSUME_POINT_SHIN_OUGI_FOR_GORDON` (51726) is the only status built by the helper that lowers one soul break's cost. The decoder now writes it in its Status row's form: "Hour of Purpose SB Cost Reduction", "Reduces the soul break activation cost of Hour of Purpose by 250 Soul Break Gauge points, removed if the character hasn't [Arcane Dyad Empowered: Gordon]" (one gauge is 250 points). Before, it read "Reduces SS gauge cost by 1 gauge for [SHIN_OUGI_OF_MISSION_TIME]": it looked the soul break up in `ABILITY_ID_OF`, but the key is in `SOUL_STRIKE_ID_OF` (20280013). The name is the Soul Breaks tab's row without "(Engaged)", "(Weapon Skill)" or "(Dual Shift)". The Ability Parser and the batch have that tab; the Status Decoder doesn't load it (5 MB), so it shows `<soul break 20280013>` there.

### Spinning Bond Chain Force Modes (2026-12-01, a contributor's choice; not yet reviewed by the owner)
79 statuses (`CHASE_MODE_FOR_SPINNING_BOND_*`, with Matoya's `…SPINING…` and Elena's `CHAIN_MODE_FOR_…`) cast their Guidance follow-up each time the party's Chain of an element, a realm or a job reaches a multiple of 50 (`REGISTER_CHASE_ABILITY_WHEN_COMBO_THRESHOLD`; `COMBO_CONDITION_TYPE` ELEMENT_TYPE, SERIES or ABILITY_CATEGORY with a `jobId`), and end once it has been cast twice, or after 15 seconds. The decoder had no wording for the effect, so none of them decoded. On 2026-12-01 the Status tab described 71 of them, and 68 in one form, which the decoder now writes: "Casts Kindred Guidance: Xezat after a V Chain reaches a count of 50 or 100, removed after triggering two times", Default Duration "15 seconds".
- **"a" before a vowel:** "a Earth Chain", "a Ice Chain", "a IV Chain" in 16 rows, "an Earth Chain" in 2 (Gladiolus 54324, Emperor 54790).
- **One trigger:** Sephiroth's (52107) is cast once, at a count of 100. Its row reads "…reaches a count of 100, removed after triggering", which looks cut off; the decoder writes "removed after triggering once", as for other follow-ups.
- **Job Chains:** Dragoon, Spellblade and Monk as elsewhere. The Summoner job is "Summoning", as in all 6 Status rows that name it ("Summoning Chain", "Seymour (Summoning)"; none say "Summoner"). Only this family does that: the Soul Breaks rows' party conditions say "Summoner/IX allies".
- **The follow-up's name is the Other tab's,** or `<ability missing from Other Tab>`. Eight of the 71 described rows name a follow-up the Other tab doesn't have (Noel, Nine, Ravus, Leon, Elena, Rinoa, Sephiroth, Gladiolus), so they differ only there.
- **Name:** "Chain Force Mode: <character>", with the element or job in brackets ("Chain Force Mode: Zeid (Dark)", "Chain Force Mode: Nine (Dragoon)") and without the realm ("Chain Force Mode: Xezat", 21 of the 22 realm rows; Bartz's 55033 is "Chain Force Mode: Bartz (V)"). The character is the follow-up's (after "Guidance: "), without a repeated group: the Other tab names King's "Lightning Guidance: King (Lightning)". Without the follow-up's name there's no name.

With the 2026-12-01 data, the decoder's text matches 59 of the 73 described rows, and decoder.sheet-match rose to 3210 names and 2676 effects (from 3149 and 2620); coverage of statuses missing from the tab rose from 712 to 724.

### Crystal Force Modes written out (2026-12-01, a contributor's choice; not yet reviewed by the owner)
Most Crystal Force Modes are built by one of two battle.js helpers: `p` (an ability boost, a repeat, no use consumption and piercing, all with one condition) and `d` (cast speed and no use consumption). Two are written out effect by effect with the module's plain helper `h`, and didn't decode: Freya (55195), whose boost is for Dragoon abilities while the rest are for Dragoon and Dancer abilities, and Shadowsmith (55360), which has only no use consumption for elemental abilities and piercing. The decoder now words each effect as for `p` and `d`, with its own condition, in `p`'s order, joining the first two only when their conditions match:
- Freya: "Dragoon/Dancer abilities don't consume uses, Dragoon abilities deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5, Dragoon/Dancer abilities trigger 1 additional time, [DEF and RES 25% Piercing (15s)], removed if user hasn't Crystal Force Mode". Her row's Effects were blank on 2026-12-01.
- Shadowsmith: "Elemental abilities don't consume uses, [DEF and RES 25% Piercing (15s)], removed if user hasn't Crystal Force Mode". "Elemental", as `p`'s all-element modes read (2 rows: Tyro, Shadowsmith II; 1 says "Prismatic"). His row has the full `p` set, which the game data doesn't (backlog).

An effect it doesn't know, or a level other than `p`'s (boost and piercing MEDIUM), leaves the mode undecoded.

### Crystal Force Mode chases (2026-11-10, a contributor's choice, accepted by the owner on 2026-11-20)
A Crystal Force Mode's chase (its Radiant Strike, Light Strike, …) is described from the mode's game config, not assumed to follow Crystal Force abilities. Of the 28 modes with a chase, 24 trigger on the user's Crystal Force abilities, and the decoder words those as before: "after using Crystal Force abilities" (Garland and Noel on the sheet) and "every 2 Crystal Force abilities" (Squall and Dr. Mog; Thief's row says "after using 2 Crystal Force abilities"). The other four use the sheet's chase wording for Chain Force Modes ("after using a Dark ability", 480 rows; "after another ally uses an Earth ability", 16 rows):
- Dion: "after using a Holy ability". The sheet's row (56459) says "after using Crystal Force abilities", which the game data doesn't support. This costs one effects match in `decoder.sheet-match` (2070 → 2069), and fixing that sheet row gets it back.
- Edge (Water/Fire/Lightning): "after using a Ninja ability".
- Gogo: "after another ally uses a Fire/Ice/Wind/Earth ability" (the chase reacts to every ally, not the user, `isAbilityOwner: false`).
- Cidolfus: "after any ally uses an ability that deals damage (max 10)" (every ally, the user included).
- Zell (Fire): "after using a Crystal Force ability that lands a critical hit" (the condition adds `isCritical`). The sheet has no wording for a critical-hit trigger.

A mode whose `repeatNum` is 0 (Gogo, Cidolfus) has no "abilities trigger 1 additional time" clause. The sheet's Gogo row has one. Before battle.js has run, and for any trigger shape not listed here, the decoder keeps its older wording from the helper's arguments.

### Chase text for non-Crystal Force chases
This is handled case by case as new chase types come up. Until then the parser keeps its current wording.

### Synchro commands (2026-11-16, contributor's choices, accepted by the owner on 2026-11-20)
A Synchro soul break's two commands have rows on the sheet's Synchro tab (gid 13552509, `SYNCHRO_SHEET_URL`; 686 rows on 2026-11-16). Its columns are the Extra tab's plus "Synchro Ability Slot", "Synchro Condition" and "Synchro Condition ID".
- **Which command is which.** arg2 is slot 1 and arg3 slot 2; arg4 and arg5 are their conditions' IDs. This matches the tab in 628 of the 630 commands of the toolkit export it has. The other two are Jack's (23340006): the game's condition is 12 (Samurai), the tab's 100 (Fire). That's for the owner.
- **Condition names come from the tab.** "Synchro Condition" is the tab's own name for the ID ("17" is "Darkness", "2003" is "Dark, Fire"), learned from its rows, or the element's name for an element ID. Any other ID gets the placeholder `<synchro condition N>`.
- **Name.** It comes from the tab when the tab has the command, and is otherwise left blank for whoever pastes the row to translate from the Name (JP).

### Scope
The refactor covers the Ability Parser and the Status Decoder. `scripts/infer_statuses.py` is left as it is.

---

## Status terminology

### "Zenith" = `ULTIMATE_BUDDY_MODE`
The status coded name family `ULTIMATE_BUDDY_MODE_*` corresponds to what the community calls **Zenith Mode** (ゼニス in JP). When the codebase or sheet uses "Zenith", it refers to these statuses. The status decoder module is `scenes/battle/statusAilmentsConfig/UltimateBuddyMode`.

### "Accel Mode" = `ACCEL_BUDDY_MODE`
Coded name family `ACCEL_BUDDY_MODE_*`. The JP term is アクセル. Community name: Accel Mode.

### "Extra Mode" = `EXTRA_BUDDY_MODE`
Coded name family `EXTRA_BUDDY_MODE_*`. Base status id: 56415. Community name: Extra Mode.
The status decoder `decodeEbmP` handles these; see XSB section above for full detail.

---

## infer_statuses.py decisions

### Accel Mode: fingerprint detection for minified function names
The `ACCEL_BUDDY_MODE` config in battle.js uses four helper functions whose single-letter variable names **change every time battle.js is repacked**. The parser cannot rely on names like `var p = function(...)`.

Decision: detect function types by **body content fingerprints**:
| Fingerprint in body | Function type |
|---------------------|---------------|
| `chaseAbilityId:void 0` | d-type (chase) |
| `CAST_TIME_FACTOR.MEDIUM` | m-type (cast) |
| `COUNT_ABILITY_USED` | v-type (boost) |
| `.each(r.effects` | p-type (pass) |

If battle.js is repacked and Accel Mode inference breaks, check that these fingerprints still appear in the corresponding function bodies. They are stable game-logic strings, not minifier artifacts.

### `CHARACTER_NAMES` corrections (infer_statuses.py)
Title-casing coded name suffixes produces wrong display names for some characters. These are explicitly corrected in the `CHARACTER_NAMES` dict in `infer_statuses.py`:

| Coded fragment | Display name | Reason |
|----------------|--------------|--------|
| `ARTIMISIA` | Ultimecia | JP romanization differs from EN localisation |
| `WOR` | Wol | Abbreviation in coded name |
| `CAIN` | Kain | JP romanization |
| `BUTS` | Bartz | JP romanization |
| `MASH` | Sabin | JP romanization (Mash) |
| `TINA` | Terra | JP name (Tina) |
| `DRMOG` | Dr. Mog | Compound word, needs period |
| `DESHI` | Tyro | JP name (Deshi = "apprentice") |

Add new entries here whenever a coded name suffix title-cases incorrectly.

### `_cap_word` — CID is not a Roman numeral
The original `_cap_word` implementation checked if a word was a Roman numeral using character-class matching (`set(w) ⊆ {I,V,X,L,C,D,M}`). This incorrectly preserved "CID" as all-caps.

Decision: changed to explicit **set membership** (`w in _ROMAN_NUMERALS_SET`) where the set contains only known game-relevant numerals: `{II, III, IV, V, VI, VII, VIII, IX, X, XI, XII, XIII, XIV, XV, XVI}`. Words like CID, DID, MIX are no longer mistaken for Roman numerals.

---

### Google Sheets
| Sheet | Env var | gid | Contents |
|-------|---------|-----|----------|
| Extra | `EXTRA_SHEET_URL` | 1700445928 | Extra kiwami ability entries (tier: XSB) |
| Hero Abilities | `HERO_ABILITIES_SHEET_URL` | 329671300 | Personal hero ability entries, looked up by ID for Ability Crash condition text |
