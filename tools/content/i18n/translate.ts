// Translates authored lines with a local model behind an OpenAI-compatible endpoint (llama.cpp
// `llama-server`). Lines go in story order, one scene at a time, with the scene's earlier lines
// (already translated) and the next lines as context. Every answer is checked like the compiler
// checks the packs (≤10 words per sentence, ≤3 sentences, {имя} kept, term base used, cipher
// letters, spoken forms for digits); failing lines go back to the model with the problem.
//
//   node tools/content/i18n/translate.ts                      translate missing or stale lines
//   node tools/content/i18n/translate.ts --source case01      one source module only
//   node tools/content/i18n/translate.ts --review             editor pass over translated lines
//   node tools/content/i18n/translate.ts --ids C1-1-01,C1-1-02 --retranslate
//   node tools/content/i18n/translate.ts --check              report problems, change nothing
//   node tools/content/i18n/translate.ts --audit              a verdict on every line -> content/i18n/en/audit.json;
//     then --ids-file content/i18n/en/audit.json --feedback-file content/i18n/en/audit.json --retranslate
//
// Options: --url (default http://127.0.0.1:8080), --batch N (lines per request, default 14),
// --feedback "ID=note;ID=note" (extra instructions for those lines, with --retranslate).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cozySource, production, sharedSource, stage1 } from '../../../content/index.ts';
import { CIPHER_LETTERS } from '../../../content/i18n/en/cipher.ts';
import { TERMS, UI_TERMS, termsIn } from '../../../content/i18n/en/terms.ts';
import { NAME_PLACEHOLDER, type Step } from '../../../packages/content/src/schema.ts';
import { MAX_SENTENCES, MAX_WORDS, variantRefs } from '../compile.ts';
import { cozyRefs } from '../cozy.ts';
import type { AuthoredLine, CaseSource } from '../dsl.ts';
import type { LocaleLine } from '../locale.ts';
import { sentences, tokenize } from '../text.ts';
import { chatJson, type ChatMessage } from './llm.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const LINES_DIR = join(ROOT, 'content', 'i18n', 'en', 'lines');
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(`--${name}`);
const URL_BASE = arg('url') ?? 'http://127.0.0.1:8080';
const BATCH = Number(arg('batch') ?? 14);
const onlySource = arg('source');
const onlyIds = new Set([...(arg('ids') ?? '').split(','), ...(arg('ids-file') ? Object.keys(JSON.parse(readFileSync(arg('ids-file')!, 'utf8')) as object) : [])].filter(Boolean));
const feedback = new Map((arg('feedback') ?? '').split(';').filter(Boolean).map((x) => x.split('=') as [string, string]));
// Notes per line from a file ({"ID": "note"}), e.g. the report of --audit.
if (arg('feedback-file')) for (const [id, note] of Object.entries(JSON.parse(readFileSync(arg('feedback-file')!, 'utf8')) as Record<string, string>)) feedback.set(id, note);

// ---------------------------------------------------------------- units in story order

interface Unit extends AuthoredLine {
  source: string;
  /** Where the line first appears (pack and scene). */
  group: string;
  /** Lines with the same key may share one request (same pack; scenes and systems apart). */
  key: string;
  order: number;
}

const released: CaseSource[] = [...stage1, ...production];
const SOURCES: { id: string; lines: AuthoredLine[] }[] = [
  { id: 'shared', lines: sharedSource.lines },
  ...released.map((c) => ({ id: c.id, lines: c.lines })),
  { id: 'cozy', lines: cozySource.lines },
];
const sourceOf = new Map<string, string>();
for (const s of SOURCES) for (const l of s.lines) sourceOf.set(l.id, s.id);
const lineById = new Map(SOURCES.flatMap((s) => s.lines.map((l) => [l.id, l] as const)));

