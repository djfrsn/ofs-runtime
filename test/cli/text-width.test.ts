/**
 * How wide a text is in a terminal and how it is cut to a width (`src/cli/text-width.ts`,
 * D-command-width-1): the report of `ofs show <task> --times` cuts a command with it.
 */
import { describe, expect, it } from "vitest";
import { cutToWidth, displayWidth } from "../../src/cli/text-width.js";

describe("displayWidth", () => {
  it("counts a cell for an ordinary character and two for a wide one", () => {
    expect(displayWidth("npm run check")).toBe(13);
    expect(displayWidth("一二三")).toBe(6);
    expect(displayWidth("ｆｕｌｌ")).toBe(8);
    expect(displayWidth("🧪")).toBe(2);
    expect(displayWidth("")).toBe(0);
  });

  it("counts the symbols a terminal draws wide, not only the letters of East Asia", () => {
    // Characters of Unicode's wide class that are neither letters nor emoji of the astral planes.
    for (const symbol of [
      "✅",
      "⭐",
      "☕",
      "⌚",
      "❓",
      "⬛",
      "➕",
      "⛽",
      "♿",
      "⚡",
    ])
      expect([symbol, displayWidth(symbol)]).toEqual([symbol, 2]);
    // And the narrow symbols beside them stay one cell.
    for (const symbol of ["→", "✔", "✗", "·", "±", "§"])
      expect([symbol, displayWidth(symbol)]).toEqual([symbol, 1]);
  });

  it("counts a picture of two cells for a character asked to be drawn as one", () => {
    // `❤` is a narrow character; `❤️` is the same character with the emoji-presentation
    // selector, which a terminal draws as a picture two cells wide.
    expect(displayWidth("❤")).toBe(1);
    expect(displayWidth("❤️")).toBe(2);
    expect(displayWidth("❤️❤️❤️")).toBe(6);
    // Pictures joined into one picture are one picture: not three.
    expect(displayWidth("👨‍👩‍👦")).toBe(2);
  });

  it("counts letters a joiner stands between as the letters they are", () => {
    const joiner = "‍";
    // A terminal draws these as two glyphs, whatever the joiner between them asks for.
    expect(displayWidth(`a${joiner}b`)).toBe(2);
    expect(displayWidth([..."0123456789"].join(joiner))).toBe(10);
    // Which is what keeps a command of joined letters from being left uncut.
    const joined = `echo ${[..."abcdefghij".repeat(8)].join(joiner)}`;
    expect(displayWidth(joined)).toBe(85);
    expect(displayWidth(cutToWidth(joined, 60))).toBeLessThanOrEqual(60);
  });

  it("counts no cell for a combining mark or a zero-width character", () => {
    expect(displayWidth("é")).toBe(1);
    expect(displayWidth("a​")).toBe(1);
  });
});

describe("cutToWidth", () => {
  it("leaves a text that fits as it is", () => {
    expect(cutToWidth("npm run check", 13)).toBe("npm run check");
    expect(cutToWidth("一二三", 6)).toBe("一二三");
  });

  it("cuts to the width, the mark included", () => {
    expect(cutToWidth("npm run check", 6)).toBe("npm r…");
    expect(displayWidth(cutToWidth("npm run check", 6))).toBe(6);
  });

  it("leaves out a character that would straddle the width rather than halving it", () => {
    // Four cells of room: the mark takes one, so one whole wide character fits, not one and a half.
    expect(cutToWidth("一二三四", 4)).toBe("一…");
    expect(displayWidth(cutToWidth("一二三四", 4))).toBe(3);
    expect(cutToWidth("🧪🧪🧪", 4)).toBe("🧪…");
  });
});
