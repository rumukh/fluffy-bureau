// T23: credits and licences, shown in the parent corner without any links.
import { msg, type TextKey } from './i18n/index.js';

const ITEMS = ['game', 'engine', 'nunito', 'andika', 'assets', 'english', 'licences'] as const;

export function credits(): { name: string; detail: string }[] {
  return ITEMS.map((id) => ({
    name: msg(`credits.${id}.name` as TextKey),
    detail: msg(`credits.${id}.detail` as TextKey),
  }));
}
