// Interface language. The locale is chosen once per page load (device setting, `?lang=`, or the
// browser language on a new device); switching reloads the app so that content packs, voices and
// labels always agree.
import type { Locale } from '@fluffy/content';
import { DEFAULT_NAME } from '@fluffy/game-core';
import { EN_TEXT, EN_UI } from './en.js';
import { TEXT, UI, type TextKey, type UiKey } from './ru.js';

export type { Locale, TextKey, UiKey };

export const LOCALES: readonly Locale[] = ['ru', 'en'];
export const LANG_TAG: Record<Locale, string> = { ru: 'ru', en: 'en-GB' };
/** Each language named in that language, so its speakers can find it. */
export const NATIVE_NAME: Record<Locale, string> = { ru: 'Русский', en: 'English' };

const CATALOGS: Record<Locale, { ui: Record<UiKey, string>; text: Record<TextKey, string> }> = {
  ru: { ui: UI, text: TEXT },
  en: { ui: EN_UI, text: EN_TEXT },
};

let current: Locale = 'ru';

export function setLocale(locale: Locale): void {
  current = locale;
  document.documentElement.lang = LANG_TAG[locale];
}

export function locale(): Locale {
  return current;
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

/** App-only text in the current language, with `{name}` placeholders filled (the key if unknown). */
export function msg(key: TextKey, values: Record<string, string | number> = {}): string {
  let text: string = CATALOGS[current].text[key] ?? key;
  for (const [name, value] of Object.entries(values))
    text = text.replaceAll(`{${name}}`, String(value));
  return text;
}

/** Built-in text of an interface label (used when the shared pack has no voiced `UI-<key>` line). */
export function uiText(key: string): string | undefined {
  return (CATALOGS[current].ui as Record<string, string>)[key];
}

/** A player's name as shown: the default name (DEFAULT_NAME) in the interface language. */
export function displayName(name: string): string {
  return name === DEFAULT_NAME ? msg('name.default') : name;
}

/**
 * The language to start in: an explicit `?lang=` choice, else the device setting, else Russian on
 * a device that already has players (it was set up before English existed), else the first
 * supported browser language, else Russian.
 */
export function resolveLocale(options: {
  param: string | null;
  saved: Locale | undefined;
  hasProfiles: boolean;
  languages: readonly string[];
}): Locale {
  if (isLocale(options.param)) return options.param;
  if (options.saved) return options.saved;
  if (options.hasProfiles) return 'ru';
  for (const tag of options.languages) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'ru';
}
