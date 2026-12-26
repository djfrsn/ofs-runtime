// @module-tag protection
/** A proposal may not change what a review sends back: `x-ofs.review`, and the text of its rules file. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { checkLoosening } from "../../src/improve/loosen.js";
import { validateFactory } from "../../src/load/index.js";
import { present } from "../runtime/helpers.js";
import { edit, writeImproveFactory } from "./helpers.js";

const root = mkdtempSync(join(tmpdir(), "ofs-improve-rules-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A copy of the factory whose review goes by this rules file. */
async function withRules(name: string, text: string) {
  const dir = writeImproveFactory(join(root, name));
  writeFileSync(join(dir, "rules.md"), text);
  edit(
    dir,
    "factory.yaml",
    "        review: true\n",
    "        review: { rules: rules.md }\n",
  );
  return present((await validateFactory(dir)).effective, "the factory");
}

it("a review's rules may not change, nor the text of their file", async () => {
  const was = await withRules(
    "strict",
    "---\nsendsBack: [{ name: slow, means: it is slow }]\n---\n",
  );
  const is = await withRules("loose", "---\nsendsBack: []\n---\n");
  expect(checkLoosening(was, was)).toEqual([]);
  expect(checkLoosening(was, is).map((r) => r.rule)).toEqual(["review"]);
});
