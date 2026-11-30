// Translates the app's own interface text (apps/game/src/i18n/ru.ts) into English with the local
// model and writes apps/game/src/i18n/en.ts. Interface labels that C voices (`UI-<key>` lines in the
// shared pack) take their English text from content/i18n/en/lines/shared.json, so the text on a
// button and its narration always agree; everything else is translated here.
//
//   node tools/content/i18n/translate-app.ts [--url http://127.0.0.1:8080] [--retranslate] [--keys a,b]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TERMS, UI_TERMS } from '../../../content/i18n/en/terms.ts';
import { TEXT, UI } from '../../../apps/game/src/i18n/ru.ts';
import type { LocaleLine } from '../locale.ts';
import { chatJson } from './llm.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const OUT = join(ROOT, 'apps', 'game', 'src', 'i18n', 'en.ts');
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const URL_BASE = arg('url') ?? 'http://127.0.0.1:8080';
const shared = JSON.parse(readFileSync(join(ROOT, 'content', 'i18n', 'en', 'lines', 'shared.json'), 'utf8')) as Record<string, LocaleLine>;

/** Previous English (kept unless --retranslate), read from the generated module. */
async function previous(): Promise<{ ui: Record<string, string>; text: Record<string, string> }> {
  if (!existsSync(OUT) || process.argv.includes('--retranslate')) return { ui: {}, text: {} };
  const mod = (await import(pathToFileURL(OUT).href)) as { EN_UI: Record<string, string>; EN_TEXT: Record<string, string> };
  // Untranslated values (Russian copied as a stand-in) and keys named by --keys are translated again.
  const redo = new Set((arg('keys') ?? '').split(',').filter(Boolean));
  const keep = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([k, v]) => !redo.has(k) && !/[\u0400-\u04FF]/u.test(v)));
  return { ui: keep(mod.EN_UI), text: keep(mod.EN_TEXT) };
}

const SYSTEM = `You translate the interface of the cosy children's detective game "The Fluffy Bureau of Investigation" (Russian original «Пушистое бюро расследований») into British English (colour, cosy, programme; "Mr", "Dr" without a full stop).
Rules:
- Buttons and labels: short, sentence case, no full stop unless the Russian has one.
- Child-facing text: simple, warm words for an 8-year-old. Text for parents (keys starting with "parent." or "recovery." or "credits."): clear, polite, plain English.
- Keep every {placeholder} exactly, the same number of times; keep emoji, symbols (✔ × · …) and "МБ" becomes "MB".
- A number placeholder may be 1: write counts as "label: {n}" (for example "holes: {holes}"), never "{n} things".
- British spelling: "licence" for the noun ("MIT licence"), "colour", "favourite"; product names keep their own spelling ("SIL Open Font License").
- Use these names and terms exactly:
${TERMS.map((t) => `  ${t.label} → ${t.en}`).join('\n')}
${Object.entries(UI_TERMS).map(([ru, en]) => `  «${ru}» → ${en}`).join('\n')}
  «Стажёр» as a default player name → Trainee
- Answer with JSON {"items":[{"key":"...","en":"..."}]} with one item per key.`;

const placeholders = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join(',');

async function translate(items: { key: string; ru: string }[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < items.length; i += 20) {
    const batch = items.slice(i, i + 20);
    const keys = batch.map((b) => b.key);
    let feedback = '';
    for (let attempt = 1; attempt <= 4; attempt++) {
      const answer = await chatJson<{ items: { key: string; en: string }[] }>({
        url: URL_BASE,
        temperature: 0.2 + 0.1 * attempt,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `Translate:\n${batch.map((b) => `${b.key}: ${b.ru}`).join('\n')}${feedback}` },
        ],
        schema: {
          type: 'object', required: ['items'],
          properties: { items: { type: 'array', minItems: keys.length, maxItems: keys.length, items: { type: 'object', required: ['key', 'en'], properties: { key: { type: 'string', enum: keys }, en: { type: 'string' } } } } },
        },
      });
      const got = new Map(answer.items.map((x) => [x.key, x.en.trim()]));
      const bad = batch.filter((b) => !got.get(b.key) || placeholders(got.get(b.key)!) !== placeholders(b.ru) || /[\u0400-\u04FF]/u.test(got.get(b.key)!));
      // The app joins some texts to others: keep the Russian's leading and trailing spaces.
      for (const b of batch) if (!bad.includes(b)) out[b.key] = `${/^\s*/u.exec(b.ru)![0]}${got.get(b.key)!}${/\s*$/u.exec(b.ru)![0]}`;
      if (!bad.length) break;
      feedback = `\nFix these: ${bad.map((b) => `${b.key} must keep the placeholders [${placeholders(b.ru)}] and contain no Russian`).join('; ')}.`;
      if (attempt === 4) throw new Error(`could not translate ${bad.map((b) => b.key).join(', ')}`);
    }
    console.log(`translated ${Math.min(i + 20, items.length)}/${items.length}`);
  }
  return out;
}

const prev = await previous();
const ui: Record<string, string> = {};
const fromShared: string[] = [];
const todoUi: { key: string; ru: string }[] = [];
for (const [key, ru] of Object.entries(UI)) {
  const line = shared[`UI-${key}`];
  if (line) { ui[key] = line.text; fromShared.push(key); }
  else if (prev.ui[key]) ui[key] = prev.ui[key];
  else todoUi.push({ key, ru });
}
const text: Record<string, string> = {};
const todoText: { key: string; ru: string }[] = [];
for (const [key, ru] of Object.entries(TEXT)) {
  if (prev.text[key]) text[key] = prev.text[key];
  else todoText.push({ key, ru });
}
// Words the app builds sentences from must agree with the voiced labels.
const fixed: Record<string, string> = { 'name.default': 'Trainee', 'app.title': 'The Fluffy Bureau of Investigation', 'app.shortName': 'Fluffy Bureau', 'credits.game.name': 'The Fluffy Bureau of Investigation', 'parent.language.title': 'Язык / Language' };
for (const [key, en] of Object.entries(fixed)) { text[key] = en; const i = todoText.findIndex((t) => t.key === key); if (i >= 0) todoText.splice(i, 1); }
console.log(`UI: ${fromShared.length} from voiced labels, ${todoUi.length} to translate; text: ${todoText.length} to translate`);
Object.assign(ui, await translate(todoUi));
Object.assign(text, await translate(todoText));

const order = <T extends Record<string, string>>(keys: string[], values: T) => Object.fromEntries(keys.map((k) => [k, values[k]!]));
const json = (o: unknown) => JSON.stringify(o, null, 2);
const source = `// Generated by tools/content/i18n/translate-app.ts from ru.ts with a local model. Labels with a voiced
// UI-<key> line reuse its English text from content/i18n/en/lines/shared.json. Edit through the tool.
import type { TEXT, UI } from './ru.js';

export const EN_UI: Record<keyof typeof UI, string> = ${json(order(Object.keys(UI), ui))};

export const EN_TEXT: Record<keyof typeof TEXT, string> = ${json(order(Object.keys(TEXT), text))};
`;
writeFileSync(OUT, await format(source, { ...(await resolveConfig(OUT)), filepath: OUT }));
console.log(`wrote ${OUT}`);
