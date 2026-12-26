// @module-tag ordinary
/**
 * How a person says which agent does the work, from the env file to the turns of a task: the first
 * of `OFS_HARNESSES`, `defaultHarness` of the machine config without a variable, and for one
 * version the two old variables. Each runs the sample factory as `one-harness.test.ts` does, where
 * `OFS_OPENCODE_MODEL` alone is the machine with OpenCode.
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { homeWith, ranOn, runSample, type Agent } from "./one-harness-kit.js";

const BOTH: Agent[] = ["codex", "claude-code"];
const CODEX_FIRST = [
  ["plan", "codex", "gpt-6.1-terra"],
  ["implement", "codex", "gpt-6.3-astra"],
  ["review", "claude-code", "sonnet"],
  ["report", "codex", "gpt-6.1-terra"],
];

type Ran = Awaited<ReturnType<typeof runSample>>;

/** The lines of `ofs doctor` on the old variables. */
const old = ({ checks }: Ran) =>
  checks.filter(({ check }) => check.startsWith("variable "));

/** The agents of every stage, each once. */
const agentsOf = ({ calls }: Ran) => [
  ...new Set(ranOn(calls).map(([, type]) => type)),
];

describe.skipIf(process.platform === "win32")(
  "the agent that does the work",
  () => {
    it("is the first of OFS_HARNESSES, with nothing else set", async () => {
      const home = homeWith(BOTH, [], "OFS_HARNESSES=codex,claude-code\n");
      const ran = await runSample(home, BOTH, "detected: OFS_HARNESSES is set");
      expect(ranOn(ran.calls)).toEqual(CODEX_FIRST);
      expect(old(ran)).toEqual([]);
    });

    it("is defaultHarness of the machine config when no variable is set", async () => {
      const home = homeWith(["codex"], [], "# nothing\n");
      appendFileSync(join(home, "config.yaml"), "defaultHarness: codex\n");
      const why = "defaultHarness in the machine config";
      const ran = await runSample(home, ["codex"], why);
      expect(agentsOf(ran)).toEqual(["codex"]);
      expect(ran.created).toEqual({ type: "codex", source: "configured" });
    });

    it("is still the one OFS_DEFAULT_HARNESS names, and ofs doctor shows the line to write", async () => {
      const home = homeWith(
        BOTH,
        [],
        "OFS_HARNESSES=claude-code,codex\nOFS_DEFAULT_HARNESS=codex\n",
      );
      const ran = await runSample(home, BOTH, "OFS_DEFAULT_HARNESS names it");
      expect(ranOn(ran.calls)).toEqual(CODEX_FIRST);
      expect(old(ran)).toEqual([
        {
          status: "warn",
          check: "variable OFS_DEFAULT_HARNESS",
          detail:
            "works for one version; write OFS_HARNESSES=codex,claude-code in its place and in place of the OFS_HARNESSES you have",
        },
      ]);
    });

    it("is still opencode with OFS_USE_OPENCODE, and ofs doctor shows the line that is enough", async () => {
      const home = homeWith(
        ["opencode"],
        [],
        "OFS_USE_OPENCODE=1\nOFS_OPENCODE_MODEL=local/made-up-model\n",
      );
      const why = "detected: OFS_USE_OPENCODE is set";
      const ran = await runSample(home, ["opencode"], why);
      expect(agentsOf(ran)).toEqual(["opencode"]);
      expect(old(ran)).toEqual([
        {
          status: "warn",
          check: "variable OFS_USE_OPENCODE",
          detail:
            "works for one version; remove it and keep the line OFS_OPENCODE_MODEL=..., which alone sets opencode up",
        },
      ]);
    });
  },
);
