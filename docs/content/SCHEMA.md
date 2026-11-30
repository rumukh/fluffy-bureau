# Content pack contract (C → G, C → A)

**Owner:** workstream C. **Version:** schema 1 (`fluffy-content-pack`), manifest schema 1
(`fluffy-voice-manifest`). Types: `packages/content/src/schema.ts` (authoritative).

## Files

| Path | What |
|---|---|
| `content/` | Authored sources (TypeScript, type-checked). Never edited by other workstreams. |
| `tools/content/build.ts` | Compiler + validator. `node tools/content/build.ts` writes outputs; `--check` also fails when committed outputs are stale. Exit code 1 on any validation error. |
| `packages/content/packs/<id>.json` | Compiled packs: `shared`, `prologue`, `case01-l1`, `case01-l2`, `case01-l3`; preparatory `case02-l1` … `case08-l3` (C2) once added. |
| `packages/content/src/index.ts` | `@fluffy/content`: types, `packs`, `PACK_IDS` (released: Stage 1 and Stage 2), `PRODUCTION_PACK_IDS` (the Stage 2 part of `PACK_IDS`), `PREVIEW_PACK_IDS` (cases 5–8, not for production before «дальше»). |
| `packages/content/voice-manifest.json` | Voice and label manifest for Stage 1 (A). |
| `docs/content/scripts/<pack>.md` | Explicit per-variant scripts for PM review (generated). |
| `docs/content/CHANGELOG_RU.md` | Every textual change: before → after, reason, R/T/D reference (generated from sources). |
| `docs/content/VALIDATION_REPORT.md` | Validation report (generated). |
| `docs/content/ID_PATTERNS.md` | ID rules. |
| `content/i18n/<locale>/` | Translation overlays (English: `content/i18n/en`, see `docs/content/i18n/EN.md`). Each translated line records the Russian `rev` it translates. |
| `packages/content/locales/<locale>/` | Generated per locale: `packs/<id>.json` (the released packs, compiled from the same sources with the overlay and validated with the same rules) and `voice-manifest.json`. `packsEn` in `@fluffy/content` exports the English packs. |
| `docs/content/i18n/<locale>/<source>.md` | Side-by-side review tables (generated). |

## Pack

Every pack is **fully explicit**: no «без изменений» inheritance. Case packs `require: ["shared"]`; a
line ID is looked up in the case pack first, then in `shared`.

