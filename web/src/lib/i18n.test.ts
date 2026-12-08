import { describe, expect, it } from "vitest";
import { compareLocales, leafKeys, messages, translate } from "./i18n";

describe("locales", () => {
  it("en and ms have the same keys, no empty text and the same placeholders", () => {
    expect(compareLocales(messages.en, messages.ms)).toEqual([]);
  });

  it("catches a missing key, an empty text and a renamed placeholder", () => {
    const a = { x: { y: "Hold {amount}", z: "ok" } };
    expect(compareLocales(a, { x: { y: "Hold {jumlah}" } })).toEqual(["x.z is missing in ms", "x.y has different placeholders"]);
    expect(compareLocales({ k: "a" }, { k: " " })).toEqual(["k is empty"]);
  });

  it("has no Malay text left untranslated in English form beyond names", () => {
    const same = leafKeys(messages.en).filter((k) => translate("en", k as never) === translate("ms", k as never));
    // Names, product terms, codes and measured figures are the same in both languages; anything else must be translated.
    expect(same.every((k) => /^(lang\.|home\.measured\.\w+\.value$|docs\.network\.(holdVault|mandateBook|merchantRegistry|token)|receipt\.lines\.hash$)/.test(k))).toBe(true);
  });
});

describe("translate", () => {
  it("fills placeholders and leaves unknown ones visible", () => {
    expect(translate("en", "banner.indexerBehind", { blocks: 7 })).toContain("7 blocks");
    expect(translate("ms", "docs.mandates.hours", {})).toBe("{n} jam");
  });
});
