/** `keptStart`: each test gets the start untouched, at the same path, and has it alone. */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useTemp } from "./helpers.js";
import { keptStart } from "./kept-start.js";

const temp = useTemp();

it("makes the start once and gives it back untouched, to one test at a time", async () => {
  let made = 0;
  const take = keptStart(temp, (within) => {
    made += 1;
    const file = join(within("home"), "log.txt");
    writeFileSync(file, "start\n");
    return Promise.resolve(file);
  });
  const ends: (() => void)[] = [];
  const first = await take((end) => ends.push(end));
  appendFileSync(first, "changed by a test\n");
  writeFileSync(join(first, "..", "more.txt"), "");

  let has = false;
  const next = take((end) => ends.push(end)).then((file) => {
    has = true;
    return file;
  });
  await Promise.resolve();
  expect(has).toBe(false);
  expect(readFileSync(first, "utf8")).toContain("changed by a test");

  ends[0]?.();
  expect(await next).toBe(first);
  expect(readFileSync(first, "utf8")).toBe("start\n");
  expect(() => readFileSync(join(first, "..", "more.txt"))).toThrow("ENOENT");
  expect(made).toBe(1);
});