/** First appearance of each line in the released story flow: group (pack/scene), batch key and order. */
function storyOrder(): Map<string, { group: string; key: string; order: number }> {
  const seen = new Map<string, { group: string; key: string; order: number }>();
  let n = 0;
  const add = (id: string | null | undefined, group: string, key: string) => { if (id && !seen.has(id)) seen.set(id, { group, key, order: n++ }); };
  const allRewards = [...sharedSource.rewards, ...released.flatMap((c) => c.rewards ?? []), ...cozySource.rewards];
  const allSkills = [...sharedSource.skills, ...released.flatMap((c) => c.skills ?? [])];
  for (const c of released) for (const v of c.variants) {
    for (const scene of v.scenes) {
      const group = `${v.pack} / scene ${scene.id} «${scene.title}»`;
      const key = `${v.pack}|scenes`;
      const walk = (steps: Step[]) => {
        for (const s of steps) {
          if (s.t === 'line') add(s.line, group, key);
          else if (s.t === 'menu') { add(s.prompt, group, key); s.options.forEach((o) => add(o.label, `${group} (answer options)`, key)); }
          else if (s.t === 'skill') { add(allSkills.find((k) => k.id === s.skill)?.title, group, key); walk(s.first); walk(s.known); }
          else if (s.t === 'if') { walk(s.then); walk(s.else); }
          else if (s.t === 'cutscene') {
            const doc = v.cutscenes.find((x) => x.id === s.cutscene)?.document;
            for (const m of JSON.stringify(doc ?? {}).matchAll(/"line":"([^"]+)"/g)) add(m[1], `${group} (cutscene)`, key);
          }
        }
      };
      walk(scene.steps);
    }
    for (const id of variantRefs(v, (r) => allRewards.find((x) => x.id === r)?.label, (k) => allSkills.find((x) => x.id === k)?.title)) {
      const kind = lineById.get(id)?.kind ?? 'label';
      const what = kind === 'label' ? 'notebook, minigame and reward labels' : kind === 'hint' ? 'hints' : kind === 'notebook' ? 'notebook help' : `${kind} lines`;
      add(id, `${v.pack} / ${what}`, `${v.pack}|system`);
    }
  }
  for (const id of cozyRefs(cozySource.cozy, allRewards)) add(id, 'cozy day', 'cozy');
  return seen;
}

function units(): Unit[] {
  const order = storyOrder();
  const out: Unit[] = [];
  let shared = 0;
  for (const s of SOURCES) for (const l of s.lines) {
    if (s.id === 'shared') {
      const prefix = l.id.split(/[.-]/).slice(0, 2).join('-');
      out.push({ ...l, source: s.id, group: `shared / ${prefix}`, key: `shared|${prefix.split('-')[0]}`, order: -100_000 + shared++ });
      continue;
    }
    const at = order.get(l.id);
    if (!at) continue; // used only by unreleased (preview) cases
    out.push({ ...l, source: s.id, group: at.group, key: at.key, order: at.order });
  }
  return out.sort((a, b) => a.order - b.order);
}

// ---------------------------------------------------------------- catalog files

const files = new Map<string, Record<string, LocaleLine>>();
const fileOf = (source: string) => {
  if (!files.has(source)) {
    const path = join(LINES_DIR, `${source}.json`);
    files.set(source, existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as Record<string, LocaleLine> : {});
  }
  return files.get(source)!;
};
function save(source: string, all: Unit[]): void {
  const data = fileOf(source);
  const ordered: Record<string, LocaleLine> = {};
  for (const u of all) if (u.source === source && data[u.id]) ordered[u.id] = data[u.id]!;
  for (const [id, v] of Object.entries(data)) if (!(id in ordered)) ordered[id] = v;
  files.set(source, ordered);
  writeFileSync(join(LINES_DIR, `${source}.json`), `${JSON.stringify(ordered, null, 1)}\n`);
}

// ---------------------------------------------------------------- prompts

