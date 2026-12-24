/**
 * What keeps the pull request outcomes example an example of what anybody can write
 * (examples/plugins/pull-request-outcomes): it imports nothing of the runtime but the plugin SDK, and
 * nothing in `src/` knows of it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The path and the text of every file under a folder of the repository. */
const filesOf = (folder: string) =>
  readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => ({
      file: file.slice(ROOT.length),
      text: readFileSync(file, "utf8"),
    }));

it("imports its own files, node's modules and the SDK, and nothing else", () => {
  const imported = filesOf(
    "examples/plugins/pull-request-outcomes/src",
  ).flatMap(({ text }) =>
    [...text.matchAll(/\b(?:from|import)\b\s*\(?\s*"([^"]+)"/g)].map(
      ([, name = ""]) => name,
    ),
  );
  expect(imported.length).toBeGreaterThan(5);
  expect(
    imported.filter((name) => !/^(?:\.\/[a-z-]+\.js|node:.+)$/.test(name)),
  ).toEqual(["ofs-runtime/plugin-sdk"]);
});

it("is named nowhere in src/, whose host of plugins names no forge", () => {
  const files = filesOf("src");
  expect(files.length).toBeGreaterThan(100);
  const naming = (pattern: RegExp, folder: string) =>
    files.flatMap(({ file, text }) =>
      file.startsWith(folder) && pattern.test(text) ? [file] : [],
    );
  expect(naming(/pull.request.outcomes/i, "src")).toEqual([]);
  expect(naming(/github/i, join("src", "plugins"))).toEqual([]);
});
