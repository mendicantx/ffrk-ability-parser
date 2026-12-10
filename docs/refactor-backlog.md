# Refactor backlog: Ability Parser and Status Decoder

This backlog splits the clean-up of the two tools into small stories, in the order they should be done. Each story is built on its own task branch off `feature/parser-decoder-refactor`. It is merged into the feature branch once its automated test passes. The app keeps working after every story.

The plan comes from two reviews of the code, one on architecture and one on domain modelling:

- Today both tools are large blocks of inline JavaScript inside ERB views.
- Shared logic has been copied three times and the copies have drifted. The copies are in the parser, the decoder and `scripts/infer_statuses.py`.
- The Status Decoder depends on minified function names, so it breaks on every battle.js repack.
- There are no tests.

## How we work

- **Branches:** `feature/parser-decoder-refactor` off `main`, with one `task/<short-name>` branch per story. Each task branch is merged into the feature branch with `--no-ff` once its tests pass.
- **Tests:** every story ends with an automated command, listed under *Test*. All commands run from the project root, in Git Bash or PowerShell (for golden updates, `UPDATE_GOLDEN=1 …` in bash, `$env:UPDATE_GOLDEN='1'; …` in PowerShell). Claude runs them and keeps going between tasks; the owner tests the feature branch at the end. CLAUDE.md has the full testing routine.
- **Owner direction:** the owner also steers the work as it goes (new soul breaks, questions, decisions). Their latest decision wins over older notes, and each one is recorded in `docs/decisions.md`.
- **Golden files:** these are saved reference output under `test/fixtures/golden/`. A story that is only meant to move code must leave them byte-identical. A story that is meant to change output updates them in the same commit, and the commit message says which rule changed.
- **Drift bugs:** where `docs/decisions.md` already says what is correct, the code is fixed to match. Where it is silent, the question goes to the owner (see *Open questions*). The answer is then recorded in `docs/decisions.md`.
- **Releases:** the feature branch is merged to `main` only once every story is done and the owner has tested it, so `main` stays as it is until then. A fix for a battle.js repack goes on `main` first and is then merged into the feature branch. The owner deploys with `cap production deploy`.

## Stories

### 1. One sheet registry
As the maintainer, I want one list of sheets, so that the loader, the controllers, `.env.example` and the docs cannot disagree. It comes first because the test snapshot needs the Extra and Hero Abilities sheets.
- `DataLoader::GOOGLE_SHEETS` includes `extra` and `hero_abilities`. `AbilityParserController::SHEET_VARS` is deleted and both controllers read the registry.
- `.env.example` and CLAUDE.md list every sheet.
- **Test:** `bin/rails test`
- **Status:** done (`task/one-sheet-registry`).

### 2. Freeze a test data snapshot
As the maintainer, I want a frozen copy of battle.js and the sheet data in the repo, so that tests give the same answer every time and need no network.
- `rake data:snapshot` copies `data/` into `test/fixtures/snapshot/`, gzipped, with `SNAPSHOT.md` recording the date and each file's SHA-256.
- Running it again when `data/` has not changed leaves the files untouched.
- **Test:** `rake data:snapshot; git status --short test/fixtures` shows no changes on the second run.
- **Status:** done (`task/test-data-snapshot`).

