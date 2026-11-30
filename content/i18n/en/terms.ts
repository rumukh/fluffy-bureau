// English term base: fixed renderings of names, places, mechanics and glossary words. The
// translation tool (tools/content/i18n/translate.ts) gives these to the local model and checks that
// every line using a Russian term also uses its English rendering. Names were chosen from options
// the local model proposed (docs/content/i18n/EN.md).

export interface Term {
  /** Matches the Russian term in lowercase text with «ё» folded to «е». */
  ru: RegExp;
  /** The Russian term as written. */
  label: string;
  /** English rendering the translation must use. */
  en: string;
  /** Lowercase English fragments, any of which proves the term is used. */
  check: string[];
  note?: string;
}

const t = (ru: RegExp, label: string, en: string, check: string[], note?: string): Term => ({ ru, label, en, check, ...(note ? { note } : {}) });

export const TERMS: Term[] = [
  // characters
  t(/хвостс/u, 'Шерлок Хвостс, Хвостс', 'Sherlock Tails', ['tails', 'sherlock'], 'badger, head of the Bureau, kind old grandpa; short form "Tails"'),
  t(/ватсон/u, 'Доктор Ватсони, Ватсони', 'Dr Watsony', ['watsony'], 'hedgehog lady, the Bureau’s note-taker; short form "Watsony"'),
  t(/(?<!\p{L})пудинг/u, 'мэр Пудинг', 'Mayor Pudding', ['pudding'], 'hamster mayor; short form "Pudding"'),
  t(/(?<!\p{L})теп(?:а|ы|е|у|ой|ин\p{L}*)(?!\p{L})/u, 'Тёпа', 'Toasty', ['toasty'], 'raccoon soap-maker'),
  t(/фитил(?:ек|ьк)/u, 'Фитилёк', 'Flicker', ['flicker'], 'firefly magician'),
  t(/картофан/u, 'Картофан', 'Spud', ['spud'], 'mole gardener'),
  t(/(?<!\p{L})стелл(?:а|ы|е|у|ой)(?!\p{L})/u, 'Стелла', 'Stella', ['stella'], 'magpie postwoman'),
  t(/шуршик/u, 'Шуршик, Шуршики', 'Rustle', ['rustle'], 'little mouse; «Шуршики» = the Rustles, his family'),
  t(/(?<!\p{L})дамк(?:а|и|е|у|ой)(?!\p{L})/u, 'Дамка', 'Bev', ['bev'], 'beaver, Honey Lighthouse keeper and engineer'),
  t(/пухлик/u, 'Пухлик', 'Fluffkin', ['fluffkin'], 'shy night-shift trainee owlet'),
  t(/пушинк/u, 'пушинка', 'little fluff', ['fluff'], 'how the grown-ups affectionately call the player'),
  // places
  t(/пушист\p{L}* бюро/u, 'Пушистое бюро', 'the Fluffy Bureau', ['fluffy bureau'], 'the detective agency’s full name'),
  t(/пушистин/u, 'Пушистино', 'Fluffington', ['fluffington'], 'the town'),
  t(/(?<!\p{L})контор/u, 'Контора', 'the Bureau', ['bureau'], 'the detectives’ cosy office, also the organisation'),
  t(/(?<!\p{L})бюро(?!\p{L})/u, 'Бюро', 'the Bureau', ['bureau']),
  t(/(?<!\p{L})пирогов(?:ая|ой|ую)(?!\p{L})/u, 'Пироговая улица', 'Pie Street', ['pie street']),
  t(/(?<!\p{L})парков(?:ая|ой|ую)(?!\p{L})/u, 'Парковая улица', 'Park Street', ['park street']),
  t(/медов\p{L}* маяк/u, 'Медовый маяк', 'Honey Lighthouse', ['lighthouse']),
  t(/стар\p{L}* дуб/u, 'Старый Дуб', 'the Old Oak', ['old oak']),
  t(/сер\p{L}* тен/u, 'Серая Тень', 'the Grey Shadow', ['grey shadow']),
  // mechanics and interface
  t(/блокнот/u, 'Блокнот', 'Notebook', ['notebook']),
  t(/(?<!\p{L})клуб(?:ок|ка|ку|ком|ке|ки|ков|кам|ками|ках|оч)/u, 'клубок, клубки', 'yarn ball', ['yarn'], 'magic ball of yarn that gives a hint; three per case'),
  t(/ракушк/u, 'Телефон-ракушка, ракушка', 'Shell Phone', ['shell']),
  t(/ламп\p{L}* смелости/u, 'Лампа смелости', 'Courage Lamp', ['lamp']),
  t(/пуговк|пуговиц/u, 'пуговки, пуговицы', 'buttons', ['button']),
  t(/сердечк/u, 'сердечки доброты', 'kindness hearts', ['heart']),
  t(/словарик/u, 'Словарик', 'Detective Dictionary', ['dictionary']),
  t(/энциклопеди/u, 'Энциклопедия', 'Encyclopedia', ['encyclopedia']),
  t(/уютн\p{L}* ден[её]?[кь]/u, 'Уютный денёк', 'Cosy Day', ['cosy day']),
  t(/стаж[её]р/u, 'стажёр', 'trainee', ['trainee'], 'the player’s first rank; never "intern"'),
  t(/помощник\p{L}* сыщика/u, 'Помощник сыщика', 'Detective’s Assistant', ['assistant']),
  t(/младш\p{L}* детектив/u, 'Младший детектив', 'Junior Detective', ['junior detective']),
  t(/магистр\p{L}* лапы/u, 'Магистр Лапы', 'Master of the Paw', ['master of the paw']),
  t(/значок-лапк/u, 'значок-лапка', 'paw badge', ['badge']),
  t(/шифр\p{L}* на пуговицах/u, 'Шифр на пуговицах', 'Button Code', ['button code']),
  t(/хранител\p{L}* снов/u, 'Хранитель снов', 'Dream Keeper', ['dream keeper']),
  // glossary words: each must recur on every route (tools/content/flow.ts GLOSSARY-REPEAT)
  t(/(?<!\p{L})улик/u, 'улика', 'clue', ['clue'], 'glossary word; never "evidence"'),
  t(/свидетел/u, 'свидетель', 'witness', ['witness'], 'glossary word'),
  t(/(?<!\p{L})верси[яиюей]/u, 'версия', 'theory', ['theory', 'theories'], 'glossary word: the detective’s idea of what happened; never "version"'),
  t(/алиби/u, 'алиби', 'alibi', ['alibi'], 'glossary word'),
  t(/(?<!\p{L})мотив/u, 'мотив', 'motive', ['motive'], 'glossary word'),
  t(/дедукци/u, 'дедукция', 'deduction', ['deduction'], 'glossary word'),
  t(/подозреваем/u, 'подозреваемый', 'suspect', ['suspect'], 'glossary word (noun)'),
];