const SYNOPSIS: Record<string, string> = {
  shared: 'Interface labels, character names, skills, rewards and tutorials shared by the whole game.',
  prologue: '«Первый день стажёра» (The Trainee’s First Day): the player joins the Bureau and learns the tools on a mini-case: where are Dr Watsony’s glasses?',
  case01: '«Пирог, которого не было» (The Pie That Wasn’t There): Mayor Pudding’s blueberry pie vanished from a bench. Solution: Spud the mole took the mayor’s box by mistake (his box of seedlings looked the same) — it is in Spud’s shed.',
  'stage2-common': 'Lines shared by cases 2–4 (hints, cocoa, notebook help, tea).',
  case02: '«Письма, которые улетели» (The Letters That Flew Away): letters vanished. Solution: Stella the magpie hid them in her nest to save them from the rain. Mechanic: the button code (each button stands for a letter).',
  case03: '«Тень в Медовом маяке» (A Shadow in the Honey Lighthouse): a mysterious shadow at night. Solution: Fluffkin the owlet was practising light signals at the top of the lighthouse.',
  case04: '«Варенье из глубокого погреба» (Jam from the Deep Cellar): jars of jam disappeared. Solution: Sherlock Tails himself was keeping a secret stash in the Bureau pantry. Family mode “Dream Keeper”; finale: a big tea party where everything is shared fairly.',
  cozy: '«Уютный денёк» (Cosy Day): a relaxed day at the Bureau — the shop (hats, scarf patterns, decorations bought with buttons and kindness hearts), tea with friends who tell short stories, new ranks.',
};

const VOICES = `narrator: calm, warm storyteller; reads labels, facts and cards
khvosts = Sherlock Tails: elderly, kind, unhurried badger grandpa, wise; catchphrase "Elementary, little fluff!"; blows soap bubbles when thinking
watsony = Dr Watsony: caring, smiling hedgehog lady, a bit forgetful ("Noted! …I think")
pudding = Mayor Pudding: fussy, loud, dramatic, good-natured hamster; cheeks full of seeds
tyopa = Toasty: gentle, sensitive raccoon soap-maker; gets upset easily, cheers up quickly
fitilyok = Flicker: quick, bright firefly magician
kartofan = Spud: slow-speaking, absent-minded, shy mole gardener
stella = Stella: fast-talking, honest magpie postwoman
mouse = Rustle: tiny, timid mouse
damka = Bev: businesslike, warm beaver engineer who keeps the Honey Lighthouse
pukhlik = Fluffkin: quiet, shy owlet, night-shift trainee with a secret
all = everyone together`;

const SYSTEM = `You are a professional children's-book translator. You localise the cosy Russian detective game «Пушистое бюро расследований» — in English "The Fluffy Bureau of Investigation" — into British English for children aged 8–9. Children read each line while a voice actor reads it aloud.

Rules:
1. Natural, warm, simple British English (colour, cosy, favourite, practise as a verb, realise; "Mr", "Dr" without a full stop). Gentle humour. Short, common words a child knows. Use natural spoken contractions (it's, let's, don't, I'll, we've) the way people really talk.
2. HARD LIMITS: every sentence has at most ${MAX_WORDS} words; a dialogue line has at most ${MAX_SENTENCES} sentences. Split long sentences instead of cramming. Numbers count as words.
3. Copy the placeholder ${NAME_PLACEHOLDER} exactly wherever the source has it (the game replaces it with the player's name). Never add it where the source has none, never write {name}.
4. Never call the player "he" or "she"; talk to the player as "you".
5. Use the term base below exactly: when the Russian uses a term, the English must use its rendering. In running text, capitalise only names of characters, places and the game's tools (Notebook, Courage Lamp, Shell Phone); ordinary objects stay lowercase ("a magnifying glass").
6. Keep every story fact and clue detail exactly: colours, numbers, times, objects, who, where, what. The puzzles depend on them. Do not add or drop information. Keep the logic of the sentence ("Трудно — позвони" means "If it's hard, call", not "It is hard. Call").
7. Recreate puns, rhymes and jokes in English instead of translating them word for word.
8. Lines of kind "label" are buttons, captions, card titles and answer options: short, sentence case, no full stop unless the Russian has one, keep "?" in questions.
9. Put text in “double curly quotes” only where the Russian has «quotes». Keep emoji and the … character.
10. Whenever the English contains digits, times or symbols, also give "tts": exactly how a narrator says the line aloud, with numbers in words (8:00 → "eight o'clock", 9:30 → "half past nine", 180 → "one hundred and eighty"). Otherwise leave "tts" out.
11. Write each character in their own voice:
${VOICES}

Term base (Russian → English; use exactly):
${TERMS.map((t) => `- ${t.label} → ${t.en}${t.note ? ` (${t.note})` : ''}`).join('\n')}

Fixed interface wording (Russian → English):
${Object.entries(UI_TERMS).map(([ru, en]) => `- «${ru}» → ${en}`).join('\n')}`;

