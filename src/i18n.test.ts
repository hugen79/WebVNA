import { describe, expect, it } from "vitest";
import { translate, ensureLang, isLangLoaded, matchLang, LANGS, type Lang } from "./i18n";
import { UK } from "./i18n/uk";
import { ZH } from "./i18n/zh";
import { ES } from "./i18n/es";
import { FR } from "./i18n/fr";
import { PT } from "./i18n/pt";
import { RU } from "./i18n/ru";
import { JA } from "./i18n/ja";
import { KO } from "./i18n/ko";
import { DE } from "./i18n/de";
import { PL } from "./i18n/pl";
import { NL } from "./i18n/nl";

const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join(",");
const LAZY: Lang[] = ["uk", "es", "fr", "pt", "ru", "ja", "ko", "de", "pl", "nl"];

describe("translate", () => {
  it("passes English through unchanged", () => {
    expect(translate("en", "Sweep")).toBe("Sweep");
    expect(translate("en", "Step {0}. Range {1}", "1 kHz", "10 MHz")).toBe("Step 1 kHz. Range 10 MHz");
  });

  it("ships Chinese in the main bundle", () => {
    expect(isLangLoaded("zh")).toBe(true);
    expect(translate("zh", "Sweep")).toBe("扫描");
    expect(translate("zh", "Settings")).toBe("设置");
    expect(translate("zh", "Marker {0}", 3)).toBe("标记 3");
  });

  it("loads every other language on demand", async () => {
    expect(isLangLoaded("de")).toBe(false); // nothing has asked for it yet
    for (const code of LAZY) {
      expect(isLangLoaded(code), code).toBe(false);
      await ensureLang(code);
      expect(isLangLoaded(code), code).toBe(true);
      expect(translate(code, "Settings"), code).not.toBe("Settings");
    }
  });

  it("substitutes placeholders", async () => {
    await ensureLang("uk");
    expect(translate("uk", "Marker {0}", 3)).not.toBe("Marker 3");
    expect(translate("uk", "Marker {0}", 3)).toContain("3");
  });

  it("falls back to English for missing keys", async () => {
    await ensureLang("es");
    expect(translate("es", "Not a real key {0}", 7)).toBe("Not a real key 7");
    expect(translate("en", "Not a real key {0}", 7)).toBe("Not a real key 7");
  });

  it("keeps the same placeholders in every translation", () => {
    for (const [k, v] of Object.entries(UK)) expect(placeholders(v), k).toBe(placeholders(k));
    for (const [k, v] of Object.entries(ZH)) expect(placeholders(v), k).toBe(placeholders(k));
    for (const dict of [ES, FR, PT, RU, JA, KO, DE, PL, NL]) {
      for (const [k, v] of Object.entries(dict)) expect(placeholders(v), k).toBe(placeholders(k));
    }
  });

  it("offers every registered language", () => {
    expect(LANGS.map(([code]) => code)).toEqual(["en", "zh", "es", "fr", "pt", "ru", "ja", "ko", "de", "pl", "uk", "nl"]);
  });

  it("fully covers the English string set in every translated language", () => {
    const english = Object.keys(UK);
    const dicts: [string, Record<string, string>][] = [["zh", ZH], ["es", ES], ["fr", FR], ["pt", PT], ["ru", RU], ["ja", JA], ["ko", KO], ["de", DE], ["pl", PL], ["uk", UK], ["nl", NL]];
    for (const [code, dict] of dicts) {
      const missing = english.filter((k) => !(k in dict));
      expect(missing, `${code} is missing ${missing.length} keys: ${missing.slice(0, 5).join(" | ")}`).toEqual([]);
    }
  });
});

describe("browser language", () => {
  it("picks the first supported tag", () => {
    expect(matchLang(["fr-CA", "en-US"])).toBe("fr");
    expect(matchLang(["de-DE"])).toBe("de");
    expect(matchLang(["zh-Hans-CN"])).toBe("zh");
    expect(matchLang(["pt-BR"])).toBe("pt");
    expect(matchLang(["xx-YY", "ja-JP"])).toBe("ja");
    expect(matchLang(["uk_UA"])).toBe("uk");
    expect(matchLang(["nl-BE"])).toBe("nl");
    expect(matchLang(["pl-PL"])).toBe("pl");
  });

  it("falls back to English", () => {
    expect(matchLang([])).toBe("en");
    expect(matchLang(["xx", "yy"])).toBe("en");
  });
});
