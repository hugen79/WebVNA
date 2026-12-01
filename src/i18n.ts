import { useStore, get } from "./store";
import { ZH } from "./i18n/zh";

export type Lang = "en" | "uk" | "zh" | "es" | "fr" | "pt" | "ru" | "ja" | "ko" | "de" | "pl" | "nl";
/** Native names, ordered by number of speakers (English is the source language). */
export const LANGS: [Lang, string][] = [
  ["en", "English"],
  ["zh", "中文"],
  ["es", "Español"],
  ["fr", "Français"],
  ["pt", "Português"],
  ["ru", "Русский"],
  ["ja", "日本語"],
  ["ko", "한국어"],
  ["de", "Deutsch"],
  ["pl", "Polski"],
  ["uk", "Українська"],
  ["nl", "Nederlands"],
];

// English needs no dictionary (the keys are the English text) and Chinese ships in the main
// bundle; every other language is a separate chunk that only loads when it is selected.
const dicts: Partial<Record<Lang, Record<string, string>>> = { zh: ZH };

const LOADERS: Partial<Record<Lang, () => Promise<Record<string, string>>>> = {
  uk: () => import("./i18n/uk").then((m) => m.UK),
  es: () => import("./i18n/es").then((m) => m.ES),
  fr: () => import("./i18n/fr").then((m) => m.FR),
  pt: () => import("./i18n/pt").then((m) => m.PT),
  ru: () => import("./i18n/ru").then((m) => m.RU),
  ja: () => import("./i18n/ja").then((m) => m.JA),
  ko: () => import("./i18n/ko").then((m) => m.KO),
  de: () => import("./i18n/de").then((m) => m.DE),
  pl: () => import("./i18n/pl").then((m) => m.PL),
  nl: () => import("./i18n/nl").then((m) => m.NL),
};

const pending = new Map<Lang, Promise<void>>();

/** Load the dictionary for `lang` if it is not in memory yet (resolves at once for en/zh). */
export function ensureLang(lang: Lang): Promise<void> {
  const load = LOADERS[lang];
  if (!load || dicts[lang]) return Promise.resolve();
  let p = pending.get(lang);
  if (!p) {
    p = load()
      .then((dict) => { dicts[lang] = dict; })
      .finally(() => { pending.delete(lang); });
    pending.set(lang, p);
  }
  return p;
}

/** True when a translation is already in memory (useful for tests and diagnostics). */
export const isLangLoaded = (lang: Lang) => lang === "en" || dicts[lang] != null;

/** Best supported language for a list of BCP-47 tags ("fr-CA" → French), English when nothing matches. */
export function matchLang(tags: readonly string[]): Lang {
  for (const tag of tags) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    const hit = LANGS.find(([code]) => code === base);
    if (hit) return hit[0];
  }
  return "en";
}

/** Language reported by the browser, English when nothing matches. */
export function detectBrowserLang(): Lang {
  if (typeof navigator === "undefined") return "en";
  const tags = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  return matchLang(tags);
}

export function translate(lang: Lang, s: string, ...args: (string | number)[]): string {
  const dict = dicts[lang];
  let out = (dict && dict[s]) || s;
  args.forEach((a, i) => { out = out.split(`{${i}}`).join(String(a)); });
  return out;
}

/** React hook: re-renders on language change. */
export function useT() {
  const lang = useStore((s) => s.lang);
  return (s: string, ...a: (string | number)[]) => translate(lang, s, ...a);
}

/** Non-React code (controller logs, canvas drawing): current language. */
export const tr = (s: string, ...a: (string | number)[]) => translate(get().lang, s, ...a);
