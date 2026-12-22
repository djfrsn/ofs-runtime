/** What `quality/colour-rules.ts` rejects, and what it leaves alone. */
import { expect, test } from "vitest";
import {
  colourProblems,
  declaredNames,
  mustUseTokens,
} from "../../quality/colour-rules.ts";

const PRIMITIVES = declaredNames(":root {\n  --ofs-grey-0: #ffffff;\n}");

const problems = (file: string, text: string) =>
  colourProblems(file, text, PRIMITIVES);

test.each([
  ["a.css", "  color: #fff;"],
  ["a.css", "  color: #A1B2C3D4;"],
  ["a.css", "  background: rgb(0 0 0 / 0.4);"],
  ["a.css", "  fill: color-mix(in srgb, var(--a), var(--b));"],
  ["a.css", "  border: 1px solid red;"],
  ["a.tsx", '<path fill="#1c68f7" />'],
  ["a.tsx", 'const style = { color: "tomato" };'],
  ["a.tsx", '<div style={{ border: "1px solid red" }} />'],
  ["a.tsx", 'const ink = dark ? "white" : "black";'],
])("a raw colour in %s fails: %s", (file, text) => {
  expect(problems(file, `/* one */\n${text}`)).toEqual([
    `${file}:2: a raw colour outside the token files`,
  ]);
});

test("a primitive fails by its name, and a longer name is another token", () => {
  expect(problems("a.tsx", 'const c = "var(--ofs-grey-0)";')).toEqual([
    "a.tsx:1: names the primitive --ofs-grey-0",
  ]);
  expect(problems("a.css", "color: var(--ofs-grey-00);")).toEqual([]);
});

test.each([
  ["a.css", "/* was #fff */\n.red { color: var(--ofs-ink-700); }"],
  ["a.css", '[data-x="red"] { background: transparent; }'],
  ["a.tsx", '// see #105\nconst fill = "url(#hatched)";'],
  ["a.tsx", 'const name = "chart-orange"; // red'],
])("no finding in %s: %s", (file, text) => {
  expect(problems(file, text)).toEqual([]);
});

test("the token files and the tests are left out, and nothing else", () => {
  expect(mustUseTokens("src/styles/tokens/semantic.css")).toBe(false);
  expect(mustUseTokens("src\\styles\\tokens\\semantic.css")).toBe(false);
  expect(mustUseTokens("src/theme/mode.test.tsx")).toBe(false);
  expect(mustUseTokens("src/styles/base.css")).toBe(true);
  expect(mustUseTokens("src/workbench/colours.tsx")).toBe(true);
});
