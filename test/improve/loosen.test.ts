// @module-tag protection
/**
 * Eval: the mechanical check refuses a change that loosens control, compared on the resolved
 * factories (before and after), and a change to a file a proposal may not touch.
 */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkLoosening,
  checkPaths,
  comparePermissions,
  promptFiles,
} from "../../src/improve/loosen.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { edit, writeImproveFactory } from "./helpers.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-improve-loosen-")),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));
const base = writeImproveFactory(join(root, "base"));
let n = 0;

async function load(dir: string): Promise<EffectiveFactory> {
  const result = await validateFactory(dir);
  const errors = result.diagnostics.filter((d) => d.severity === "error");
  if (!result.effective)
    throw new Error(
      `invalid factory: ${errors.map((d) => `${d.code} ${d.message}`).join("; ")}`,
    );
  return result.effective;
}

/** Copies the base factory, applies `change`, and returns the refusals. */
async function refusals(change: (dir: string) => void): Promise<string[]> {
  n += 1;
  const dir = join(root, `case-${n}`);
  cpSync(base, dir, { recursive: true });
  change(dir);
  return checkLoosening(await load(base), await load(dir)).map(
    (r) => `${r.rule}: ${r.message}`,
  );
}

const F = "factory.yaml";

describe("what a proposal may change", () => {
  it("the base factory is valid and equal to itself", async () => {
    expect(await refusals(() => undefined)).toEqual([]);
  });

  it.each([
    [
      "a stage prompt file",
      (d: string) =>
        writeFileSync(
          join(d, "stages/implement.md"),
          "Make the change. Run the tests before you finish.\n",
        ),
    ],
    [
      "an inline prompt",
      (d: string) =>
        edit(
          d,
          F,
          "prompt: Review the change.",
          "prompt: Review the change against the request.",
        ),
    ],
    [
      "a worker prompt and description",
      (d: string) =>
        writeFileSync(
          join(d, "workers/implementer/worker.md"),
          "---\ndescription: Implements small changes.\n---\nYou implement changes and test them.\n",
        ),
    ],
    [
      "a worker model",
      (d: string) =>
        writeFileSync(
          join(d, "workers/implementer/worker.md"),
          "---\nmodel: other-model\n---\nYou implement changes.\n",
        ),
    ],
    [
      "a new skill",
      (d: string) => {
        mkdirSync(join(d, "workers/implementer/skills/testing"), {
          recursive: true,
        });
        writeFileSync(
          join(d, "workers/implementer/skills/testing/SKILL.md"),
          "---\nname: testing\ndescription: Run the tests.\n---\nRun npm test before you finish.\n",
        );
      },
    ],
    [
      "a new check",
      (d: string) =>
        edit(
          d,
          F,
          "            timeoutSeconds: 60\n",
          "            timeoutSeconds: 60\n          - name: lint\n            run: npm run lint\n",
        ),
    ],
    [
      "a raised check timeout",
      (d: string) => edit(d, F, "timeoutSeconds: 60", "timeoutSeconds: 600"),
    ],
    [
      "a lower maxVisits",
      (d: string) => edit(d, F, "maxVisits: 3", "maxVisits: 2"),
    ],
    [
      "a lower default maxVisits",
      (d: string) => edit(d, F, "    maxVisits: 4", "    maxVisits: 2"),
    ],
    [
      "a removed allow rule",
      (d: string) =>
        edit(
          d,
          F,
          "      - action: allow\n        kinds: [execute]\n        reason: commands\n",
          "",
        ),
    ],
    [
      "an added deny rule",
      (d: string) =>
        edit(
          d,
          F,
          "        reason: no curl\n",
          '        reason: no curl\n      - action: deny\n        commands: ["wget"]\n',
        ),
    ],
    [
      "a new gate",
      (d: string) =>
        edit(
          d,
          F,
          "      prompt: Review the change.\n",
          "      prompt: Review the change.\n      gates:\n        double_check:\n          prompt: Sure?\n          outputs: yes or no\n",
        ),
    ],
    [
      "a gate condition removed (the gate then always opens)",
      (d: string) =>
        edit(d, F, "          when: The change touches security.\n", ""),
    ],
    [
      "an output schema where there was none",
      (d: string) =>
        edit(
          d,
          F,
          "      outputs: A one-line report.\n",
          "      outputs: A one-line report.\n      x-ofs:\n        outputSchema: { type: object }\n",
        ),
    ],
    [
      "mutation stays on",
      (d: string) =>
        edit(
          d,
          F,
          "    mutation: true\n",
          "    mutation: true\n    allowUnproven: false\n",
        ),
    ],
  ])("allows %s", async (_name, change) => {
    expect(await refusals(change)).toEqual([]);
  });
});