// Case 2 button code: the English letters of each button and the hidden words.
const RU_GLYPH_LETTER: Record<string, string> = {
  Г: 'g', Н: 'n', Е: 'e', З: 'z', Д: 'd', О: 'o', Ж: 'j', Ь: 'soft', У: 'u', Б: 'b', А: 'a', Р: 'r', М: 'm', Л: 'l', В: 'v', К: 'k',
};
const CIPHER_NOTE = `Button code (case 2): every button stands for a letter. In English the buttons stand for these Latin letters (Russian letter → English letter): ${Object.entries(RU_GLYPH_LETTER).map(([ru, g]) => `${ru}→${CIPHER_LETTERS[g]}`).join(', ')}. The hidden words become English words: ГНЕЗДО → NEST, ДОЖДЬ → RAIN, ДУБ → OAK (write them in capitals like the Russian). When a line names a button's letter, use the English letter.`;

interface Answer { id: string; en: string; tts?: string }

async function ask(messages: ChatMessage[], ids: string[], temperature: number): Promise<Answer[]> {
  const schema = {
    type: 'object',
    properties: {
      lines: {
        type: 'array', minItems: ids.length, maxItems: ids.length,
        items: { type: 'object', properties: { id: { type: 'string', enum: ids }, en: { type: 'string' }, tts: { type: 'string' } }, required: ['id', 'en'] },
      },
    },
    required: ['lines'],
  };
  const parsed = await chatJson<{ lines: Answer[] }>({
    url: URL_BASE, messages, temperature, schema,
    validate: (answer) => {
      const got = new Set(answer.lines.filter((a) => a.en?.trim()).map((a) => a.id));
      if (ids.some((id) => !got.has(id))) throw new Error('answer misses lines');
    },
  });
  const got = new Map(parsed.lines.map((a) => [a.id, a]));
  return ids.map((id) => {
    const a = got.get(id)!;
    const tts = a.tts?.trim();
    return { id, en: a.en.trim(), ...(tts && tts !== a.en.trim() ? { tts } : {}) };
  });
}

const describe = (u: AuthoredLine) => `${u.id} [${u.speaker}; ${u.kind}; ${u.delivery}${u.note ? `; note: ${u.note}` : ''}]: ${u.text}${u.tts ? `   (Russian spoken form: ${u.tts})` : ''}`;

function contextLines(all: Unit[], batch: Unit[]): { before: string[]; after: string[] } {
  const first = all.indexOf(batch[0]!);
  const last = all.indexOf(batch[batch.length - 1]!);
  const sameKey = (u: Unit) => u.key === batch[0]!.key;
  const before = all.slice(Math.max(0, first - 8), first).filter(sameKey).map((u) => {
    const t = fileOf(u.source)[u.id];
    return `${u.id} [${u.speaker}]: ${u.text}${t ? `  →  ${t.text}` : ''}`;
  });
  const after = all.slice(last + 1, last + 5).filter(sameKey).map((u) => `${u.id} [${u.speaker}]: ${u.text}`);
  return { before, after };
}

function translatePrompt(all: Unit[], batch: Unit[]): string {
  const { before, after } = contextLines(all, batch);
  const source = batch[0]!.source;
  const notes = batch.filter((u) => feedback.has(u.id)).map((u) => `- ${u.id}: ${feedback.get(u.id)}`);
  const groups = [...new Set(batch.map((u) => u.group))];
  return [
    `Story: ${SYNOPSIS[source] ?? ''}`,
    `Where these lines are: ${groups.join('; ')}`,
    ...(source === 'case02' || batch.some((u) => /C2-/.test(u.id)) ? [CIPHER_NOTE] : []),
    ...(before.length ? ['Earlier lines (Russian → English already chosen):', ...before] : []),
    'Translate these lines:',
    ...batch.map((u) => (groups.length > 1 ? `(${u.group}) ` : '') + describe(u)),
    ...(after.length ? ['Next lines (context only, do not translate):', ...after] : []),
    ...(notes.length ? ['Notes from the editor for these lines:', ...notes] : []),
    'Answer as JSON: {"lines":[{"id":"...","en":"...","tts":"..."}]} with one entry for every line to translate.',
  ].join('\n');
}

