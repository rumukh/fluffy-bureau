// Postal button cipher glyphs (D17, R01): A's button art when present, and always the shape, the
// number of holes and the colour as text, so colour is never the only cue.
import type { App } from './app.js';
import { h } from './dom.js';
import { msg, type TextKey } from './i18n/index.js';

export interface GlyphLike {
  letter: string;
  colour: string;
  holes: number;
  shape: string;
}

const SHAPE_ICONS: Record<string, string> = { circle: '●', square: '■', flower: '✿', heart: '♥' };

const named = (kind: 'colour' | 'shape', value: string) => {
  const key = `glyph.${kind}.${value}` as TextKey;
  const text = msg(key);
  return text === key ? value : text;
};

export function colourName(colour: string): string {
  return named('colour', colour);
}

export function glyphDescription(glyph: GlyphLike): string {
  return msg('glyph.description', {
    colour: colourName(glyph.colour),
    shape: named('shape', glyph.shape),
    holes: glyph.holes,
  });
}

/** The button picture: A's SVG for this colour, hole count and shape, else a drawn fallback. */
export function glyphArt(app: App, glyph: GlyphLike): HTMLElement {
  const id = `case02.cipher.button-${glyph.colour}-${glyph.holes}-${glyph.shape}`;
  const url = app.assets.manifest.assets[id]?.url;
  if (url)
    return h('img', {
      class: 'glyph-art',
      src: app.assets.url(url),
      alt: '',
      'aria-hidden': 'true',
    });
  return h(
    'span',
    { class: 'glyph-art fallback', 'aria-hidden': 'true' },
    h('span', { class: 'glyph-shape' }, SHAPE_ICONS[glyph.shape] ?? '●'),
    h('span', { class: 'glyph-holes' }, '∘'.repeat(glyph.holes)),
  );
}
