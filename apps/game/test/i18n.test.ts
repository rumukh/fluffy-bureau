import { describe, expect, it } from 'vitest';
import { EN_TEXT, EN_UI } from '../src/i18n/en.js';
import { resolveLocale } from '../src/i18n/index.js';
import { TEXT, UI } from '../src/i18n/ru.js';

describe('interface language', () => {
  it('starts in the chosen, saved, legacy or browser language', () => {
    const base = { param: null, saved: undefined, hasProfiles: false, languages: [] };
    expect(resolveLocale({ ...base, languages: ['en-US', 'ru'] })).toBe('en');
    expect(resolveLocale({ ...base, languages: ['de-DE', 'ru-RU'] })).toBe('ru');
    expect(resolveLocale({ ...base, languages: ['fr'] })).toBe('ru');
    // A device set up before English existed keeps Russian until a parent switches.
    expect(resolveLocale({ ...base, hasProfiles: true, languages: ['en-GB'] })).toBe('ru');
    expect(resolveLocale({ ...base, saved: 'en', hasProfiles: true })).toBe('en');
    expect(resolveLocale({ ...base, param: 'ru', saved: 'en' })).toBe('ru');
    expect(resolveLocale({ ...base, param: 'xx', saved: 'en' })).toBe('en');
  });

  it('has every app text in English with the same placeholders', () => {
    const fields = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [russian, english] of [
      [TEXT, EN_TEXT],
      [UI, EN_UI],
    ] as [Record<string, string>, Record<string, string>][]) {
      expect(Object.keys(english).sort()).toEqual(Object.keys(russian).sort());
      for (const [key, value] of Object.entries(russian)) {
        expect(fields(english[key]!), key).toEqual(fields(value));
        // The language switch is titled in both languages so either parent can find it.
        if (key !== 'parent.language.title') expect(english[key], key).not.toMatch(/[а-яё]/i);
      }
    }
  });
});