// ---------------------------------------------------------------- checks

const CYRILLIC = /[\u0400-\u04FF]/u;
const count = (text: string, part: string) => text.split(part).length - 1;
const bare = (s: string) => s.toLowerCase().replace(/[.!?…:,;«»“”"']/g, '').replace(/\s+/g, ' ').trim();

function problems(u: AuthoredLine, a: { en: string; tts?: string }): string[] {
  const out: string[] = [];
  const text = a.en;
  if (CYRILLIC.test(text.replaceAll(NAME_PLACEHOLDER, '')) || CYRILLIC.test(a.tts ?? '')) out.push('contains Russian letters; translate everything');
  if (count(text, NAME_PLACEHOLDER) !== count(u.text, NAME_PLACEHOLDER)) out.push(`must contain ${NAME_PLACEHOLDER} exactly ${count(u.text, NAME_PLACEHOLDER)} time(s)`);
  if (text.split(NAME_PLACEHOLDER).some((part) => /[{}]/.test(part))) out.push('has a placeholder other than {имя}');
  const ss = sentences(text);
  if (ss.length === 0) out.push('is empty');
  for (const s of ss) { const n = tokenize(s).length; if (n > MAX_WORDS) out.push(`sentence "${s}" has ${n} words; at most ${MAX_WORDS} — shorten or split it`); }
  if (['dialogue', 'hint', 'notebook', 'comfort'].includes(u.kind) && ss.length > MAX_SENTENCES) out.push(`has ${ss.length} sentences; at most ${MAX_SENTENCES}`);
  const lower = text.toLowerCase();
  for (const term of termsIn(u.text)) if (!term.check.some((c) => lower.includes(c))) out.push(`must use the term "${term.en}"`);
  const fixed = UI_TERMS[u.text.replace(/[.!…]+$/u, '').trim()];
  if (fixed && bare(fixed) !== bare(text)) out.push(`must be exactly "${fixed}"`);
  if (/\d/.test(text) && !a.tts) out.push('has digits: give "tts" with the numbers in words');
  if (a.tts && /\d/.test(a.tts)) out.push('"tts" must spell numbers in words');
  const glyph = /—\s*([А-ЯЁ])\.?$/u.exec(u.text)?.[1];
  if (glyph && RU_GLYPH_LETTER[glyph]) {
    const want = CIPHER_LETTERS[RU_GLYPH_LETTER[glyph]!]!;
    if (!new RegExp(`\\b${want}\\b[.!]?$`).test(text)) out.push(`must end with the English letter ${want} (Russian ${glyph})`);
  }
  for (const [ru, word] of [['ГНЕЗДО', 'NEST'], ['ДОЖДЬ', 'RAIN'], ['ДУБ', 'OAK']] as const) if (u.text.includes(ru) && !text.includes(word)) out.push(`must contain the code word ${word} in capitals`);
  if (text.length > Math.max(48, u.text.length * 2.2)) out.push('is much longer than the Russian; make it shorter');
  return out;
}

// ---------------------------------------------------------------- main

async function translateBatch(all: Unit[], batch: Unit[], temperature = 0.3): Promise<void> {
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: translatePrompt(all, batch) }];
  let answers = await ask(messages, batch.map((u) => u.id), temperature);
  for (let round = 1; round <= 3; round++) {
    const bad = answers.map((a, i) => ({ a, u: batch[i]!, p: problems(batch[i]!, a) })).filter((x) => x.p.length);
    if (!bad.length) break;
    const fixPrompt = [
      'Some translations break the rules. Fix only these lines and keep their meaning:',
      ...bad.map(({ a, u, p }) => `${describe(u)}\n  current English: ${a.en}${a.tts ? `\n  current tts: ${a.tts}` : ''}\n  problems: ${p.join('; ')}`),
      'Answer as JSON: {"lines":[{"id":"...","en":"...","tts":"..."}]} for these lines only.',
    ].join('\n');
    const fixed = await ask([...messages, { role: 'assistant', content: JSON.stringify({ lines: answers }) }, { role: 'user', content: fixPrompt }], bad.map((x) => x.u.id), 0.4 + 0.1 * round);
    answers = answers.map((a) => fixed.find((f) => f.id === a.id) ?? a);
  }
  for (const [i, a] of answers.entries()) {
    const u = batch[i]!;
    const left = problems(u, a);
    if (left.length) console.warn(`  ! ${u.id}: ${left.join('; ')}  «${a.en}»`);
    fileOf(u.source)[u.id] = { rev: u.rev, text: a.en, ...(a.tts ? { tts: a.tts } : {}) };
  }
}

