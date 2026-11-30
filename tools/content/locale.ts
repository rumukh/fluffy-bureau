// Localization of authored sources. A locale catalog (content/i18n/<locale>/) supplies the text of
// every line plus the few language-bound data the step language carries (speaker display names,
// glossary words and forms, allergens, cipher letters and words). `localize` returns sources with
// the same IDs, scenes and logic, so the compiler runs every structural and text check on the
// localized packs too.
import type { CipherConfig, Locale, MinigameConfig } from '../../packages/content/src/schema.ts';
import type { AuthoredLine, CaseSource, CozySource, SharedSource, VariantSource } from './dsl.ts';

/** One translated line. `rev` is the source line revision it was translated from. */
export interface LocaleLine {
  rev: number;
  text: string;
  /** Spoken form when it differs from text (numbers, times), before {имя} substitution. */
  tts?: string;
}

export interface LocaleCatalog {
  locale: Exclude<Locale, 'ru'>;
  /** BCP 47 tag for `lang` attributes and speech tooling. */
  lang: string;
  /** Spoken form of the player-name placeholder {имя} (Q28). */
  nameTts: string;
  speakers: Record<string, string>;
  glossary: Record<string, { word: string; forms: string[] }>;
  allergens: Record<string, string>;
  /** Pronunciation hints for voice production (names), like SharedSource.lexicon. */
  lexicon: { word: string; hint: string }[];
  /** Language-bound minigame data by minigame ID (the case 2 button cipher). */
  minigames: Record<string, (config: MinigameConfig) => MinigameConfig>;
  lines: Record<string, LocaleLine>;
}

export interface LocalizeReport {
  /** Lines without a translation (they keep the source text). */
  missing: Set<string>;
  /** Translations made from an older revision of the source line. */
  stale: { id: string; translated: number; current: number }[];
  /** Catalog entries for lines that do not exist in the sources. */
  unknown: string[];
}

export interface LocalizedSources {
  shared: SharedSource;
  cases: CaseSource[];
  cozy: CozySource | null;
  report: LocalizeReport;
}

export function localize(
  catalog: LocaleCatalog,
  shared: SharedSource,
  cases: CaseSource[],
  cozy: CozySource | null,
): LocalizedSources {
  const report: LocalizeReport = { missing: new Set(), stale: [], unknown: [] };
  const known = new Set<string>();
  const line = (l: AuthoredLine): AuthoredLine => {
    known.add(l.id);
    const t = catalog.lines[l.id];
    if (!t) {
      report.missing.add(l.id);
      return l;
    }
    if (t.rev !== l.rev) report.stale.push({ id: l.id, translated: t.rev, current: l.rev });
    const { tts: _sourceTts, ...rest } = l;
    void _sourceTts;
    return { ...rest, text: t.text, ...(t.tts ? { tts: t.tts } : {}) };
  };
  const variant = (v: VariantSource): VariantSource => ({
    ...v,
    glossary: v.glossary.map((g) => {
      const t = catalog.glossary[g.id];
      return t ? { ...g, word: t.word, forms: [...t.forms] } : g;
    }),
    activities: v.activities.map((a) => ({ ...a, allergens: a.allergens.map((x) => catalog.allergens[x] ?? x) })),
    minigames: v.minigames.map((m) => {
      const override = catalog.minigames[m.id];
      return override ? { ...m, config: override(m.config) } : m;
    }),
  });
  const out: LocalizedSources = {
    shared: {
      ...shared,
      lines: shared.lines.map(line),
      speakers: shared.speakers.map((s) => ({ ...s, name: catalog.speakers[s.id] ?? s.name })),
      lexicon: catalog.lexicon,
    },
    cases: cases.map((c) => ({ ...c, lines: c.lines.map(line), variants: c.variants.map(variant), genderReview: [] })),
    cozy: cozy ? { ...cozy, lines: cozy.lines.map(line) } : null,
    report,
  };
  report.unknown = Object.keys(catalog.lines).filter((id) => !known.has(id)).sort();
  return out;
}

/** Replaces the letters of a cipher (glyph ID → letter) and its words; glyph art, holes and shapes stay. */
export function relabelCipher(
  letters: Record<string, string>,
  words: Record<string, { answer: string; slots: { glyph: string; options: string[] }[] }>,
): (config: MinigameConfig) => MinigameConfig {
  return (config) => {
    if (config.kind !== 'cipher') throw new Error(`relabelCipher on a ${config.kind} minigame`);
    const c: CipherConfig = config;
    return {
      ...c,
      table: c.table.map((g) => {
        const letter = letters[g.id];
        if (!letter) throw new Error(`no letter for glyph ${g.id}`);
        return { ...g, letter };
      }),
      words: c.words.map((w) => {
        const t = words[w.id];
        if (!t) throw new Error(`no localized word ${w.id}`);
        return { ...w, answer: t.answer, slots: t.slots.map((s) => ({ glyph: s.glyph, options: [...s.options] })) };
      }),
    };
  };
}
