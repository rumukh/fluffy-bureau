# English localization (en-GB)

The owner asked for an English version on 30 November 2026, made with local models only
(decision T33 in `docs/DECISIONS_RU.md`). This page explains how the English game is built,
which words were chosen and why, and how to keep it in step with the Russian original.

## Scope

All released content is in English: the shared pack, the prologue, cases 1–4 at all three
difficulty levels and the Cosy Day (`PACK_IDS`). The preview cases 5–8 are not translated yet;
translate them when they are released (see "Updating" below).

Russian stays the source language. Writers keep editing `content/` in Russian; English is an
overlay that the content build applies to the same sources.

## How the English packs are built

| Path | What |
|---|---|
| `content/i18n/en/index.ts` | Language data kept by hand: speaker names, glossary words and their forms, allergens, pronunciation lexicon, the spoken form of the player's nickname. |
| `content/i18n/en/lines/<source>.json` | One entry per Russian line: `{ "rev", "text", "tts"? }`. `rev` is the revision of the Russian line it translates. Written by the translation tool. |
| `content/i18n/en/terms.ts` | Term base: fixed English names, places, mechanics and glossary words, plus interface labels. |
| `content/i18n/en/cipher.ts` | The button code of case 2 in Latin letters. |
| `tools/content/locale.ts` | Applies the overlay to compiled packs (`localize`). |
| `packages/content/locales/en/` | Generated: English packs, the English voice manifest. `packages/content/src/packs-en.ts` exports them as `packsEn`. |
| `docs/content/i18n/en/<source>.md` | Generated side-by-side tables (Russian, English) for review. |

`node tools/content/build.ts` compiles both languages. The English packs pass the same checks as
the Russian ones: at most 10 words per sentence, at most 3 sentences per spoken line, every
glossary word repeated on every route (`GLOSSARY-REPEAT`), consistent cipher letters, and so on.
Checks about Russian wording and grammatical gender apply to Russian only. Three checks are added
for translations:

- `I18N-SCRIPT`: Cyrillic in English text (only the `{имя}` placeholder may stay).
- `I18N-STALE`: the Russian line changed after it was translated.
- `I18N-UNKNOWN`: a translation for a line that no longer exists.

Each English pack gets its own content revision, so a save made in one language continues in the
other from the start of the current scene, as after a content update.

## Translation with a local model

| | |
|---|---|
| Model | Gemma 4 26B-A4B instruct, QAT Q4_0 GGUF, with its MTP draft head for speculative decoding |
| Runtime | llama.cpp `llama-server` b12864 (CUDA 13), experts on the CPU (`--cpu-moe`), about 3 GB of GPU memory |
| Text | `node tools/content/i18n/translate.ts` |
| App text | `node tools/content/i18n/translate-app.ts` (writes `apps/game/src/i18n/en.ts`) |

Server (any OpenAI-compatible local endpoint works; pass `--url http://host:port` to use another):

```powershell
llama-server -m gemma-4-26B_q4_0-it.gguf --spec-type draft-mtp -md mtp-gemma-4-26B-A4B-it.gguf `
  --host 127.0.0.1 --port 8080 -ngl 99 --cpu-moe -c 16384 -fa on -np 1 --no-mmproj --jinja `
  --reasoning-budget 0 -t 8
```

The tool translates in story order, a scene at a time. Each request carries the characters'
voices, the term base, the lines already translated just before (Russian and English) and the
lines that follow. Answers come back as JSON (schema-constrained) and every line is checked with
the compiler's rules plus the term base: a Russian line that names a term must use its English
rendering. Lines that fail get up to three fix rounds that name the exact problem. A second pass,
`--review`, gives the model each scene in both languages and asks for corrections only (point of
view, tone, consistency); a correction that breaks a check is discarded. The editor rarely changes
a line, so a third pass, `--audit`, asks for a verdict on every line: a wrong meaning, a lost clue
detail, the wrong point of view or English that a child would misread. Flagged lines are translated
again with the model's own explanation as feedback, through the same checks.

Options: `--source case02`, `--ids C1-6-07,ACT-C1-02`, `--retranslate`, `--feedback "ID=note"`,
`--review`, `--audit`, `--ids-file` and `--feedback-file` (take both from the audit report),
`--check` (report problems, change nothing).

Interface labels reuse the voiced `UI-*` lines of the English shared pack, so what a button says
and what the narrator reads are the same words.

## Names and terms

The names were picked from several options the local model proposed for each Russian name. They
keep the meaning or the sound joke of the original where English allows it.

