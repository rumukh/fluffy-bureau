// English localization catalog (British English). Line texts are produced with a local model by
// tools/content/i18n/translate.ts and reviewed against the checks in tools/content/compile.ts; the
// rest of this file is the hand-kept language data the step language carries.
import type { LocaleCatalog, LocaleLine } from '../../../tools/content/locale.ts';
import { cipherMinigames } from './cipher.ts';
import case01 from './lines/case01.json' with { type: 'json' };
import case02 from './lines/case02.json' with { type: 'json' };
import case03 from './lines/case03.json' with { type: 'json' };
import case04 from './lines/case04.json' with { type: 'json' };
import cozy from './lines/cozy.json' with { type: 'json' };
import prologue from './lines/prologue.json' with { type: 'json' };
import shared from './lines/shared.json' with { type: 'json' };
import stage2Common from './lines/stage2-common.json' with { type: 'json' };

/** Translation files, one per authored source module (content/<source>). */
export const LINE_FILES: Record<string, Record<string, LocaleLine>> = {
  shared,
  prologue,
  case01,
  'stage2-common': stage2Common,
  case02,
  case03,
  case04,
  cozy,
};

export const en: LocaleCatalog = {
  locale: 'en',
  lang: 'en-GB',
  nameTts: 'little fluff',
  speakers: {
    narrator: 'Narrator',
    khvosts: 'Sherlock Tails',
    watsony: 'Dr Watsony',
    pudding: 'Mayor Pudding',
    tyopa: 'Toasty',
    fitilyok: 'Flicker',
    kartofan: 'Spud',
    stella: 'Stella',
    mouse: 'Rustle',
    damka: 'Bev',
    pukhlik: 'Fluffkin',
    all: 'Everyone',
  },
  glossary: {
    evidence: { word: 'clue', forms: ['clue', 'clues'] },
    witness: { word: 'witness', forms: ['witness', 'witnesses'] },
    version: { word: 'theory', forms: ['theory', 'theories'] },
    alibi: { word: 'alibi', forms: ['alibi', 'alibis'] },
    motive: { word: 'motive', forms: ['motive', 'motives'] },
    deduction: { word: 'deduction', forms: ['deduction', 'deductions'] },
    suspect: { word: 'suspect', forms: ['suspect', 'suspects'] },
  },
  allergens: {
    глютен: 'gluten',
    яйца: 'eggs',
    молоко: 'milk',
    ромашка: 'camomile',
    мята: 'mint',
    корица: 'cinnamon',
    ягоды: 'berries',
  },
  lexicon: [
    { word: 'Watsony', hint: 'WOT-sun-ee' },
    { word: 'Fluffkin', hint: 'FLUFF-kin' },
    { word: 'Fluffington', hint: 'FLUFF-ing-tun' },
  ],
  minigames: cipherMinigames,
  lines: Object.assign({}, ...Object.values(LINE_FILES)) as Record<string, LocaleLine>,
};