async function reviewBatch(all: Unit[], batch: Unit[]): Promise<number> {
  const listed = batch.map((u) => { const t = fileOf(u.source)[u.id]!; return `${describe(u)}\n  English: ${t.text}${t.tts ? `\n  tts: ${t.tts}` : ''}`; });
  const prompt = [
    `Story: ${SYNOPSIS[batch[0]!.source] ?? ''}`,
    `Where these lines are: ${[...new Set(batch.map((u) => u.group))].join('; ')}`,
    ...(batch.some((u) => /C2-/.test(u.id)) ? [CIPHER_NOTE] : []),
    'You are the editor. Check each English line against the Russian: meaning, every clue detail, the character’s voice, natural child-friendly British English, the rules and the term base.',
    'Return the lines that need a better translation, with the improved text. Return {"lines":[]} when every line is good. Do not change lines that are already good.',
    ...listed,
  ].join('\n');
  const ids = batch.map((u) => u.id);
  // The schema needs a fixed count, so the editor answers for every line and repeats good ones unchanged.
  const answers = await ask([{ role: 'system', content: SYSTEM }, { role: 'user', content: `${prompt}\nAnswer for every line: {"lines":[{"id":"...","en":"...","tts":"..."}]}; repeat a good line unchanged.` }], ids, 0.2);
  let changed = 0;
  for (const a of answers) {
    const u = batch.find((x) => x.id === a.id)!;
    const current = fileOf(u.source)[u.id]!;
    if (a.en === current.text && (a.tts ?? undefined) === (current.tts ?? undefined)) continue;
    if (problems(u, a).length) continue; // keep the checked version
    fileOf(u.source)[u.id] = { rev: u.rev, text: a.en, ...(a.tts ? { tts: a.tts } : {}) };
    console.log(`  ~ ${u.id}: «${current.text}» → «${a.en}»`);
    changed++;
  }
  return changed;
}

interface Verdict { id: string; ok: boolean; problem: string }

/** Asks for a verdict on every line (unlike the editor pass, which may leave a bad line alone). */
async function auditBatch(batch: Unit[]): Promise<Verdict[]> {
  const listed = batch.map((u) => { const t = fileOf(u.source)[u.id]!; return `${describe(u)}\n  English: ${t.text}`; });
  const ids = batch.map((u) => u.id);
  const prompt = [
    `Story: ${SYNOPSIS[batch[0]!.source] ?? ''}`,
    `Where these lines are: ${[...new Set(batch.map((u) => u.group))].join('; ')}`,
    ...(batch.some((u) => /C2-/.test(u.id)) ? [CIPHER_NOTE] : []),
    'Check every English line against its Russian original. Mark "ok": false only for a real error: a different meaning, a wrong or lost detail that matters for the mystery, the wrong person or point of view, something an 8-year-old would misunderstand, or English that sounds wrong. Style preferences and the fixed names and terms are not errors.',
    'For each line answer {"id","ok","problem"}: "problem" says in one sentence what is wrong and what the Russian means (empty when ok).',
    ...listed,
  ].join('\n');
  const schema = {
    type: 'object', required: ['lines'],
    properties: { lines: { type: 'array', minItems: ids.length, maxItems: ids.length, items: { type: 'object', required: ['id', 'ok', 'problem'], properties: { id: { type: 'string', enum: ids }, ok: { type: 'boolean' }, problem: { type: 'string' } } } } },
  };
  const answer = await chatJson<{ lines: Verdict[] }>({
    url: URL_BASE, temperature: 0.1, schema,
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
    validate: (a) => { if (new Set(a.lines.map((v) => v.id)).size !== ids.length) throw new Error('answer misses lines'); },
  });
  return answer.lines.filter((v) => !v.ok && v.problem.trim());
}

