import type { Lang } from './settings';

// Text written directly in the code is translated by its English wording:
// tr('Try {0} of 3', n). Tables (achievements, arenas, ...) and the shared game
// code keep English; wrap them with tr() where they are shown.
export type TextDict = Record<string, string>;
// Node (the test scripts) has no import.meta.glob.
const files = import.meta.env ? import.meta.glob<{ default: TextDict }>('./text/*.ts') : {};
/** Set by i18n.ts, so this file stays usable without the browser settings. */
export const textLang: { get: () => Lang } = { get: () => 'en' };
const dicts: Partial<Record<Lang, TextDict>> = {};
const patterns: Partial<Record<Lang, [RegExp, string][]>> = {};

export async function loadText(lang: Lang) {
  const file = files[`./text/${lang}.ts`];
  if (dicts[lang] || !file) return;
  const d = (await file()).default;
  patterns[lang] = Object.keys(d).filter((k) => k.includes('{0}'))
    .sort((a, b) => b.length - a.length).map((k) => [
    new RegExp('^' + k.split(/\{\d\}/).map((x) => x.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('(.+?)') + '$'), d[k]]);
  dicts[lang] = d;
}

const fill = (s: string, args: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(args[+i] ?? ''));

export function tr(text: string, ...args: unknown[]): string {
  const lang = textLang.get(), d = dicts[lang];
  if (!d) return fill(text, args);
  if (Object.hasOwn(d, text)) return fill(d[text], args);
  if (args.length) return fill(text, args);
  for (const [re, to] of patterns[lang]!) {
    const m = re.exec(text);
    if (m) return fill(to, m.slice(1));
  }
  return text;
}
