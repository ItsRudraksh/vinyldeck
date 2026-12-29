import { describe, expect, it } from "vitest";
import { romanizeOffline } from "./romanize";

describe("romanizeOffline Gurmukhi & Devanagari v6", () => {
  it("handles Gurmukhi nukta consonants in both NFC and NFD without leaking raw glyphs", () => {
    // Precomposed U+0A33 (ਲ਼) and decomposed U+0A32 + U+0A3C
    const nfc = "ਕ\u0A3E\u0A33\u0A47";
    const nfd = "ਕ\u0A3E\u0A32\u0A3C\u0A47";
    expect(romanizeOffline(nfc)).toBe("kaale");
    expect(romanizeOffline(nfd)).toBe("kaale");
    expect(romanizeOffline("ਆਲ਼ੀਆਂ")).toBe("aaliyan");
    expect(romanizeOffline("ਸ਼ਹਿਰ ਜ਼ਿੰਦਗੀ ਫ਼ੌਜ ਖ਼ੁਸ਼ੀ ਗ਼ਮ")).toBe("shahir zindagee fauj khushee gham");
  });

  it("converts Gurmukhi and Devanagari digits to ASCII numerals", () => {
    expect(romanizeOffline("੨੪ ਕਿੱਲੇ")).toBe("24 kille");
    expect(romanizeOffline("२०२६")).toBe("2026");
  });

  it("applies Tippi/Bindi labial assimilation and Addak gemination", () => {
    expect(romanizeOffline("ਕੰਮ")).toBe("kamm");
    expect(romanizeOffline("ਕਿੱਲੇ")).toBe("kille");
    expect(romanizeOffline("ਪੱਤਰ")).toBe("pattar");
  });

  it("applies medial schwa deletion for natural Punglish/Hinglish readability", () => {
    expect(romanizeOffline("ਕਰਦਾ")).toBe("kardaa");
    expect(romanizeOffline("ਕਿਸਮਤਾਂ")).toBe("kismataan");
    expect(romanizeOffline("ਅਸਲੇ")).toBe("asle");
  });
});
