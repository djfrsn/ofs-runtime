/** What `ofs validate` says of a loop it refuses: the value, and what is allowed (docs/improve.md). */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import { sourceProblems } from "../../src/load/rules/watch.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const FULL = fileURLToPath(new URL("../fixtures/full", import.meta.url));

/** The messages of the full factory whose `nightly` automation has this `x-ofs`. */
async function said(xofs: string): Promise<string[]> {
  const dir = join(temp("factory"), "full");
  cpSync(FULL, dir, { recursive: true });
  const file = join(dir, "automations", "nightly", "automation.md");
  const text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(/^---\n/, `---\nx-ofs: ${xofs}\n`));
  const { diagnostics } = await validateFactory(dir, { offline: true });
  return diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => d.message);
}

describe("a loop that is refused", () => {
  it.each([
    ["{ loop: healing }", /"healing"; allowed: self-improvement, qa$/],
    [
      "{ poll: { watch: { problems: slow } } }",
      /"slow"; allowed: any, kickback, retried, reopened, cancelled, check-failed, /,
    ],
    [
      "{ poll: { watch: { problems: check-failed, at: ghost } } }",
      /"ghost"; allowed: .*code/,
    ],
    [
      "{ poll: { watch: { grades: ghost } } }",
      /scorers\/ghost\/; allowed: .*code-quality/,
    ],
    [
      "{ poll: { watch: { grades: code-quality, at: ghost } } }",
      /code-quality grades no stage named "ghost"/,
    ],
    [
      "{ poll: { run: ./list.sh, watch: { problems: check-failed } } }",
      /both `run` \("\.\/list\.sh"\) and `watch` .*exactly one/,
    ],
  ])("%s names the value and what is allowed (AC5)", async (xofs, message) => {
    const messages = await said(xofs);
    expect(messages.join("\n")).toMatch(new RegExp(message.source, "m"));
  });

  it("takes any problem at once, and says nothing against it", async () => {
    expect(await said("{ poll: { watch: { problems: any } } }")).toEqual([]);
  });

  it("says that neither a command nor a watch is there", () => {
    expect(sourceProblems({}, "a.md").map((d) => d.code)).toEqual([
      "automations/poll-without-command",
    ]);
  });
});
