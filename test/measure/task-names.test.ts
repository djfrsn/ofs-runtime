/** The names an exam needs (docs/measure.md, "A task from finished work") in a repository of some size. */
import { join } from "node:path";
import { expect, it } from "vitest";
import { findNames } from "../../src/measure/task-names.js";
import { put } from "../runtime/bench-suite-kit.js";
import { gitIn, makeRepo, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

it("finds the one new name among a thousand the starting commit has, in many lines", async () => {
  const checkout = makeRepo(
    join(temp("repo"), "app"),
    "git@github.com:acme-test/app.git",
  );
  const commit = (path: string, text: string): string => {
    put(join(checkout, path), text);
    gitIn(checkout, "add", "-A");
    gitIn(checkout, "commit", "-q", "-m", path);
    return gitIn(checkout, "rev-parse", "HEAD");
  };
  const names = Array.from({ length: 1000 }, (_, i) => `known${i}`);
  const lines = Array.from(
    { length: 100_000 },
    (_, i) => `const ${names[i % 1000]} = other(value${i}, "some text");`,
  );
  const start = commit("src/old.mjs", lines.join("\n"));
  const used = `${names.join(" ")} brandNew`;
  const end = commit("src/new.mjs", used);
  const part = { name: "app", key: "acme-test/app", checkout, start, end };
  const change = { parts: [part], seen: (_: unknown, path: string) => path };
  const exam = [{ path: "test/a.mjs", mode: 0o644, data: Buffer.from(used) }];
  expect(await findNames(change, exam, () => false)).toEqual([
    { name: "brandNew", file: "src/new.mjs" },
  ]);
}, 20_000);
