// @module-tag ordinary
/**
 * Why reduced motion holds for every component at once: `tokens/semantic.css` makes each duration
 * token 0 and the pulse none under it, and the app's stylesheets time their moves with those tokens
 * alone. That the browser then moves nothing: `test/browser/next/workbench.test.ts`, and every
 * section of the workbench in `sections-moves*.test.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const read = (file: string): string =>
  readFileSync(file, "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "");

const SHEETS = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".css"))
  .map((file) => join("src", file));

const TIMED =
  /(?<![\w-])(?:transition|animation)(?:-duration|-delay)?\s*:([^;}]*)/g;

test("every transition and animation is timed by a duration token, or is none", () => {
  const found = SHEETS.flatMap((file) =>
    [...read(file).matchAll(TIMED)].map((match) => ({
      file,
      value: (match[1] ?? "").trim().replaceAll(/\s+/g, " "),
    })),
  );
  expect(found.length).toBeGreaterThan(0);
  expect(
    found.filter(
      ({ value }) =>
        value !== "none" &&
        (!/var\(--ofs-(?:duration|animation)-/.test(value) ||
          /(?<![\w-])\d*\.?\d+m?s\b/.test(value)),
    ),
  ).toEqual([]);
});

test("under reduced motion every duration token is 0 and the pulse is none", () => {
  const css = read(join("src", "styles", "tokens", "semantic.css"));
  const reduced =
    /@media \(prefers-reduced-motion: reduce\) \{\s*:root \{([^}]*)\}/.exec(
      css,
    )?.[1] ?? "";
  const names = [...css.matchAll(/--ofs-((?:duration|animation)-[\w-]+)\s*:/g)];
  for (const [, name = ""] of names)
    expect(reduced, name).toMatch(
      new RegExp(`--ofs-${name}:\\s*(?:0ms|none);`),
    );
});
