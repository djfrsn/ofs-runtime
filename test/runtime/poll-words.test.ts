/**
 * What a poll's record keeps of its command's words (docs/execution.md, "Poll triggers"): a poll that
 * lists nothing can say why on standard error, and it is no failure.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useTemp } from "./helpers.js";
import { loopFactory, loopFile } from "./loop-kit.js";

const temp = useTemp("file");

/** Prints what is in `items.txt`, and says `said.txt` on standard error. */
const LIST = `import { readFileSync } from "node:fs";
const here = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
process.stdout.write(here("items.txt"));
process.stderr.write(here("said.txt"));
`;

it("keeps the end of what a poll said that listed nothing, and nothing of one that listed an item or was silent", async () => {
  const t = await loopFactory(temp, {
    automations: { weekly: loopFile("    run: node list.mjs\n") },
    files: { "list.mjs": LIST },
  });
  const poll = async (items: string, said: string) => {
    writeFileSync(join(t.dir, "items.txt"), items);
    writeFileSync(join(t.dir, "said.txt"), said);
    await t.look();
    return t.read((store) => store.recentPolls("weekly", 1).polls[0]);
  };
  expect(await poll("\n", "Nothing starts: 3% over it.\n")).toMatchObject({
    result: "ok",
    items: 0,
    output: "Nothing starts: 3% over it.",
  });
  const long = await poll("", `${"x".repeat(5000)} the end\n`);
  expect(long?.output).toHaveLength(4000);
  expect(long?.output).toMatch(/ the end$/);
  expect(await poll("", "")).not.toHaveProperty("output");
  const listed = await poll('{"key":"a","request":"Do it."}\n', "26% over\n");
  expect(listed).toMatchObject({ result: "ok", items: 1 });
  expect(listed).not.toHaveProperty("output");
});