| Russian | English | Why |
|---|---|---|
| Шерлок Хвостс | Sherlock Tails | «хвост» is a tail; keeps the Sherlock nod |
| Доктор Ватсони | Dr Watsony | the Watson nod, spelled as in Russian |
| мэр Пудинг | Mayor Pudding | same word |
| Тёпа | Toasty | «тёплый», warm: a cosy raccoon |
| Фитилёк | Flicker | a little wick: the firefly's light |
| Картофан | Spud | potato, a gardener mole |
| Стелла | Stella | same name |
| Шуршик, Шуршики | Rustle, the Rustles | «шуршать», to rustle: mice |
| Дамка | Bev | a beaver who builds (dams), short and friendly |
| Пухлик | Fluffkin | a fluffy, small owlet |
| пушинка (the player) | little fluff | spoken by the grown-ups as a pet name |
| Пушистино | Fluffington | the town |
| Пушистое бюро расследований | The Fluffy Bureau of Investigation | the title |
| Контора, Бюро | the Bureau | the office and the agency |
| Пироговая, Парковая улица | Pie Street, Park Street | |
| Медовый маяк, Старый Дуб, Серая Тень | Honey Lighthouse, the Old Oak, the Grey Shadow | |
| стажёр | Trainee | the player's first rank and default name; never "intern" |

Glossary words: улика → clue (never "evidence"), свидетель → witness, версия → theory (never
"version"), алиби → alibi, мотив → motive, дедукция → deduction, подозреваемый → suspect.
Mechanics: Notebook, yarn ball (клубок), Shell Phone, Courage Lamp, buttons, kindness hearts,
Detective Dictionary, Cosy Day, Dream Keeper, Button Code. The full list with notes is
`content/i18n/en/terms.ts`.

The English is British: "colour", "cosy", "practise" (verb).

### Button code (case 2)

Each button stands for a Latin letter instead of a Cyrillic one (`content/i18n/en/cipher.ts`).
The hidden words become NEST (ГНЕЗДО), RAIN (ДОЖДЬ) and OAK (ДУБ); every letter they need is on
the poster's sixteen buttons, and the translation tool checks that lines naming a button's letter
use the English letter. The reward poster is redrawn with the English letters by
`tools/assets/art/raster_kit.py` (`props/cipher-poster-en.png`).

## Voices

All English voices are made locally with VoxCPM2 (`openbmb/VoxCPM2`, Apache-2.0 weights).
No real person's voice was cloned: every character's voice was designed from a written
description.

| Step | Command (environment) |
|---|---|
| Audition | `python tools/assets/voice/audition_en.py generate`, then `features` and `select` (FluffyVoice) |
| Speech recognition | `python tools/assets/voice/asr_batch.py <jobs.json> <out.json>` (Whisper venv, faster-whisper large-v3) |
| Synthesis | `python tools/assets/voice/synth_en.py synth`, ASR, `finish`, `synth --retake` (FluffyVoice) |

- `tools/assets/voice/casting.en.json` holds each character's voice descriptions, target voice
  class, pitch and pace, and, after `select`, the chosen reference clip with its SHA-256 and scores.
- Auditions: several descriptions per character, two or three seeds each, every candidate cloned
  once more with a delivery style. Candidates are scored on recognisable words (Whisper word error
  rate), the voice class (adult man, adult woman or child, by an AudioSet classifier, as a share of
  the three), pitch, pace and how well the voice survives cloning (WavLM speaker embeddings). An
  adult role must be heard as its sex. `select` then searches for the cast with the best total
  score, weighted by how many lines each character speaks, in which no two characters sound alike
  (speaker similarity below 0.86, or below 0.93 with a pitch gap of at least a third of an octave).
- The cast: Sherlock Tails, a gentle old man (about 140 Hz); the narrator, a soothing storyteller
  (about 220 Hz); Dr Watsony, a warm Welsh lilt; Mayor Pudding, a plump baritone; Toasty, a soft
  young man; Spud, a deep slow gardener; Stella, a clear, quick postwoman; Bev, a no-nonsense
  keeper; Flicker, a cheeky boy; the Rustles and Fluffkin, timid children. Briefs that asked for a
  "young" or "bright" voice came out child-like, and similar "British woman" briefs came out with
  similar timbres; regional accents (Watsony) and age kept the women apart.