| Field | Meaning |
|---|---|
| `format`, `schema`, `id`, `revision` | `revision` = sha256 of the pack body. Any change to any array changes it (G amendment 2). |
| `kind`, `title`, `case` | `prologue` or `case` (`{number, level}`); `shared` holds speakers, skills, UI labels, rewards. |
| `start` | First scene. |
| `lines[]` | `id`, `rev`, `kind`, `speaker`, `text` (may contain `{имя}`), optional `tts`, `voiced`, `delivery`, `note`. |
| `scenes[]` | `id`, `title`, `location` (background id; `map` = town map), optional `background` (A's `bg.*` ID overriding the location default), `cast`, `presentation` (`dialogue`, `cutscene`, `hub`, `minigame`), `steps[]`. |
| `logic` | Axes with labelled values, `intended`, `clues[]` (predicate, `required`, `requires`), `version` (`button`, `available`, `onSolved`), `wrongVersion`, `redHerrings`. |
| `deduction` | `@aegis/narrative` `DeductionCase` schema 1 (required clues only); validated with `validateDeduction` at build time. |
| `notebookHelp` | D03: `mode` `suggest` (levels 1–2, propose sticker + reason line) or `point` (level 3, pointer line per clue). `marks[]` cite the clues that prove each mark. |
| `hints` | `klubok` (3 per run, exact) and `shell` (unlimited; exact on level 1, vague on level 2; `null` on level 3). |
| `minigames[]` | `id`, `skill`, `config` by `kind` (below). |
| `cutscenes[]` | `{ id, scene, summary, document }`; `document` is E's `aegis-cutscene/1` (see Cutscenes below). |
| `facts`, `glossary`, `rewards`, `collections`, `activities`, `comfort` | Catalogs. Rewards carry `claimKey` (once per profile, Q38/Q40). |

### Steps

| Step | Runtime behaviour |
|---|---|
| `line` | Show and narrate the line. |
| `dir` | Stage direction / animation cue (`id` stable). Never shown as dialogue, never voiced. Optional `background` (A's `bg.*` ID): from this step on, until the scene ends or another `dir` sets one, the stage shows that background (top-level steps only). Optional `actions` (U10): a subset of the engine's cutscene ops (`pose`, `emote`, `sfx`, `effect`, `move`, `enter`, `exit`) on the scene's cast, `player` or `Scene.props` keys; they play when the cursor reaches the step, never block and never change game state (after a restore only the end placement applies). |
| `skill` | `[НАВЫК]`: play `first` when the profile lacks the skill, else `known`; then mark it learned (profile-level). |
| `minigame` | Run the minigame; continue when complete. |
| `cutscene` | Play `cutscenes[id].document` on the stage (T25). Blocking; completes when finished or skipped. Rewards, clues and flags are never inside a cutscene: they follow as ordinary steps, so skip, replay and restore never re-apply them. |
| `clue` | Reveal the clue in the notebook (idempotent). |
| `set` | Set a case-run flag (idempotent). |
| `reward` | Grant once per `claimKey`. |
| `if` | Evaluate `when` and run `then` or `else`. |
| `menu` | Decision screen. Show options whose `when` holds (or is `null`) and whose `hideWhen` does not hold; at most `pageSize` (≤ 3) per page. `back` is the service «Назад» target (not counted as an option). Selecting goes to `to`. In a `hub` scene with `location: "map"` the menu is the town map. |
| `await` | Block until the child performs `avatar.species`, `avatar.name`, `avatar.scarf`, `lamp.on`, `lamp.off`, `replay`, `notebook.open`, `pause`, `office.place`, or `hotspot` (U11: tap the named `hotspot` of the background shown at that point). |
| `goto` | Continue in another scene. |
| `end` | Pack complete. |

`menu`, `goto` and `end` are always the last step of their block. Hub scenes are re-evaluated every
time control returns to them, including after the notebook is closed.

**Restart safety (G amendment 1):** every scene can be re-entered from step 0. No `if` reads an effect
produced earlier in the same scene; all effects are idempotent. The validator enforces this.

### Conditions

`{clue}`, `{visited}` (scene entered at least once in this run), `{flag}`, `{skill}` (profile),
`{notebookConfirmed: axis}` (the player placed a ✔ in that column), `{all}`, `{any}`, `{not}`. Minigame
completion is expressed by the clue revealed at the end of its scene or by `visited` (G amendment 5).

### Version check

The notebook button `logic.version.button` is enabled while `logic.version.available` holds. A correct
selection goes to `onSolved`. A wrong one plays `wrongVersion.intro`, then the lines of the **first wrong
value by column order** (`byValue`, each with optional `when`), then `outro`; the case continues and
nothing is lost (Q16).

### Hints

For a request, pick the **first** rule whose `when` holds. Klubok spends one of `allowance` only when a
rule applies; otherwise it plays `review` for free (Q16). When the allowance is spent, play `exhausted`.
`cites` lists clues the hint talks about; the validator proves they are always revealed when `when`
holds, and that an exact klubok rule exists for every state where a required clue is missing.

### Notebook help (D03)

`suggest`: among `marks` whose clues are all revealed and whose sticker differs from the player's,
propose the first and speak its `line`; never place it. `point`: for the first such mark, speak the
`pointers` line of its first clue. Nothing applicable: `nothing`. You can cross-check marks with
`@aegis/narrative` `proposeNotebookMarks` on `deduction`.

### Minigame kinds

| `kind` | Config | Notes |
|---|---|---|
| `magnifier` | `targets[]` (`id`, `label`, `required`, `reply[]`), `afterFirst[]`, `afterFirstSkill`, `assistAfterMisses` | aegis `scene-selection`; A supplies hotspots keyed by target `id`. |
| `cocoa` | `rounds[]` of `options[]` (`label`, `correct`, `reply[]`) and `retry[]` | A wrong answer plays its replies and `retry`, then the round repeats. |
| `tracks` | `steps[]` (`options`, `pageSize`), `question` | A wrong card plays its reply and dims; continue until the correct card. |
| `timeline` | `items[]` (`time`, `label`), `solution[]`, `wrong[]` | aegis `ordering`. |
| `scent-pairs` | `fields[]` of `cards[]` (`pair`), `mismatch[]`, `question` | aegis `matching`; no timer. |
| `baker` | `measures[]` (`units` = eighths of a cup), `steps[]` (`prompt`, `target`, `ideal`, `afterWrong`), `tooMuch[]`, `tooLittle[]` | Sum > target: `tooMuch` (+`afterWrong`), undo the pick. Pick outside `ideal` with sum < target: `tooLittle` (+`afterWrong`). Sum = target: next step. |

### Stage 2 minigame kinds (T26, U12)

Types: `packages/content/src/schema.ts`; checks: `tools/content/kinds.ts`. Every choice set has ≤3 options (Q11).

| `kind` | Mechanic | Data | Checks |
|---|---|---|---|
| `cipher` | «Шифр на пуговицах» (case 2) | `table` of glyphs (`letter`, `colour`, `holes`, `shape`, `label`), `words` of `slots` (≤3 letter options each), `intro`, `wrong` | glyphs unique; never differ only by colour (R01, D17); slots spell the word |
| `postman` | «Почтальон» (case 2) | `cipher` (minigame ID), `letters` (buttons → house = sum of holes; level 3 `street` via `streetByShape`), `houseLabels`, `streets` | sums and streets match the cipher table |
| `sound-match` | «Услышь разницу» (case 3) | rounds with `target` and option `sample` = IDs in A's `assets/sound-clues/index.json` (which carries the silent visual forms, Q31) | one match per round; IDs exist (pending until A delivers) |
| `light-signals` | «Азбука огоньков» (case 3) | `signals` (`pattern` of dot/dash), `own` (level 3: the D22 profile signal, any rhythm of `min`–`max` lights) | patterns distinct, 2–6 lights |
| `read-blink` | «Прочитай мигание» (case 3, level 3) | `drawing`, `lessons` | exactly one lesson matches, and it is the correct one |
| `dream-keeper` | «Хранитель снов» (case 4, D16, T31) | `rounds` (axis, answer, ≥3 `cards` with `label` (private line), `image`, `facts` per question), `family` (`players`, `questions`, `titles` for keeper/asker/guesser, intro/keeperPick/ask/win lines) | no card names the answer (Q33, stem match); every card answers every question; card lines are `private` (never voiced or shown outside the Keeper's screen) |
| `equal-share` | «Раздели поровну» (case 4) | `tasks` (`items`, `groups`, `reserve`, labels) | `(items − reserve)` divides by `groups` |
| `compare` | «Чья тележка?» (case 4, level 3) | `subject` (`label`, `image`), `steps` like tracks, `question` | one correct option per step |

`staged` (generic placeholder) is allowed only in preview packs (cases 5–8).

### Notebook pages, cozy day, ranks

- `notebookPages`: `{ id, kind: secret-notes | cipher-poster | symbol-cards, title, unlock (reward ID granted in the pack), cipher (cipher-poster only) }`.
- Pack `cozy` (kind `cozy`, field `cozy`): `residents` (`speaker`, `unlockAfter`, `invite`, `stories` of 3–5 lines, `teaPrice` 2 hearts; one tea plays the next untold story), `shop` (hats, scarf patterns: 5–25 buttons; decor: 3–8 hearts; `unlockAfter`), `decorSlots`, `ranks` (`label`, `afterCase`, `message`, title `reward`), reaction `lines`. Economy check: level 1 earnings through the last unlocking case cover about half of the cosmetics, levels 1+2 cover all (T11). Hearts (T32) come from the cocoa comfort heart and the finale help-heart `rw-c<N>-heart-finale-l<level>` (claimKey `caseNN:lN:heart:finale`), granted right after each variant's finale minigame and claimed once per difficulty. Heart claimKeys must match `caseNN:[lN:]heart:<name>`, with no level meaning level 1. The hearts check counts them from the case data: level 1 hearts through the horizon buy the cheapest decoration plus a tea, and levels 1+2 cover at least 75% of the decorations (Stage 2: 6 and 12 hearts against 15).

### Pack tiers and asset requests

- `PACK_IDS`: released and shipped by the release build (T30): Stage 1 and Stage 2 (cases 2–4, `cozy`) since v0.2.0; every referenced asset must exist.
- `PRODUCTION_PACK_IDS`: the Stage 2 packs (cases 2–4, `cozy`), a subset of `PACK_IDS`. They are strict now that A has delivered every asset. While a stage is in production, `PRODUCTION_STRICT = false` in `tools/content/build.ts` lists undelivered assets in `docs/content/ASSET_REQUESTS.md` as `ASSET-PENDING` warnings, and G shows placeholders.
- `PREVIEW_PACK_IDS`: cases 5–8; not produced before the next «дальше».
- Voice: `voice-manifest.json` covers released + production packs (A records these); `voice-manifest.stage2-preview.json` covers preview packs.

## Cutscenes (T25)

Documents follow `aegis-cutscene/1` (engine `docs/api/animation.md` §9, SDK 711ec45). Sources:
`content/cutscenes/index.ts`.

| Cutscene | Pack | Played in | Avatar |
|---|---|---|---|
| `intro` | prologue | P0, profile-once skill `intro` | no (wordless, music only) |
| `p3.letter` | prologue | P3 | yes |
| `c1.shed.l1` / `.l2` / `.l3` | case01-l1 / l2 / l3 | C1-7 / L2-8 / L3-9 | yes |
| `c1.oven.l1` / `.l2` / `.l3` | case01-l1 / l2 / l3 | C1-8 / L2-9 / L3-10 | yes |
| `c1.reward.l1` / `.l2` / `.l3` | case01-l1 / l2 / l3 (sticker rig `prop.sticker-pie-<level>`) | C1-10 | yes |

- `line` steps name this pack's line IDs; the narration pack is the content pack. Only existing
  script lines are spoken (no new text). `advance` is `"input"`: after each line the player presses
  «Дальше»; motion without speech runs on its own.
- `cast` keys equal speaker IDs and use the rig with the same ID; the player is `{ role: "avatar" }`.
  Props are puppets (`prop.*`, A). States that must persist use single-state rigs (`prop.box-pie-closed` swapped for `prop.box-pie-open`, `prop.sticker-pie-N`): a clip's variant change reverts when the clip ends. Backgrounds, music (`music.*`, comfort `music.*-warm`) and sfx
  (`sfx.*`) are A's asset IDs.
- Camera presets and effects are fixed in `packages/content/src/stage.ts` (`CAMERA_PRESETS`,
  `EFFECTS`); G registers exactly these on the stage.
- Every document has markers after major beats (restore points).
- At most 4 distinct backgrounds per cutscene, including comfort variants: G loads them together under a 128 MiB decoded-image budget (one 2560×1600 background is 16 MiB).
- The build validates every document with `validateCutscene` (rigs, clips, expressions, emotes,
  captioned lines, presets, effects) and checks: the cutscene exists and is played in its declared
  scene; exactly one avatar (none in the intro); every line ID exists, is voiced dialogue of this pack,
  is spoken by its speaker, waits for input and is spoken once; markers exist and are unique; every
  asset ID is in `assets/manifest.json`. The flow walker counts cutscene lines for glossary
  repetitions and red-herring explanations.

## Voice and label manifest (C → A)

One entry per unique line ID across Stage 1 packs: `id`, `revision`, `kind`, `speaker`, `displayText`,
`ttsText` (`{имя}` → «пушинка», `tts` overrides for numbers and times), `ttsHash` (sha256 of `ttsText`),
`pronunciation` (lexicon hits; stress with U+0301), `delivery` (`neutral`, `cheerful`, `excited`,
`worried`, `sad`, `shy`, `thinking`, `whisper`, `warm`), `note`, `packs`, and `sameAudioAs` when an
earlier entry has the same speaker and `ttsText` (record once). `lexicon` is the stress authority.
Parent-corner text is not in the manifest (Q29).

## Change protocol

Schema changes are versioned and announced to G and A. Content changes keep IDs; any text change bumps
the line `rev` and `ttsHash`, and is recorded in `CHANGELOG_RU.md`.
