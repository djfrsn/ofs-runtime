/**
 * Two reads that keep their answers under one key share one answer. Each page reads through a
 * schema of its own, which drops the fields it does not name, so two pages under one key hand
 * each other an answer the other cannot draw: the Blueprint once drew nothing after a task's page
 * had been open, because that page had kept its smaller blueprint under the same key.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

function files(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|bench)\./.test(entry.name)
      ? [path]
      : [];
  });
}

it("no key of a read is written in two files", () => {
  const where = new Map<string, Set<string>>();
  for (const file of files(SRC)) {
    const text = readFileSync(file, "utf8");
    for (const found of text.matchAll(/queryKey:\s*\[([^\]]*)\]/g)) {
      // Naming a key to say its answer is old is no read of its own.
      const before = text.slice(Math.max(0, found.index - 40), found.index);
      if (/(invalidate|refetch|cancel)Queries\(\{\s*$/.test(before)) continue;
      const key = found[1];
      const said = (key ?? "").replace(/\s+/g, " ").replace(/,\s*$/, "").trim();
      if (!said.startsWith('"')) continue;
      const set = where.get(said) ?? new Set();
      set.add(relative(SRC, file));
      where.set(said, set);
    }
  }
  const shared = [...where]
    .filter(([, set]) => set.size > 1)
    .map(([key, set]) => `[${key}] in ${[...set].toSorted().join(", ")}`);
  expect(shared).toEqual([]);
});
