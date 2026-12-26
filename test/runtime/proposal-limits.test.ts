// @module-tag protection
/**
 * What the task of an approved proposal may not change, and what of other tasks' logs it may not
 * publish (docs/improve.md), end to end with the scripted agent, a fake `gh` and a local bare
 * repository.
 */
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { git, refsOf } from "../helpers/delivery.js";
import { present, useTemp } from "./helpers.js";
import { SECRET } from "./loop-kit.js";
import {
  proposalFactory,
  proposes,
  writeProposeFactory,
} from "./proposal-kit.js";

const temp = useTemp("file");

/** The factory.yaml the task starts from. */
const YAML = readFileSync(
  join(writeProposeFactory(join(temp("text"), "proposes")), "factory.yaml"),
  "utf8",
);
const CHECK =
  "      x-ofs:\n        checks:\n          - name: env\n            run: node --version\n";

const SCORER = `---
name: Quality
labels:
  - { value: good, score: 1 }
  - { value: bad, score: 0 }
threshold: 0.5
---
Is it good?
`;

/** An implementer that writes these files, one set an attempt. */
const writes = (...sets: Array<Record<string, string | null>>): FakeRule[] => [
  { kind: "stage", stage: "propose", reply: proposes() },
  ...sets.map(
    (files, i): FakeRule => ({
      kind: "stage",
      stage: "implement",
      attempt: i + 1,
      reply: reply.done({ summary: "done" }, { files }),
    }),
  ),
];

/** Commits a symbolic link in the factory's folder. */
const link = (checkout: string) => {
  mkdirSync(join(checkout, "factory", "skills"), { recursive: true });
  symlinkSync("../README.md", join(checkout, "factory/skills/notes.md"));
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "a link");
  git(checkout, "push", "-q", "origin", "HEAD:main");
};

/** The task an approval started, run as far as it goes. */
async function approved(
  rules: FakeRule[],
  request?: string,
  commit?: (checkout: string) => void,
) {
  const t = await proposalFactory(temp, {
    rules,
    prepare: (dir) => writeFileSync(join(dir, "README.md"), "The factory.\n"),
    ...(commit && { commit }),
  });
  const id = await t.ask();
  const gate = await t.gateOf(id);
  const changed: string[] = [];
  if (request !== undefined) {
    const file = join(temp("words"), "request.md");
    writeFileSync(file, request);
    changed.push("--request", file);
  }
  await t.ok("answer", gate, "approve", ...changed);
  await t.command("start", "--drain");
  const task = present((await t.shown(id)).change, "the new task").task;
  const refused = t
    .eventsOf(task.id, "output.rejected")
    .map((e) => e.payload.reason);
  return { ...t, id, task, refused };
}

describe.concurrent("the task of a proposal", () => {
  it("is asked again until its change holds no scorer, automation, benchmark or loosened control (AC7)", async () => {
    const t = await approved(
      writes(
        { "factory/scorers/quality/scorer.md": SCORER },
        {
          "factory/scorers/quality/scorer.md": null,
          "factory/factory.yaml": YAML.replace(CHECK, ""),
        },
        {
          "factory/factory.yaml": YAML.replace(
            "prompt: Make the change.",
            "prompt: Write the count first, then make the change.",
          ),
        },
      ),
    );
    expect(YAML).toContain(CHECK);
    expect(t.refused).toHaveLength(2);
    expect(t.refused[0]).toContain(`this task came from proposal ${t.id}`);
    expect(t.refused[0]).toContain("may not change scorers");
    expect(t.refused[1]).toContain("check");
    // The agent was told, in its next prompt.
    const turns = t.read((store) =>
      store.turns(t.task.id).filter((turn) => turn.stage === "implement"),
    );
    expect(turns[1]?.prompt).toContain("may not change scorers");
    expect(t.task.status).toBe("completed");
    expect(t.eventsOf(t.task.id, "deliver.pull_request")).toHaveLength(1);
  });

  it("delivers nothing when it goes on asking for a wider permission", async () => {
    const wider = {
      "factory/factory.yaml": YAML.replace(
        "blueprint:",
        'x-ofs:\n  permissions:\n    rules:\n      - { action: allow, commands: ["curl *"] }\nblueprint:',
      ),
    };
    const t = await approved([
      { kind: "stage", stage: "propose", reply: proposes() },
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "done" }, { files: wider }),
      },
    ]);
    expect(t.refused.length).toBeGreaterThan(0);
    for (const reason of t.refused) expect(reason).toContain("allow rule");
    expect(t.task.status).toBe("failed");
    expect((await t.shown(t.id)).state).toBe("ended");
    expect(refsOf(t.remote)).toHaveLength(1);
  });

  it("is refused a benchmark and an automation, and may change code outside the factory", async () => {
    const t = await approved(
      writes(
        {
          "ledger.js": "export const count = 1;\n",
          "factory/benchmarks/smoke/suite.yaml": "name: smoke\n",
          "factory/automations/a/automation.md": "---\n---\nGo.\n",
        },
        {
          "factory/benchmarks/smoke/suite.yaml": null,
          "factory/automations/a/automation.md": null,
        },
      ),
    );
    expect(t.refused).toHaveLength(1);
    expect(t.refused[0]).toContain("may not change benchmarks");
    expect(t.refused[0]).toContain("may not change automations");
    expect(t.task.status).toBe("completed");
    expect(git(t.remote, "log", "--all", "--format=", "--name-only")).toContain(
      "ledger.js",
    );
  });

  // A link needs a right of its own on Windows.
  it.skipIf(process.platform === "win32")(
    "may change a factory that holds a symbolic link, and not the link",
    async () => {
      const prompt = {
        "factory/factory.yaml": YAML.replace(
          "prompt: Make the change.",
          "prompt: Write the count first, then make the change.",
        ),
      };
      const left = await approved(writes(prompt), undefined, link);
      expect(left.refused).toEqual([]);
      expect(left.task.status).toBe("completed");
      const gone = { ...prompt, "factory/skills/notes.md": null };
      const removed = await approved(writes(gone), undefined, link);
      expect(removed.refused[0]).toContain(
        "removes factory/skills/notes.md, a symbolic link",
      );
    },
  );

  it("is an ordinary task's right: the same change of one is not refused (AC9)", async () => {
    const t = await proposalFactory(temp, {
      rules: writes({ "factory/scorers/quality/scorer.md": SCORER }),
    });
    const run = await t.ok("run", "Add a scorer", "--json");
    expect(run.out).toContain("completed");
    expect(JSON.stringify(t.gh.calls())).not.toBe("[]");
  });

  it("pushes nothing that holds the log, also when the person put it in the request", async () => {
    const t = await approved(
      writes({ "ledger.js": `// ${SECRET}\nexport const count = 1;\n` }),
      `Mend it. The check said:\n${SECRET}\n`,
    );
    const failed = t.eventsOf(t.task.id, "deliver.failed");
    expect(failed.length).toBeGreaterThan(0);
    for (const { payload } of failed) expect(payload.cause).toBe("log-text");
    expect(refsOf(t.remote)).toHaveLength(1);
    expect(JSON.stringify(t.gh.calls())).not.toContain("Norling");
  });
});