### 3. Test harness that runs today's inline scripts
As the maintainer, I want `node --test` to run the existing `<script>` blocks from both views in a sandbox, so that today's behaviour is locked in before any code moves.
- `test/js/harness.mjs` extracts the scripts from the two views and `shared/_ffrk_constants.html.erb`. It runs them in a Node `vm` with a minimal fake DOM.
- Its fake `fetch` serves the snapshot for `/ability_parser/battle_js`, `/ability_parser/sheet_data` and `/status_decoder/sheet_data`, and stubs the translate call.
- No npm dependencies (Node 24's built-in test runner).
- **Test:** `node --test "test/js/*.test.mjs"` passes a smoke test that decodes a known status key.
- **Status:** done (`task/node-test-harness`).

### 4. Decoder golden output for every status key
As the maintainer, I want today's `decodeStatus` output saved for every `STATUS_AILMENTS_TYPE` key, so that any change in decoding is caught.
- `test/fixtures/golden/statuses.jsonl` has one line per key. It is regenerated with `$env:UPDATE_GOLDEN=1`.
- The test prints decoded and undecoded counts per family.
- The current `inferred_statuses.csv` is also committed as a golden file, for story 19.
- **Test:** `node --test test/js/decoder.golden.test.mjs`
- **Status:** done (`task/decoder-golden`).

### 5. Parser golden output from real battle captures
As the maintainer, I want saved battle captures with the sheet rows the parser produces today, so that I notice when any column changes.
- Each `test/fixtures/battles/<name>.json` has a matching `test/fixtures/golden/<name>.tsv` (every preview table's row) and `<name>.effects.txt`.
- The test also derives the other two input shapes, a bare soul break and the mixed `{sb}\nabilities:[...]` format, from each capture.
- A unit test checks the tier table against every Tier value in the Soul Breaks sheet and every `SOUL_STRIKE_CATEGORY` in battle.js, with no capture needed.
- **Test:** `node --test test/js/parser.golden.test.mjs`
- **Inputs:** see *Soul break fixtures*.
- **Status:** done (`task/parser-golden`).

### 6. Fix the drift bugs decisions.md already settles
As the owner, I want the known-wrong sheet columns fixed now, so that rows I paste into the sheet stop being wrong.
- **Counter:** N when `shouldIgnoreReflection` is 1 or `counter_enable` is 0, in every preview builder ("Counter column" and "`shouldIgnoreReflection`" in decisions.md). The SB and CF previews ignore it today.
- **Stacking text:** `maxLv` 5 gives "with Secondary Stacking" and 3 gives "with Stacking", everywhere ("`increaseLv` + `maxLv`"). One of the two copies is wrong today.
- **Tier column:** 27 gives XSB, 21 gives CASB ("Soul Breaks sheet Tier column").
- **Python Roman numerals:** include X and XIII–XVI ("`_cap_word`").
- Each fix is its own commit with its golden diff.
- **Test:** `node --test "test/js/*.test.mjs"; python -I -m unittest discover -s test/python`
- **Status:** done (`task/settled-drift-fixes`). The Counter fix is covered by the counter-enabled Ace variant. The Seymour XSB capture covers the stacking wording and the XSB tier.

### 7. Keep data across deploys
As the owner, I want production data to survive a deploy, so that the tools never come up empty once they read from the cache.
- `data` is added to Capistrano's `linked_dirs`.
- A post-publish hook runs `rake data:refresh` when `data/metadata.json` is missing.
- The daily refresh is documented as a cron line.
- **Test:** `bundle exec cap production deploy:check --dry-run` lists `shared/data`. The owner checks the real deploy.
- **Status:** done (`task/keep-data-across-deploys`).

### 8. Serve both tools from the cache
As a user of the tools, I want pages to load from cached data, so that they open quickly instead of downloading and unpacking 6 MB of battle.js on every visit.
- `Api::DataController` serves sheets and battle.js from `DataStore`, including `last_refreshed_at`. It returns a clear 503 when no data exists.
- The old routes stay as aliases. The decoder stops calling the parser's route.
- A **Refresh data** button triggers a server-side refresh, so a sheet edit still shows up on demand.
- The reload button clears every `DB` map, fixing the stale `statusMap` after a reload.
- **Test:** `bin/rails test test/controllers/api/data_controller_test.rb; node --test "test/js/*.test.mjs"`
- **Status:** done (`task/serve-from-cache`).

### 9. Remove dead code and add Ruby unit tests
As the maintainer, I want unused code gone and the importers covered by tests, so that what's left is what runs.
- Delete `BattleJsImporter.extract_json` and `extract_json_string`, and `parseCSV`/`csvToObjects` in the parser view.
- One shared `get_with_redirects` in `lib/http_fetch.rb`.
- Minitest for `BattleJsImporter.unpack`, the base-62 `word_to_index`, and `SheetsImporter` CSV parsing.
- **Test:** `bin/rails test; node --test "test/js/*.test.mjs"`
- **Status:** done (`task/remove-dead-code`).

### 10. Move the Status Decoder script into a module
As the maintainer, I want the decoder's JavaScript in `app/javascript/pages/status_decoder.js`, so that the view only holds markup.
- The code moves unchanged and is pinned in `config/importmap.rb`. Inline handlers become `addEventListener`.
- The harness loads the module instead of the view.
- **Test:** `node --test "test/js/*.test.mjs"; $env:RAILS_ENV='production'; bin/rails assets:precompile`
- **Status:** done (`task/decoder-module`). Also adds `test/browser/smoke.mjs`, which drives both tools in headless Edge.

### 11. Move the Ability Parser script into a module
As the maintainer, I want the same for the parser, in `app/javascript/pages/ability_parser.js`.
- As story 10. The copy buttons use delegated listeners.
- **Test:** as story 10. The parser goldens are unchanged.
- **Status:** done (`task/parser-module`).

### 12. Shared core module (no output change)
As the maintainer, I want the logic both tools need in one `app/javascript/ffrk/core.js`, so that fixes land once.
- It covers constant extraction (`extractConstantMap`, `invert`), battle.js loading, element, series and character name formatting, target classification, character-from-status-key and ability-condition text.
- The duplicate copies are deleted. Goldens stay byte-identical.
- **Test:** `node --test "test/js/*.test.mjs"`, which also runs `core.test.mjs` with a unit test per helper.
- **Status:** done (`task/shared-core`). Only `extractConstantMap`, `invert` and the `/data` helpers were truly shared without changing output. The name formatting, target classification and `describeStatus` differ between the pages, so they move in story 13 along with the owner's naming decisions. The harness now imports the pages as real ES modules.

### 13. Shared display tables
As the maintainer, I want the hard-coded naming tables in one shared module, read by both tools, so that names can't drift again.
- `app/javascript/ffrk/names.js` holds series, element and character naming, used by both pages. Character names come from the Characters sheet where possible, with corrections only for coded names that don't title-case correctly.
- The owner's naming answers are applied (see *Owner answers*), each as its own commit with its golden diff.
- The decoder's Learning Mode wording matches the sheet. `decoder.sheet-match.test.mjs` reports how many decoded names and effects match the sheet, and fails if that drops.
- **Test:** `node --test "test/js/*.test.mjs"`

### 14. Decoder dispatch that survives repacks
As the maintainer, I want decoders chosen by status-key family and function-body fingerprint, so that a battle.js repack doesn't break decoding.
- A registry of family, module, fingerprint and decoder replaces the function-name `if` chain in `decodeStatus`.
- The assignment scan finds its pattern instead of hard-coding `O[m.`, `c[s.` and `h[o.`.
- The copied name and condition parsing in the seven decoders uses the core helpers.
- **Test:** `node --test "test/js/*.test.mjs"`, which includes `repack.test.mjs`. That test renames minified identifiers in the snapshot and checks that the goldens still pass.
- **Status:** done (`task/decoder-fingerprints`). This also fixed three dispatch bugs from the July 2026 repack: 74 Learning Mode statuses and Gordon's SB cost reduction are decoded again, and 20 `SEQ_ABILITY_REPEAT_*` statuses are no longer mis-decoded as "Reduced SS Cost".

### 15. Fix the drift bugs the owner decides
As the owner, I want the four preview builders to agree on shared columns, using the rules I choose.
- One commit per answered question from *Open questions*, each with its golden diff and a `docs/decisions.md` entry.
- **Test:** `node --test "test/js/*.test.mjs"`. This includes `preview-consistency.test.mjs`, which checks that all builders give the same values for shared columns on every capture.

### 16. One column derivation with a schema per tab
As the maintainer, I want one `deriveCombatColumns` and a column schema per sheet tab, so that the four copies of the type, target, multiplier and element logic disappear.
- `renderSBSheetPreview`, `renderCFSheetPreview`, `renderExtraSheetPreview` and `renderFollowUpSheetPreview` shrink to a schema plus overrides.
- **Test:** `node --test "test/js/*.test.mjs"`. Goldens unchanged. `schema.test.mjs` checks each schema against the snapshot sheet's header row.

### 17. One relations map and a render context
As the maintainer, I want one `relations` map and `renderAbility(parsed, depth, ctx)`, so that the seven lookup maps and eleven positional arguments go away.
- **Test:** `node --test "test/js/*.test.mjs"`. Goldens byte-identical.
- **Status:** done (`task/relations-context`), ahead of stories 15 and 16 because it needs no owner input. The seven maps became named fields of one `relations` object built by `recordRelations()`; `markSuppressedSubAbilities()` holds the card-suppression rule. Buster and Tactical Awoken branches have no capture yet, so they're covered only by the rename being mechanical.

### 18. Soul break type registry
As the maintainer, I want each soul break type described in one place, so that a new type is data rather than new branches.
- The registry is keyed by battle.js enum name (`STANDARD` … `EXTRA_ZETSUGI`).
- Most types are a tier label only. Four need hooks:
  - Crystal Force soul breaks: the CF ability goes to the Crystal Commands tab.
  - Tactical Awoken soul breaks: suppress the attached element, add the implied else-branch, and handle the TP-max and weapon-skill children.
  - Buster soul breaks: suppress the default ability, and send chase abilities to the Other tab.
  - Extra soul breaks: role args, plus the Extra and Other tabs.
- Rules keyed on an arg's role label (weapon skill, cut-in) apply to every type and live in a separate table.
- Tactical Awoken detection uses the coded `TACTICAL_AWAKE_MODE_*` name, not sheet text.
- **Test:** `node --test "test/js/*.test.mjs"`. Goldens unchanged. `sb_types.test.mjs` fails if battle.js has a category the registry doesn't know.

### 19. Retire infer_statuses.py
As the maintainer, I want one status inference engine, so that Python and JavaScript stop disagreeing.
- `node scripts/infer_statuses.mjs` uses the decoder modules to produce `inferred_statuses.csv`. A diff report against the Python golden lists the gaps.
- The work is ported one family at a time, starting with the CBM and TAM families the decoder already handles.
- The Python script is deleted once the diff is empty or every remaining difference is accepted.
- **Test:** `node scripts/infer_statuses.mjs --diff` reports zero unaccepted differences.
- **Status:** dropped. The owner scoped the refactor to the two tools.

## Soul break fixtures

The owner pastes single soul breaks (not whole battles), looked up by Name (JP). Each becomes a fixture in `test/fixtures/battles/` (see its README). Received so far: Ace CASB (2023 capture), Seymour XSB and CASB2, Warrior of Light Buster, Garland TASB, Firion MASB, Rain ZSB and Soul Drive, Trey DASB.

Still wanted:
1. **Requested, not yet received:** Lasswell AASB (八垓抜刀 軌ら星, 23500020), Enna Kros ASB (轟・Aの力, 23280023), Tama SASB (99プラザの日常, 23290014).
2. **Not yet covered:** a healing soul break, a Synchro soul break, a Chain soul break, and a cut-in ability.

## Synchro commands

Synchro commands (2026-11-16): the Ability Parser shows a Synchro soul break's two commands as Synchro-tab rows (docs/decisions.md "Synchro commands"). **Owner:** add `SYNCHRO_SHEET_URL` (gid 13552509, in `.env.example`) to the server's `shared/.env`, restart and press **Refresh data**. For the owner, from the tab: 18 rows have no ID (Shadowsmith, Palom, Setzer, Elena, Nabaat, Mustadio, King, Lann, Tama), and Jack's commands (31541014, 31541015) have the condition 100 (Fire) where the game has 12 (Samurai).

## Findings from the captures

- **Ability Crash gets a Soul Break row.** In the Seymour XSB, Ability Crash (22540040) renders a Soul Break preview with character "Unknown" as well as its Other-tab follow-up row. decisions.md routes Ability Crash to the Other tab and the Soul Breaks sheet has no row for it. Fixed in `task/ability-crash-row`: Ability Crash now gets only its Other-tab row.
- **Statuses missing from the Status sheet show coded names.** `EXTRA_BUDDY_MODE_SEYMOUR` (56777) and `CUSTOM_PARAM_MULTI_ATK_15_MATK_15_DEF_25_MDEF_25_MND_15_LARGE` (6116) aren't in the sheet, so the effects text shows the raw key. The decoder can describe the Extra Mode status; a shared `describeStatus` (sheet first, decoder fallback) in story 13 fixes this.

- **Learning Mode wording differs from the sheet.** The newly decoded Learning Mode statuses use the decoder's wording ("Keeps track of Learning Mode: Aerith (Wind) level, increases damage dealt by Wind Abilities by 5/10/…%"), while the sheet says "(0~5)" and "Wind attacks deal …% more damage", and names the no-element variants with a series ("Learning Mode: Aerith (VII)"). Names match the sheet for 40 of 68, effects for 16 of 68.
- **For the owner: Tactical ATB rows that don't match the game data** (2026-11-28; decisions.md, "Tactical ATB statuses: Quick Cycle or Follow-Up"):
  - **55812** "Fire 125% ATB Quick Cycle (Tactical)" (row 6122) has the Coded Name `INCREASE_ATB_TIME_FACTOR_SMALL_FOR_TACTICAL_AWAKE_MODE_FIRE`. In battle.js, 55812 is `INCREASE_ATB_TIME_FACTOR_MEDIUM_3_FOR_TACTICAL_AWAKE_MODE_FIRE`, which casts 31545798 ([200% ATB 3]) and is removed after triggering once. The row seems to describe another status.
  - **55811** "Fire, Lightning, Earth 125% ATB Quick Cycle (Tactical)" (row 6121): the game's coded name says SMALL too, but its config casts 31545797 ([200% ATB 2]) and is removed after triggering once. Possibly a developer slip, as with Gogo's mimics; worth checking in game.
  - **56195** "Lightning 200% ATB Quick Cycle (Tactical)" is one-shot, as its Effects say; the other one-shot rows are named "… 200% ATB 2 Follow-Up (Tactical)". Rename to "Lightning 200% ATB 2 Follow-Up (Tactical)"?
  - The one-shot rows say "removed after triggering" (5) or "removed after triggering once" (56195); the decoder writes "once". Left as it is while the Super Flash wording question is open.
- **For the owner: 55826 reads like an unfilled template** (2026-11-29). The Status tab has "[Condition] DEF and RES X% Piercing (Tactical)", "[Condition] attacks ignore X% of the target's DEF and RES, removed if the user hasn't [Tactical Awoken Mode]" (row 6134). In battle.js, 55826 is `INCREASE_EXECUTED_DAMAGE_BY_REMAINING_HP_30_WHILE_TACTICA_AWAKE_MODE`: Surging Power +30% until Tactical Awoken Mode ends (decisions.md, "Surging Power"). The decoder now describes it ("Surging Power +30% (Tactical)"), and the batch page's "Status tab: template rows" section has the row to paste over B6134:D6134; the tools show the tab's row until it's pasted.
- **Gordon's SB cost reduction (done 2026-12-01):** the decoder looked the soul break up in the wrong table; it now writes the Status row's form (decisions.md, "Soul break cost reductions").

## Describing statuses from game data (in progress)

Since running battle.js became possible, the Status Decoder describes statuses from the game's own config (`ffrk/status_text.js`) when no helper decoder applies. Progress is measured two ways:
- `decoder.coverage.test.mjs`: statuses missing from the Status sheet that the decoder can describe, now 1026 of 1259.
- `decoder.sheet-match.test.mjs`: decoded statuses matching the sheet's existing rows, now 2633 names and 2062 effects. A row matches if the sheet has the decoder's text with or without the optional clauses in the test (the zero-hone-cost line).

Described so far: element damage and resistance, multicast, quick and instant cast, ability, weakness and capped damage boosts, damage caps (plain, ability and element), DEF/RES piercing, single-ability follow-ups (including Chain Force limits), Master Mode, Zenith Mode, Soul Drive Mode, Dual Awoken Mode, Awoken Mode, and simple ATB, stat, Resonance and piercing statuses.

**Zenith Mode** (`ULTIMATE_BUDDY_MODE_*`): 291 of 311 decode. Of the 284 with sheet rows, 268 names and 137 effects match the sheet. The rest differ because:
- 55 Spirit Attacks aren't on the Other tab yet, so they show `<ability missing from Other Tab>`.
- The text includes "Hero Abilities have zero hone cost" on every Zenith (owner decision), and only 64 of 307 sheet rows have it. battle.js has no per-status effect for it: the Hero Abilities a Zenith swaps in are Kiwami panels, and `AbilityPanel.isNoConsumption()` is always true for those. The match test accepts the sheet text with or without the line: 11 rows match with it and 126 without.
- Minority wordings and typos in the sheet ("Fire infusion" without brackets, "Water and Wind", a stray comma before "(max 1)").

Zenith statuses still undecoded (20): healers (`INCREASE_EXECUTED_HEAL`, "WHT actions restore 20% more HP"), chases triggered by breaking a Damage Reduction Barrier, timed damage boosts, Gogo's per-element chases, and one-offs for Tidus (Water), Thancred, Squall (Ice), Arden, Genesis, Rapha and Aerith.

**Soul Drive Mode** (`LIMIT_BREAK_SOUL_DRIVE_*`): all 199 decode; 154 names and 101 effects match the sheet. What the Soul Break use grants comes from the soul break's own follow-up, which battle.js doesn't link to the mode. When the Other tab doesn't list it, standard modes are assumed to grant [Instant ATB 1] (owner decision) and plain modes get the placeholder.

**Dual Awoken Mode** (`DUAL_AWAKE_MODE_*`): 567 of 698 decode; of the 455 decoded with sheet rows, 295 names and 145 effects match. Most remaining differences are chases not yet on the Other tab and one-off sheet wordings. Still undecoded (131): tiered critical damage and healing, HP-barter and damage counters, barrier chases, Soul Break cost reductions, and a few one-offs.
- **Parser follow-up (done):** the Ability Parser falls back to the decoder's game-data description (`ffrk/status_context`), so Trey's DASB rows name "[Dual Awoken Sharpshooter Mode II (Trey v2)]". The whole decoder engine now lives in `ffrk/status_decoder.js` (`createStatusDecoder()`), so the parser uses its helper decoders too (Crystal Force, Extra and Tactical modes).

Next, largest first among the statuses the sheet is missing:
- Chase modes.
- Accel modes.
- Single follow-ups with extra fields.

These are multi-effect modes, which need per-family composition rules.

**Super Flash follow-ups (open question, 2026-11-24):** Super Flash, Chain Force and Pursuit modes now name their follow-up instead of writing what it grants. Only Tactical statuses keep "Grants [X] after using …" (decisions.md, "Follow-ups that only grant statuses"). For the owner:
- whether Rinoa (56035), Ayame (56101) and Seven (56859) should name their follow-up, as 18 of the 21 filled Super Flash rows do;
- which wording the named form takes: "Casts X …, removed after triggering once" (7 rows), "Triggers [X] … (max 1)" (5) or "Casts [X] … (max 1)" (4).

**Older-form status configs (2026-11-27):** the runtime now keeps the 1230 configs the game's `hasParamV2` turns down (one `duration`, `funcMap`, `boosts`), and plain stat changes are read from them (decisions.md, "Simple statuses (decoder)"). Not done yet: the other older-form statuses blank on the Status tab, whose behaviour lives in game code named by `funcMap` rather than in values: 16 with only `updateTimerDefault` (Relm's MILKY_WAY_SONG_MODE_1–4, BREATH_OF_THE_BREEZE_MODE_1–3, the CHOETSU_* colours), 11 with no `funcMap` (use counters such as USED_ABILITY_COUNTER_DION_BAHAMUT_BLADE), 4 CUSTOM_PARAM_MULTI_*_MND_N, 2 auto-summons (D_LEGENDARY_MACHINIST_MODE, casting 31544395 every 2s) and ORTH_LIGHTNING_STORM_MODE. For the owner: the tab's 627/628 rows are swapped against the game data.



**Crystal Force Modes written out (2026-12-01):** Freya's (55195, row 5505) Effects are blank; the decoder now writes them (decisions.md, "Crystal Force Modes written out"). Shadowsmith's (55360) row says "Prismatic abilities don't consume uses and deal 5/10/15/20/30% more damage at ability rank 1/2/3/4/5, prismatic abilities trigger 1 additional time, [DEF and RES 25% Piercing (15s)], …", but the game gives his mode only no use consumption for elemental abilities and the piercing: no boost and no repeat.

**Spinning Bond Chain Force Modes (2026-12-01):** the decoder now describes them (decisions.md, "Spinning Bond Chain Force Modes"). For the owner:
- Blank Effects, which the decoder now fills: Bartz 55033 (row 5343), Rydia 54604, Garland 55493, Orlandeau 55347, Kimahri 55393, Scott 55297, Raijin 55697. Cid (IV)'s 54606 has no row. The follow-ups of Rydia, Garland, Kimahri, Scott, Raijin and Cid (IV) aren't on the Other tab, so those show the placeholder.
- Rows that disagree with the game: Papalymo 54456 says "after using a Fire ability", but it follows a XIV Chain (the text looks copied from Papalymo (Fire) 52216); Emperor 54790 says "after an Earth Chain reaches a count of 50 or 100, removed after triggering two times", but the game casts it once after an Earth ability; Kefka's two rows are swapped: 54924 (named Chain Force Mode: Kefka (Dark)) is the uses counter `DONE_COUNT_FOR_SPINNING_BOND_KEFKA_DARK_CHASE_MODE`, and 54925 (named Dark Guidance: Kefka Uses) is the mode; Sephiroth 52107 ends "removed after triggering" (once).
- Bartz's 55033 is named "Chain Force Mode: Bartz (V)"; the other 21 realm modes leave the realm out.

**Jill's Eikon Awakening (2026-12-01):** status 55706 (`EIKON_AWAKENING_JILL`, Status row 6015) is named "Eikon Awakening" with blank Effects. The other three XVI statuses of its kind are named "Semi-Prime Mode: <character>" (Clive 55147, Joshua 55944, Cidolfus 56152), and their soul breaks' rows say [Semi-Prime Mode: Clive] etc. Jill's rows say [Eikon Awakening] (ZSB 23590004 and Glint++ 23590008). For the owner: rename it "Semi-Prime Mode: Jill" (and those two Soul Breaks rows), and fill in its Effects with the decoder's "DEF, MAG and RES +50%, increases damage dealt by 30% when exploiting elemental weaknesses, instant cast speed", Default Duration "8 seconds" (decisions.md, "Semi-Prime Mode"). The tools keep the tab's name until then.

**Tactical mode-row summary (settled by the owner's style decision):** some Tactical mode rows hold a hand-written summary ("Tactical Awoken Mode & +500 ATK to user Tactical Awoken Mode: Dark Ability Boost, …"). The owner prefers the broken-out style (statuses named on the soul break row, each described in its own Status-tab row), which is what the parser produces; the parser's "Not on the Status tab" section supplies the status rows.

**Hero Boost (done):** Master Mode Star Strikes now end with "increases Hero Boost level by 1", from the sub-action's `increaseLevel` on the `masterBuddyModeEnhance` level. Other level keys are left out until the sheet shows how it words them (`LEVEL_KEY_NAMES` in `ability_parser.js`).

## Known bug to fix

### Keep Japanese text when importing the sheets (done)
`SheetsImporter.parse_csv` (`lib/importers/sheets_importer.rb`) used to re-encode the downloaded CSV from "binary", which deleted every non-ASCII character (Name (JP) "覚醒チャージAショット" became "A"). It now reads the body as UTF-8, drops only invalid bytes and a leading byte-order mark, and has tests for both. The cache and the test snapshot were refreshed: the parser now matches the Name (JP) column (274 of 306 cells).

**ATB follow-up names (owner decision):** the Tactical ATB follow-ups 31545795 and 31545796 keep the Other tab's names, "ATB短縮_10%" and "ATB短縮_20%". A follow-up and the status it grants are different things (31545795 grants [111% ATB 1]); the "[ATB_10%]" / "[ATB_20%]" in 34 Status-tab Tactical rows is shown as the tab has it; only the decoder's generated text for those rows differs (the sheet-match floor counts 2062 effects).

**Open question for the owner (waiting on a definitive answer; no change until then):** 34 Tactical Awoken Mode rows say "…triggers [ATB_10%] after using Wind abilities…". In the game data each casts follow-up 31545795 ("ATB短縮_10%"), which grants [111% ATB 1] (status 55765). "ATB_10%" looks like the follow-up's name with the Japanese stripped, inside the sheet's own text. About 52 similar rows, such as 55763 "Lightning 125% ATB Quick Cycle (Tactical)", name the granted status instead: "Grants [125% ATB 1] after using a Lightning ability". Options: reword the 34 rows to "grants [111% ATB 1] after using …" (and have the decoder write that wording), or name the follow-up as "[ATB短縮_10%]".

## Release: deploy from GitHub Actions

### Built (`task/github-actions-deploy`)
- **`.github/workflows/deploy.yml`:** runs `bundle exec cap production deploy` after the **Tests** workflow passes for a push to `main`, or when started by hand (Actions → Deploy → Run workflow). A `deploy-production` concurrency group makes a second deploy wait. Steps: checkout of the tested commit, `ruby/setup-ruby` reading `.ruby-version` (4.0.10 builds are available) with `bundler-cache`, `webfactory/ssh-agent@v0.9.0` with `DEPLOY_SSH_KEY`, then `DEPLOY_KNOWN_HOSTS` appended to `known_hosts` (host key checking stays on).
- **Repo fetch (owner decision, 2026-10-24: HTTPS):** `repo_url` is `https://github.com/mendicantx/ffrk-ability-parser.git`. The repo is public, so the server clones with no key and GitHub needs no deploy key. Capistrano's mirror on the server switches itself (`git remote set-url origin …`, seen in a dry run). If the repo ever goes private, switch back to SSH and add a read-only deploy key.
- **Agent forwarding is off** (`forward_agent: false`): nothing on the server needs the deployer's key any more, so the server can't use it either.
- **SSH reachability (owner, 2026-10-24):** port 22 on mendicant.com is open, so GitHub-hosted runners can log in.
- Local deploys work as before: `bundle exec cap production deploy` with your key in the Windows OpenSSH agent.
- **Cost:** GitHub-hosted runners are free for public repos.

### Owner setup (once)
The fine-grained token the GitHub CLI uses has no Secrets permission (by design), so the secrets are added in the browser. Commands are for PowerShell.

1. **Make a key pair for Actions** (outside the repo). Press Enter twice when asked for a passphrase, so it has none:
   ```powershell
   cd E:\workspaces\ffrk-ability-parser
   ssh-keygen -t ed25519 -C "github-actions-deploy" -f "$env:USERPROFILE\.ssh\gha_deploy"
   ```
2. **Let it log in as jason:**
   ```powershell
   cd E:\workspaces\ffrk-ability-parser
   Get-Content "$env:USERPROFILE\.ssh\gha_deploy.pub" | ssh jason@mendicant.com "cat >> ~/.ssh/authorized_keys"
   ```
3. **Record the server's host keys and check them.** Use Git's `ssh-keyscan`: the one built into Windows can't negotiate the server's preferred key exchange ("unsupported KEX method sntrup761x25519-sha512") and writes an empty file. The ed25519 fingerprint from the second command must equal the one from the third, which reads it on the server itself (done 2026-10-24: `SHA256:kJMAJJot9CE60rfihFJ+EOuROxH1O/qYSjDfhRs3cQg`):
   ```powershell
   cd E:\workspaces\ffrk-ability-parser
   & "C:\Program Files\Git\usr\bin\ssh-keyscan.exe" mendicant.com 2>$null | Out-File -Encoding ascii "$env:USERPROFILE\.ssh\gha_known_hosts"
   ssh-keygen -lf "$env:USERPROFILE\.ssh\gha_known_hosts"
   ssh jason@mendicant.com "ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub"
   ```
4. **Add the two secrets** at GitHub → the repo → Settings → Secrets and variables → Actions → New repository secret. Each command copies one value to the clipboard to paste:
   ```powershell
   Get-Content "$env:USERPROFILE\.ssh\gha_deploy" -Raw | Set-Clipboard        # → DEPLOY_SSH_KEY
   Get-Content "$env:USERPROFILE\.ssh\gha_known_hosts" -Raw | Set-Clipboard   # → DEPLOY_KNOWN_HOSTS
   ```
5. **Delete the local private key** once the secret is saved:
   ```powershell
   Remove-Item "$env:USERPROFILE\.ssh\gha_deploy"
   ```
6. **Shared files:** `.env` is a Capistrano linked file and already exists in `shared/` on the server, so nothing changes.

### Test
- GitHub only offers **Run workflow** for workflows on the default branch, so the first run happens when this reaches `main`: either with the feature branch, or ahead of it on its own (it changes no app code, so deploying it redeploys what's live now).
- A run deploys; `cat /data/www/ffrk-ability-parser/current/REVISION` on the server matches the pushed commit; a second **Run workflow** while one is running waits for it.

## Requested features (owner, 2026-10-23, for later)

1. **Jump from a placeholder to fixing it.** Done. The placeholder is a link wherever the ability's ID is known.
   - In the Status Decoder, it opens the Ability Parser in a new tab (`?ability=<id>&status=<id>`). The parser asks for the JSON of the soul break that grants the status, then points at the ability's Other-tab row, or says the ability isn't in that paste.
   - In the parser's "Not on the Status tab" list, it jumps to that row when the paste has it.
   - Soul Drive modes (79 statuses) stay plain text: the game doesn't name the ability they cast.
2. **Reload just the statuses.** Done: both tools have a **Reload Status & Other tabs** button that re-fetches only those two sheets (at most once a minute) and re-parses or reloads the page. A full Refresh data still re-fetches everything, at most once per 5 minutes.

## Owner answers (2026-10-23)

Recorded in `docs/decisions.md` under "Sheet conventions":
- Naming defaults accepted: `Cid (XIV)` and the other Cids as in the Characters sheet (`Cid Raines` for FFXIII, `Cidolfus` for FFXVI), series as `FFVII`, `NE`, the Characters sheet as the master list, and the sheet's Tier when a row exists.
- Decoder wording should match the sheet (Learning Mode first).
- The Element column always includes NE. Conditional elements are joined with "or".
- Hybrid means two damage types, not "Type is NAT".
- Non-CF chase text is handled case by case.
- `scripts/infer_statuses.py` is out of scope (story 19 dropped).
- Keep the translate call.
- Soul break JSON will come as pasted soul breaks, not whole battles.

Settled since, with the Buster and Tactical captures (see `docs/decisions.md`):
- **Target rules:** one rule for every preview ("Target and Auto Target").
- **Follow-up elements:** merged across all hits, with "or" for conditional elements ("Elements that depend on a condition are joined with \"or\"").

## Cross-cutting items

- **CI:** a GitHub Actions workflow running `node --test` and `bin/rails test`, added with story 9.
- **HTML escaping:** sheet and capture values go into `innerHTML` unescaped. Fixed when rendering is consolidated in stories 16–17.
- **New battle.js process:** run `rake data:refresh`, then `rake data:snapshot`, then review the golden diff. Documented in story 2 and used by story 14.
- **Production assets and CSP:** checked in stories 10 and 11.
