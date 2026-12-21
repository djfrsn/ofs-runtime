// @vitest-environment node
/**
 * The page's own HTML and sources load nothing from another origin and run nothing inline. The
 * server's policy refuses both in the browser; this states it over the source, so a change that
 * relies on either fails here before it reaches a browser. (Markup written from a string and code
 * run from a string are `quality/source-rules.ts`'s.)
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = join(PACKAGE, "index.html");

/** The page's own files under `src`, tests left out: they hold hostile samples on purpose. */
function sources(): string[] {
  return readdirSync(join(PACKAGE, "src"), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((name) => /\.(ts|tsx|css|html)$/.test(name))
    .filter((name) => !/\.test\.tsx?$/.test(name))
    .map((name) => join(PACKAGE, "src", name));
}

test("index.html has no inline style, handler or script, and names no other origin", () => {
  const html = readFileSync(INDEX, "utf8");
  expect(html).not.toMatch(/<style\b|\sstyle=/i);
  expect(html).not.toMatch(/\son[a-z]+=/i);
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
  expect(html).not.toMatch(/https?:\/\//);
});

test("no source loads anything from another origin", () => {
  const files = sources();
  expect(files.length).toBeGreaterThanOrEqual(10);
  for (const file of [INDEX, ...files]) {
    const text = readFileSync(file, "utf8");
    expect(text, file).not.toMatch(
      /(?:src|href)\s*=\s*["'{`]\s*(?:https?:)?\/\//i,
    );
    expect(text, file).not.toMatch(
      /@import\s+(?:url\()?\s*["']?(?:https?:)?\/\//i,
    );
    expect(text, file).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//i);
    expect(text, file).not.toMatch(/fetch\(\s*["'`](?:https?:)?\/\//);
  }
});
