import { describe, expect, it } from "vitest";
import { addEntry, formatDefinitions, listDefinitions, shorten, writeDefinition } from "../scripts/definitions.mjs";
import { findDefinition } from "../src/shared/definitions";

describe("finding a definition", () => {
  const lines = formatDefinitions(new Map([["CATS", "Plural of cat."], ["AA", "Rough lava."], ["CAT", "A pet: small."], ["ZA", "Pizza."]]));
  it("finds every word, wherever it is", () => {
    expect(["AA", "CAT", "CATS", "ZA"].map((w) => findDefinition(lines, w))).toEqual(["Rough lava.", "A pet: small.", "Plural of cat.", "Pizza."]);
  });
  it("returns null for anything else", () => {
    for (const w of ["A", "AAA", "CA", "CATSY", "ZZ"]) expect(findDefinition(lines, w)).toBeNull();
    expect(findDefinition("", "CAT")).toBeNull();
  });
});

describe("shortening", () => {
  it("leaves brief text alone", () => expect(shorten("A small\n pet.")).toBe("A small pet."));
  it("drops asides, then stops at a sentence, then at a word", () => {
    expect(shorten("A small pet (of many kinds) at home.", 25)).toBe("A small pet at home.");
    expect(shorten("A small pet that lives in many homes. It sleeps all day long.", 50)).toBe("A small pet that lives in many homes.");
    expect(shorten("A small pet, that lives in many homes", 14)).toBe("A small pet…");
  });
});

describe("Wiktionary", () => {
  const entry = (word: string, ...senses: object[]) => ({ word, pos: "noun", senses });
  const define = (word: string, ...entries: ReturnType<typeof entry>[]) => {
    const senses = new Map();
    for (const e of entries) addEntry(senses, e);
    return writeDefinition(word, senses);
  };
  const zoea = entry("zoea", { glosses: ["An animal.", "a larval crab"] });

  it("uses the most specific meaning", () => expect(define("zoea", zoea)).toBe("A larval crab."));
  it("prefers current, inoffensive meanings", () =>
    expect(define("za", entry("za", { glosses: ["Old."], tags: ["obsolete"] }, { glosses: ["Pizza."] }))).toBe("Pizza."));
  it("adds what the base word means", () =>
    expect(define("zoeae", zoea, entry("zoeae", { glosses: ["plural of zoea"], form_of: [{ word: "zoea" }] }))).toBe("Plural of zoea. A larval crab."));
  it("explains the base word as the same part of speech", () => {
    const verb = (word: string, ...senses: object[]) => ({ ...entry(word, ...senses), pos: "verb" });
    expect(define("waxed", entry("wax", { glosses: ["An oily substance."] }), verb("wax", { glosses: ["To polish."] }),
      verb("waxed", { glosses: ["past of wax"], form_of: [{ word: "wax" }] }))).toBe("Past of wax. To polish.");
  });
  it("finds capitalized words and unlisted plurals, but not names", () => {
    expect(define("zoeas", zoea)).toBe("Plural of zoea. A larval crab.");
    expect(define("gothic", entry("Gothic", { glosses: ["A style."] }))).toBe("A style.");
    expect(define("sam", { ...entry("Sam", { glosses: ["A given name."] }), pos: "name" })).toBeNull();
  });
  it("copes with words defined by each other, and with unknown words", () => {
    const alt = (a: string, b: string) => entry(a, { glosses: [`alternative form of ${b}`], alt_of: [{ word: b }] });
    expect(define("caid", alt("caid", "qaid"), alt("qaid", "caid"))).toBe("Alternative form of qaid. Alternative form of caid.");
    expect(define("caid", alt("caid", "gone"))).toBe("Alternative form of gone.");
    expect(define("nope", zoea)).toBeNull();
  });
});

describe("definitions in a word list file", () => {
  it("reads them, following references to other words", () => {
    const found = listDefinitions([
      ["AA", "rough, cindery {lava=n} [n AAS]"],
      ["AAH", "to exclaim in amazement [v AAHED, AAHING, AAHS] / an exclamation [n]"],
      ["AAHED", "<aah=v> [v]"],
      ["AAHS", "< AAH, to exclaim in amazement [v]"],
      ["ABDOMINALS", "< ABDOMINAL, < ABDOMEN, part of the body [n]"],
      ["EYER", "one that eyes (< EYE, to watch closely) [n EYERS]"],
      ["QUIZ", "to test by asking questions [v QUIZZED] : QUIZZER [n]"],
    ]);
    expect(Object.fromEntries(found)).toEqual({ AA: "Rough, cindery lava", AAH: "To exclaim in amazement", AAHED: "Aah: to exclaim in amazement", AAHS: "AAH, to exclaim in amazement", ABDOMINALS: "ABDOMINAL, ABDOMEN, part of the body", EYER: "One that eyes (EYE, to watch closely)", QUIZ: "To test by asking questions" });
  });
  it("ignores words without one", () => expect(listDefinitions([["AA", ""], ["AB", "123"], ["AD", "[n ADS]"]]).size).toBe(0));
});
