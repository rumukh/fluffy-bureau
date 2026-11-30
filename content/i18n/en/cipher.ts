// English «Шифр на пуговицах» (case 2): the same sixteen buttons (colour, holes, shape and art are
// unchanged, so the postman's hole sums and street shapes still work), relabelled with Latin letters
// so the hidden words are English: NEST and RAIN on level 1, OAK and RAIN on levels 2–3 (the Russian
// ГНЕЗДО, ДОЖДЬ, ДУБ). Every slot offers three different letters from the level's table.
import { relabelCipher } from '../../../tools/content/locale.ts';

/** Glyph ID → English letter, in table order (level 1 uses the first 10, level 2 the first 12). */
export const CIPHER_LETTERS: Record<string, string> = {
  g: 'T', n: 'N', e: 'E', z: 'S', d: 'R', o: 'A', j: 'I', soft: 'H',
  u: 'O', b: 'K', a: 'D', r: 'L', m: 'M', l: 'P', v: 'B', k: 'G',
};

const slot = (glyph: string, options: string[]) => ({ glyph, options });

const level1 = relabelCipher(CIPHER_LETTERS, {
  nest: { answer: 'NEST', slots: [slot('n', ['n', 'd', 'soft']), slot('e', ['e', 'u', 'o']), slot('z', ['z', 'j', 'b']), slot('g', ['g', 'n', 'b'])] },
  rain: { answer: 'RAIN', slots: [slot('d', ['d', 'n', 'g']), slot('o', ['o', 'e', 'u']), slot('j', ['j', 'z', 'b']), slot('n', ['n', 'd', 'soft'])] },
});

const level23 = relabelCipher(CIPHER_LETTERS, {
  oak: { answer: 'OAK', slots: [slot('u', ['u', 'e', 'o']), slot('o', ['o', 'e', 'u']), slot('b', ['b', 'z', 'j'])] },
  rain: { answer: 'RAIN', slots: [slot('d', ['d', 'n', 'r']), slot('o', ['o', 'e', 'u']), slot('j', ['j', 'z', 'b']), slot('n', ['n', 'd', 'a'])] },
});

export const cipherMinigames = {
  'c2l1-cipher': level1,
  'c2l2-cipher': level23,
  'c2l3-cipher': level23,
};
