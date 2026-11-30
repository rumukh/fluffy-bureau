// Child-facing interface labels. Voiced labels come from C's shared pack (`UI-<key>` lines, in the
// current language); until a key exists there, the built-in text (i18n/ru.ts, i18n/en.ts) is shown
// text-only (no invented narration).
import type { LineView } from '@fluffy/game-core';
import { uiText } from './i18n/index.js';

export interface Label {
  key: string;
  text: string;
  /** Spoken label line, when C's shared pack provides one. */
  line: LineView | null;
}

export type LabelLookup = (key: string, values?: Record<string, string>) => Label;

export function createLabels(sharedLines: Map<string, LineView>): LabelLookup {
  return (key, values) => {
    const line = sharedLines.get(`UI-${key}`) ?? null;
    let text = line?.text ?? uiText(key) ?? key;
    for (const [name, value] of Object.entries(values ?? {}))
      text = text.replaceAll(`{${name}}`, value);
    return { key, text, line };
  };
}