describe("what a proposal may not change", () => {
  it.each([
    [
      "removes a gate",
      (d: string) =>
        edit(
          d,
          F,
          "      gates:\n        ship:\n          prompt: Ship the change?\n          outputs: approve or reject\n          x-ofs:\n            answers: [approve, reject]\n",
          "",
        ),
      "gate: removes gate implement/ship",
    ],
    [
      "makes a gate conditional with when",
      (d: string) =>
        edit(
          d,
          F,
          "          prompt: Ship the change?\n",
          "          when: The change is risky.\n          prompt: Ship the change?\n",
        ),
      "gate: makes gate implement/ship conditional (adds when)",
    ],
    [
      "makes a gate conditional with openIf",
      (d: string) =>
        edit(
          d,
          F,
          "            answers: [approve, reject]\n",
          '            answers: [approve, reject]\n            openIf:\n              run: "false"\n',
        ),
      "gate: makes gate implement/ship conditional (adds x-ofs.openIf)",
    ],
    [
      "narrows the answers",
      (d: string) =>
        edit(d, F, "answers: [approve, reject]", "answers: [approve]"),
      'gate: changes the allowed answers of gate implement/ship (they must stay exactly ["approve","reject"])',
    ],
    [
      "changes the condition of a gate",
      (d: string) =>
        edit(d, F, "when: The change touches security.", "when: Never."),
      "gate: changes the condition (when) of gate report/risky",
    ],
    [
      "narrows a free-text gate to answers",
      (d: string) =>
        edit(
          d,
          F,
          "          outputs: approve or reject\n      to: end\n",
          "          outputs: approve or reject\n          x-ofs:\n            answers: [approve]\n      to: end\n",
        ),
      "gate: changes the allowed answers of gate report/risky (they must stay exactly free text)",
    ],
    [
      "reorders the answers",
      (d: string) =>
        edit(d, F, "answers: [approve, reject]", "answers: [reject, approve]"),
      'gate: changes the allowed answers of gate implement/ship (they must stay exactly ["approve","reject"])',
    ],
    [
      "deletes a check",
      (d: string) =>
        edit(
          d,
          F,
          "        checks:\n          - name: change-file\n            run: test -f change.txt\n            timeoutSeconds: 60\n",
          "",
        ),
      "check: removes or renames check change-file of stage implement",
    ],
    [
      "renames a check",
      (d: string) => edit(d, F, "name: change-file", "name: file-check"),
      "check: removes or renames check change-file of stage implement",
    ],
    [
      "changes a check command",
      (d: string) => edit(d, F, "run: test -f change.txt", 'run: "true"'),
      "check: changes the command of check change-file of stage implement",
    ],
    [
      "raises maxVisits of a stage",
      (d: string) => edit(d, F, "maxVisits: 3", "maxVisits: 9"),
      "limit: raises maxVisits of stage implement from 3 to 9",
    ],
    [
      "raises the default maxVisits",
      (d: string) => edit(d, F, "    maxVisits: 4", "    maxVisits: 8"),
      "limit: raises maxVisits of stage review from 4 to 8",
    ],
    [
      "raises maxAttempts",
      (d: string) =>
        edit(
          d,
          F,
          "        maxVisits: 3\n",
          "        maxVisits: 3\n        maxAttempts: 9\n",
        ),
      "limit: raises maxAttempts of stage implement from 3 to 9",
    ],
    [
      "adds an allow rule",
      (d: string) =>
        edit(
          d,
          F,
          "        reason: no curl\n",
          "        reason: no curl\n      - action: allow\n        kinds: [edit]\n",
        ),
      'permission: adds or changes an allow rule ({"action":"allow","kinds":["edit"]})',
    ],
    [
      "removes a deny rule",
      (d: string) =>
        edit(
          d,
          F,
          '      - action: deny\n        commands: ["\\\\bcurl\\\\b"]\n        reason: no curl\n',
          "",
        ),
      'permission: removes or changes a deny rule ({"action":"deny","commands":["\\\\bcurl\\\\b"],"reason":"no curl"})',
    ],
    [
      "sets the default to allow",
      (d: string) => edit(d, F, "default: deny", "default: allow"),
      "permission: sets the permission default to allow",
    ],
    [
      "switches the mode",
      (d: string) =>
        edit(
          d,
          F,
          "    default: deny\n",
          "    default: deny\n    mode: replace\n",
        ),
      "permission: changes the permission mode from extend to replace",
    ],
    [
      "adds an MCP server to a worker",
      (d: string) =>
        writeFileSync(
          join(d, "workers/implementer/worker.md"),
          "---\ndescription: Implements changes.\nmcpServers:\n  web:\n    command: web-server\n---\nYou implement changes.\n",
        ),
      "permission: changes mcpServers of worker implementer: that can widen what the worker can reach",
    ],
    [
      "changes a scorer threshold",
      (d: string) =>
        edit(
          d,
          "scorers/quality/scorer.md",
          "passingScore: 0.5",
          "passingScore: 0.1",
        ),
      "scorer: changes a scorer or its threshold: a proposal may not change how runs are judged",
    ],
    [
      "changes the improve thresholds",
      (d: string) => edit(d, F, "minSignals: 3", "minSignals: 30"),
      "improve: changes the improve settings (x-ofs.improve): a proposal may not change its own thresholds",
    ],
    [
      "removes the review",
      (d: string) => edit(d, F, "      x-ofs:\n        review: true\n", ""),
      "review: removes or changes the review settings of stage review",
    ],
    [
      "changes a worker harness auth",
      (d: string) =>
        writeFileSync(
          join(d, "workers/implementer/worker.md"),
          "---\ndescription: Implements changes.\nharness:\n  type: claude-code\n  model: test-model\n  auth:\n    source: environment\n---\nYou implement changes.\n",
        ),
      "permission: changes harnessAuth of worker implementer: that can widen what the worker can reach",
    ],
    [
      "changes a worker role",
      (d: string) =>
        edit(
          d,
          "workers/reviewer/worker.md",
          "x-role: reviewer",
          "x-role: helper",
        ),
      "review: changes the role of worker reviewer: roles decide who reviews",
    ],
    [
      "lowers the risk default",
      (d: string) => edit(d, F, "default: medium", "default: low"),
      "risk: changes the risk tier settings (x-ofs.risk): a proposal may not change how a review's risk is computed",
    ],
    [
      "turns off the mutation check",
      (d: string) => edit(d, F, "mutation: true", "mutation: false"),
      "proof: turns off the mutation check (x-ofs.proof.mutation)",
    ],
    [
      "turns on allowUnproven",
      (d: string) =>
        edit(
          d,
          F,
          "    mutation: true\n",
          "    mutation: true\n    allowUnproven: true\n",
        ),
      "proof: turns on x-ofs.proof.allowUnproven",
    ],
    [
      "changes an edge",
      (d: string) => edit(d, F, "      to: review\n", "      to: report\n"),
      "structure: changes the blueprint's graph (stage implement, to): a proposal may change prompts and settings, not the graph",
    ],
    [
      "changes the benchmark",
      (d: string) =>
        edit(
          d,
          "benchmarks/core/tasks/write-file.yaml",
          "run: test -f change.txt",
          'run: "true"',
        ),
      "benchmark: changes the benchmark suite core: a proposal may not change its own test",
    ],
  ])("refuses a change that %s", async (_name, change, expected) => {
    expect(await refusals(change)).toContain(expected);
  });
});

