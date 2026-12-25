/**
 * Every kind of event the runtime writes has words on the page of a task. A kind without them is
 * drawn as its raw data, which is meant for a log that is newer than the page (docs/ui/task.md).
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const KIND = /^ {2}"?([a-z_]+(?:\.[a-z_]+)*)"?:/gm;

/** The kinds that are keys of the maps in the files of `folder` whose name begins with `name`. */
const kindsIn = (folder: string, name: string) =>
  readdirSync(join(ROOT, folder))
    .filter((file) => file.startsWith(name) && file.endsWith(".ts"))
    // A test that names a kind gives it no words.
    .filter((file) => !file.endsWith(".test.ts"))
    .flatMap((file) => [
      ...readFileSync(join(ROOT, folder, file), "utf8").matchAll(KIND),
    ])
    .flatMap(([, kind]) => (kind === undefined ? [] : [kind]));

it("no kind of event is shown as raw data", () => {
  const written = kindsIn("src/exec/events", "").filter((kind) =>
    kind.includes("."),
  );
  expect(written.length).toBeGreaterThan(50);
  const known = new Set(kindsIn("app/src/pages/task", "event-words"));
  expect(written.filter((kind) => !known.has(kind))).toEqual([]);
});