function batches(list: Unit[]): Unit[][] {
  const out: Unit[][] = [];
  for (const u of list) {
    const cur = out[out.length - 1];
    if (cur && cur.length < BATCH && cur[0]!.key === u.key && cur[0]!.source === u.source) cur.push(u);
    else out.push([u]);
  }
  return out;
}

async function main(): Promise<void> {
  const all = units();
  const scope = all.filter((u) => (!onlySource || u.source === onlySource) && (!onlyIds.size || onlyIds.has(u.id)));
  if (flag('check')) {
    let bad = 0;
    for (const u of scope) {
      const t = fileOf(u.source)[u.id];
      const p = !t ? ['missing'] : t.rev !== u.rev ? [`stale (rev ${t.rev}, source rev ${u.rev})`] : problems(u, { en: t.text, ...(t.tts ? { tts: t.tts } : {}) });
      if (p.length) { bad++; console.log(`${u.id}: ${p.join('; ')}${t ? `  «${t.text}»` : ''}`); }
    }
    console.log(`${scope.length} lines checked, ${bad} with problems`);
    process.exit(bad ? 1 : 0);
  }
  if (flag('audit')) {
    // Verdicts only; nothing changes. Fix with: --ids-file <report> --retranslate --feedback-file <report>
    const out = arg('audit-out') ?? join(ROOT, 'content', 'i18n', 'en', 'audit.json');
    const report: Record<string, string> = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) as Record<string, string> : {};
    const list = batches(scope.filter((u) => fileOf(u.source)[u.id]));
    for (const [i, b] of list.entries()) {
      console.log(`[audit ${i + 1}/${list.length}] ${b[0]!.group} (${b.length})`);
      for (const u of b) delete report[u.id];
      try {
        for (const v of await auditBatch(b)) {
          report[v.id] = v.problem.trim();
          console.log(`  ? ${v.id}: ${v.problem.trim()}  «${fileOf(b[0]!.source)[v.id]!.text}»`);
        }
      } catch (error) {
        console.warn(`  ! audit skipped: ${error instanceof Error ? error.message : String(error)}`);
      }
      writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
    }
    console.log(`${Object.keys(report).length} lines flagged -> ${out}`);
    return;
  }
  if (flag('review')) {
    const todo = scope.filter((u) => fileOf(u.source)[u.id]);
    let changed = 0;
    const list = batches(todo);
    let failed = 0;
    for (const [i, b] of list.entries()) {
      console.log(`[review ${i + 1}/${list.length}] ${b[0]!.group} (${b.length})`);
      try {
        changed += await reviewBatch(all, b);
      } catch (error) {
        failed++;
        console.warn(`  ! review skipped: ${error instanceof Error ? error.message : String(error)} (${b.map((u) => u.id).join(',')})`);
      }
      save(b[0]!.source, all);
    }
    console.log(`review changed ${changed} lines${failed ? `; ${failed} batches failed — rerun them with --ids` : ''}`);
    return;
  }
  const todo = scope.filter((u) => { const t = fileOf(u.source)[u.id]; return flag('retranslate') || !t || t.rev !== u.rev; });
  const list = batches(todo);
  console.log(`${todo.length} lines to translate in ${list.length} requests`);
  const started = Date.now();
  let failed = 0;
  for (const [i, b] of list.entries()) {
    const eta = i ? Math.round(((Date.now() - started) / i) * (list.length - i) / 60000) : '?';
    console.log(`[${i + 1}/${list.length}, ~${eta} min left] ${b[0]!.group} (${b.length})`);
    try {
      await translateBatch(all, b);
    } catch (error) {
      // Untranslated lines stay missing; the next run picks them up.
      failed++;
      console.warn(`  ! batch skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
    save(b[0]!.source, all);
  }
  console.log(failed ? `done; ${failed} batches failed — run again to finish them` : 'done');
  if (failed) process.exitCode = 1;
}

await main();