/** Fixed wording for interface labels and mechanic names the whole game shares. */
export const UI_TERMS: Record<string, string> = {
  'Приглашу на разговор': 'Invite for a talk',
  'Сказать догадку': 'Tell my guess',
  'Помоги заполнить': 'Help me fill it in',
  'Точно да': 'Definitely yes',
  'Точно нет': 'Definitely not',
  'Пока не знаю': 'Not sure yet',
  'Чашка какао': 'Cup of Cocoa',
  'Кто наследил?': 'Who Left Tracks?',
  'Лента времени': 'Timeline',
  'Пары запахов': 'Scent Pairs',
  'Пекарь': 'Baker',
  'Почтальон': 'Postman',
  'Услышь разницу': 'Hear the Difference',
  'Тайные заметки': 'Secret Notes',
  'Азбука огоньков': 'Light Signals',
  'Прочитай мигание': 'Read the Blinks',
  'Раздели поровну': 'Share It Fairly',
  'Чья тележка?': 'Whose Cart?',
  'Лупа': 'Magnifying Glass',
};

/** Terms a Russian line uses (lowercase, «ё» folded). */
export function termsIn(ru: string): Term[] {
  const text = ru.toLowerCase().replaceAll('ё', 'е');
  return TERMS.filter((term) => term.ru.test(text));
}
