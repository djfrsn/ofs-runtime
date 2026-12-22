/**
 * Every value of the kit is a token (docs/design/language.md): no length, time or curve is written in
 * a component, and every token it names exists. Colours are `quality/colour-rules.ts`'s, run here
 * over the kit too, so that one test says it for all.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { colourProblems, declaredNames } from "../../quality/colour-rules.ts";

const KIT = join("src", "kit");
const TOKENS = join("src", "styles", "tokens");

const files = readdirSync(KIT)
  .filter((name) => /\.(css|tsx)$/.test(name) && !name.includes(".test."))
  .map((name) => ({ name, text: readFileSync(join(KIT, name), "utf8") }));

const tokenFile = (name: string) =>
  declaredNames(readFileSync(join(TOKENS, name), "utf8"));
const primitives = tokenFile("primitives.css");
const tokens = new Set([
  ...tokenFile("semantic.css"),
  ...tokenFile("component.css"),
]);

/** A number with a unit, or a curve by name or by numbers. */
const RAW =
  /(?<![\w-])\d*\.?\d+(?:px|rem|em|ch|ex|v[wh]|vmin|vmax|pt|ms|s)\b|cubic-bezier|\blinear\b|\bease-(?:in|out)\b|steps\(/;
/** What takes a token and nothing else, and what may stand beside one. */
const TAKES_TOKENS =
  /^\s*(?:font|font-size|font-weight|line-height|letter-spacing|border-radius|box-shadow|gap|(?:min-|max-)?(?:width|height)|padding|margin|animation)\s*:\s*([^;]+);/gm;
const BESIDE = /^(?:0|100%|auto|none|inherit|fit-content|token)$/;

/** Each `var()` and each sum of them, from the inside out, as one word. */
function tokensAsWords(value: string): string {
  const next = value.replaceAll(/\b(?:var|calc|min)\([^()]*\)/g, "token");
  return next === value ? value : tokensAsWords(next);
}

const withoutComments = (text: string) =>
  text.replaceAll(/\/\*[\s\S]*?\*\//g, "");

test("the rule sees a raw value", () => {
  for (const raw of ["4px", "0.5rem", "120ms", ".2s", "1.5px solid", "linear"])
    expect(raw).toMatch(RAW);
  for (const fine of ["var(--ofs-space-4)", "0", "100%", "calc(-1 * var(--a))"])
    expect(fine).not.toMatch(RAW);
  expect("13").not.toMatch(BESIDE);
});

test.each(files)("$name writes no raw value", ({ name, text }) => {
  const code = withoutComments(text);
  expect(
    code.split("\n").filter((line) => name.endsWith(".css") && RAW.test(line)),
  ).toEqual([]);
  // In a component there is no style at all: its stylesheet holds it.
  expect(name.endsWith(".tsx") && /\bstyle=/.test(code)).toBe(false);
  expect(colourProblems(name, text, primitives)).toEqual([]);
});

test.each(files.filter(({ name }) => name.endsWith(".css")))(
  "$name takes each size, space, radius, shadow and type from a token",
  ({ text }) => {
    const code = withoutComments(text);
    const loose = [...code.matchAll(TAKES_TOKENS)]
      .map((match) => (match[1] ?? "").trim())
      .filter(
        (value) =>
          !tokensAsWords(value)
            .split(/\s+/)
            .every((part) => BESIDE.test(part)),
      );
    expect(loose).toEqual([]);
    const unknown = [...code.matchAll(/var\((--ofs-[\w-]+)\)/g)]
      .map((match) => match[1] ?? "")
      .filter((name) => !tokens.has(name));
    expect(unknown).toEqual([]);
  },
);
