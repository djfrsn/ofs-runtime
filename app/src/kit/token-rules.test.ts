/**
 * No part writes a size, a space, a radius, a shadow, a duration or an easing as a value: each is a
 * token. (Colours are `quality/colour-rules.ts`'s.) The one length written out is a line of `1px`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const KIT = join("src", "kit");

/** A number with a unit of length or time. A share of what is there (`%`, `fr`) is no size. */
const MEASURE =
  /(?<![\w-])-?[\d.]+(?:px|rem|em|ch|ex|lh|vw|vh|vmin|vmax|pt|cm|mm|in|ms|s)\b/g;
/** An easing by its word or its function, as a value. */
const EASING =
  /(?<![\w-])(?:(?:ease(?:-in|-out|-in-out)?|linear|step-start|step-end)(?![\w-])|steps\(|cubic-bezier\()/;
/** A property whose bare number is a size or a time. */
const BARE =
  /^\s*(?:font-size|font-weight|line-height|letter-spacing|stroke-width|stroke-dasharray|transition|animation|box-shadow):[^;]*(?<![\w.-])[1-9][\d.]*(?![\w%.-])/;
/** In a component: a size given to an element or a library as a number. */
const IN_CODE =
  /(?<![\w-])(?:barSize|maxBarSize|strokeWidth|strokeDasharray|fontSize|padding|margin|gap|borderRadius|boxShadow|transition|animation|animationDuration)\s*[=:]\s*[{"'`\s]*[\d.]|\d(?:px|rem|ms)\b/;

function problems(file: string, text: string): string[] {
  const lines = text
    .replaceAll(/\/\*[\s\S]*?\*\//g, (comment) =>
      comment.replaceAll(/[^\n]/g, " "),
    )
    .split("\n");
  return lines.flatMap((line, index) => {
    const wrong = file.endsWith(".css")
      ? (line.match(MEASURE) ?? []).some((measure) => measure !== "1px") ||
        EASING.test(line) ||
        BARE.test(line)
      : IN_CODE.test(line);
    return wrong ? [`${file}:${index + 1}: ${line.trim()}`] : [];
  });
}

test.each([
  ["a.css", "  padding: 6px;"],
  ["a.css", "  transition: color 0.2s;"],
  ["a.css", "  transition: color var(--ofs-duration-hover) ease-in;"],
  ["a.css", "  animation-timing-function: cubic-bezier(0, 0, 1, 1);"],
  ["a.css", "  box-shadow: 0 2px 4px;"],
  ["a.css", "  font-weight: 500;"],
  ["a.tsx", "<Bar maxBarSize={24} />"],
  ["a.tsx", 'const style = { height: "24px" };'],
])("in %s this is refused: %s", (file, line) => {
  expect(problems(file, line)).toHaveLength(1);
});

test("every stylesheet and component of the kit takes its measures from the tokens", () => {
  const files = readdirSync(KIT).filter(
    (name) =>
      /\.(?:css|tsx?)$/.test(name) &&
      !/\.(?:test|bench)\.tsx?$/.test(name) &&
      name !== "samples.ts",
  );
  expect(files.length).toBeGreaterThan(20);
  expect(
    files.flatMap((name) =>
      problems(name, readFileSync(join(KIT, name), "utf8")),
    ),
  ).toEqual([]);
});

test("every token the kit names is declared", () => {
  const tokens = ["primitives", "semantic", "component"]
    .map((layer) =>
      readFileSync(join("src", "styles", "tokens", `${layer}.css`), "utf8"),
    )
    .join("\n");
  const named = readdirSync(KIT)
    .filter((name) => name.endsWith(".css"))
    .flatMap(
      (name) =>
        readFileSync(join(KIT, name), "utf8").match(/--ofs-[\w-]+/g) ?? [],
    );
  expect(
    [...new Set(named)].filter((name) => !tokens.includes(`${name}:`)),
  ).toEqual([]);
});