- Synthesis clones every line from its character's reference with the line's delivery as style
  guidance in two takes, keeps the take Whisper understands best, normalises loudness, encodes MP3
  and makes mouth cues with Rhubarb Lip Sync. Masters stay outside the repository (T20).
- Speech check: a take passes when Whisper hears the line's words. Whisper cannot tell apart what
  sounds the same in isolated speech, so the check forgives sound-alike words (Berry/Barry,
  Tails/Tales), compounds (paw print/pawprint), numbers and American spelling, but never a coined
  name that sounds like another word (Watsony/Watson). On 30 November 2026, 1,486 recordings for
  1,547 lines: all but 12 passed with two takes; 7 more passed with two retakes, the tag "Bev" was
  retranslated as "Bev the beaver" (as in Russian, and it is easier to say), and the 4 left are
  homophones (oar/awe, scents/sense, burrow/borough, "Watsony"/"Watson, he") and were kept.
- Output: `assets/voice/en/<pack>/<id>.<key>.mp3` with `.cues.json`, indexed by
  `assets/voice/en/index.json`; the asset build publishes them in the offline packs `en-<pack>`.

The FluffyVoice environment (`C:\AI\FluffyVoice`) uses torch 2.8 with CUDA 12.8 and
`triton-windows` 3.4, so VoxCPM2 compiles itself (`torch.compile`, CUDA graphs): about 0.7 s of
compute per second of speech instead of 3 to 6 in eager mode. The first compile takes a few
minutes. On Windows the scripts set `TORCHINDUCTOR_USE_STATIC_CUDA_LAUNCHER=0`: torch 2.8's static
launcher overflows a 32-bit C `long`.

## Lettered art

Only two pictures carry words (an OCR sweep of all 341 images and the art prompts, which ask for
no text, agree): the case 2 cipher poster and the title card of the intro cutscene.

- The cipher poster is drawn by code, so `tools/assets/art/raster_kit.py` draws it again with the
  English letters.
- The title card is painted. FLUX 3 Image Klein (local, WanGP, scene edit of the original master,
  prompt `tools/assets/art/prompts/props/title-card-en.txt`) repainted the lettering as "The
  Fluffy Bureau of Investigation"; `tools/assets/art/letter_swap.py` takes only the lettering
  block from that edit and keeps every other pixel and the alpha of the original. Qwen-Image 2.1
  matched the lettering as well, but its licence allows no commercial use at all; the FLUX
  Kommunity Licence allows commercial use of outputs for small users.
- `tools/assets/build.py` (`LOCALE_ART`) lists each translated variant; the app swaps it in by
  asset ID (and atlas image name) on an English device.

## In the app

- The language is chosen per device: `?lang=en` or `?lang=ru`, else the device setting, else
  Russian on a device that already has players, else the browser language, else Russian. Parents
  switch it in the Parental Corner ("Язык / Language"); the app reloads in the new language.
- Players and progress are shared by both languages. The default name is stored as before and
  shown as "Trainee" in English.
- `apps/game/src/i18n/` holds the interface text: `ru.ts` (source), `en.ts` (generated).
- The asset manifest lists English voices, mouth cues and translated art under `locales.en`.
  Art with lettering has English variants: the cipher poster and the title card.
- Offline: an English device installs the shell, prologue and case 1 with their English voices
  first (`en-shell`, `en-prologue`, `en-case01`), then the rest. A Russian device never downloads
  English voices.

## Updating

1. Edit the Russian source in `content/` as usual and run `node tools/content/build.ts`. Changed
   lines fail with `I18N-STALE` and new lines with a missing translation.
2. Start the local model server and run `node tools/content/i18n/translate.ts` (only stale and
   missing lines are translated), then `--review --ids <changed ids>` and `--audit --ids <changed
   ids>`; retranslate what the audit flags (`--ids-file content/i18n/en/audit.json
   --feedback-file content/i18n/en/audit.json --retranslate`; the report is not committed).
3. Run the build again until it reports no errors, and read the changed rows in
   `docs/content/i18n/en/<source>.md`.
4. Make the voices: `synth_en.py synth`, ASR, `finish`. Unchanged lines keep their audio.

## Limits

- The English text and voices were produced and checked by machines (rules, a review pass, an
  audit pass, speech recognition). A native speaker should still read the scripts and listen to
  the voices before the English version is promoted (T15).
- An English install also downloads the Russian narration that ships inside the shared packs
  (about 48 MB, as much as the English narration).
- English adds about 51 MB to the repository, which is now about 180 MB; T20 proposes Git LFS from
  about 200 MB.