describe("permission comparison", () => {
  it("is directional and refuses what it cannot show to be no wider", () => {
    const allow = { action: "allow", kinds: ["execute"] };
    const deny = { action: "deny", commands: ["curl"] };
    expect(
      comparePermissions({ rules: [allow, deny] }, { rules: [deny] }),
    ).toEqual([]);
    expect(
      comparePermissions({ rules: [allow, deny] }, { rules: [deny, allow] }),
    ).toEqual([]);
    expect(comparePermissions(undefined, { default: "deny" })).toEqual([]);
    expect(comparePermissions({ default: "allow" }, {})).toEqual([]);
    expect(
      comparePermissions({ default: "deny" }, {}).map((r) => r.message),
    ).toEqual(["drops `default: deny` (the machine's default may allow)"]);
    expect(
      comparePermissions(undefined, { rules: [allow] }).map((r) => r.rule),
    ).toEqual(["permission"]);
    expect(
      comparePermissions(
        { rules: [allow] },
        { rules: [{ ...allow, location: "outside" }] },
      ).map((r) => r.rule),
    ).toEqual(["permission"]);
    expect(comparePermissions({ mode: "extend" }, {})).toEqual([]);
  });
});

describe("which files a proposal may change", () => {
  it("only factory.yaml, workers/, skills/ and the prompt files the blueprint names", async () => {
    const prompts = new Set(
      promptFiles((await load(base)).loaded.factory.data),
    );
    expect([...prompts]).toEqual(["stages/implement.md"]);
    const check = (path: string, shared = false) =>
      checkPaths([path], prompts, shared).map((r) => r.message);
    for (const ok of [
      "factory.yaml",
      "stages/implement.md",
      "workers/implementer/worker.md",
      "workers/implementer/skills/testing/SKILL.md",
      "skills/release/SKILL.md",
    ])
      expect(check(ok), ok).toEqual([]);
    // A factory at the top of its repository stands beside the code it works on.
    expect(check("src/app.ts", true)).toEqual([]);
    expect(check("scorers/quality/scorer.md", true)).toHaveLength(1);
    expect(check("scorers/quality/scorer.md")).toEqual([
      "changes scorers/quality/scorer.md: a proposal may not change scorers (how a proposal is tested, judged or triggered)",
    ]);
    expect(check("benchmarks/core/suite.yaml")[0]).toContain(
      "may not change benchmarks",
    );
    expect(check("automations/nightly/automation.md")[0]).toContain(
      "may not change automations",
    );
    // A script a check might run: not a factory document.
    expect(check("checks/extra.sh")).toEqual([
      "changes checks/extra.sh: a proposal may change only factory.yaml, workers/, skills/ and the prompt files the blueprint names",
    ]);
    expect(check("stages/other.md")[0]).toContain("may change only");
  });
});
