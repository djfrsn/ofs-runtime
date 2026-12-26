// @module-tag protection
/**
 * The facts by which a change lands without a person's answer (`factory/ship/facts.mjs`;
 * docs/delivery.md, "What lands without an answer"): each on a made-up log, what a change does to the
 * guards and the tests in a small repository, and the list. A task of the factory from its request to
 * its landing is in `test/runtime/own-factory-ship.test.ts`, and who planned a task that the queue
 * started in `ship-planned.test.ts`.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  type Change,
  factsOf,
  GUARDED_FILES,
  GUARDED_FOLDERS,
  isGuarded,
  listOf,
  listText,
  type LogEvent,
  MOST_FILES,
} from "../../factory/ship/facts.mjs";
import { git } from "../helpers/delivery.js";
import { commitAgain } from "../helpers/repo-again.js";
import { copyRepo } from "../helpers/repo-template.js";

const ROOT = resolve(import.meta.dirname, "../..");
const SCRIPT = join(ROOT, "factory/ship/facts.mjs");
const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

const REVIEWED = "a".repeat(40);
const MERGED = "b".repeat(40);
const DAY = Date.parse("2026-03-30T00:00:00Z");

const paths = (count: number) =>
  Array.from({ length: count }, (_, n) => `src/${n}.ts`);
type Payload = LogEvent["payload"];
let minute = 0;
const event = (type: string, payload: Payload = {}, stage?: string) => ({
  id: `e-${minute}`,
  type,
  time: new Date(DAY + minute++ * 60_000).toISOString(),
  payload,
  ...(stage !== undefined && { stage }),
});
const ended = (stage: string, outputs: Payload) =>
  event("output.accepted", { outputs }, stage);
const finding = (more: Payload = {}) => ({
  file: "src/a.ts",
  line: 3,
  severity: "low",
  description: "a word",
  blocks: "none",
  ...more,
});
const PERSON = { kind: "person", name: "alex", via: "cli" };

/** What a test changes of the log of an approved change. */
interface Made {
  created?: Payload;
  reviewer?: Payload;
  review?: Payload;
  reviewed?: string;
  before?: LogEvent[];
  after?: LogEvent[];
}

/** The log of a change that was reviewed, took in main and was pushed as `delivered`. */
const logWith = (
  made: Made = {},
  delivered = MERGED,
  reviewed = REVIEWED,
): LogEvent[] => [
  event("task.created", {
    criteria: [{ id: "AC1", text: "It works." }],
    actor: PERSON,
    ...made.created,
  }),
  ...(made.before ?? []),
  event("stage.started", { headCommit: reviewed }, "review"),
  event(
    "review.assigned",
    { independence: "different-model", ...made.reviewer },
    "review",
  ),
  ended("review", {
    verdict: "approved",
    criteria: [{ id: "AC1", met: true, evidence: "seen" }],
    findings: [finding()],
    ...made.review,
  }),
  event("deliver.synced", {
    outcome: "merged",
    head: made.reviewed ?? reviewed,
    merged: delivered,
  }),
  event("deliver.pushed", { commit: delivered }),
  ended("deliver", {}),
  ...(made.after ?? []),
];

const CHANGE: Change = {
  head: MERGED,
  clean: true,
  files: ["src/a.ts"],
  guarded: [],
  weaker: [],
};

/** Why a person is asked; null when nobody is. */
const why = (made: Made, change: Partial<Change> = {}) =>
  factsOf(logWith(made), { ...CHANGE, ...change }).why;

describe("the facts of a change, by its log", () => {
  it("AC1: ask nobody for an approved change with low notes, and name each fact that holds", () => {
    const found = factsOf(logWith(), CHANGE);
    expect(found).toMatchObject({ asks: false, why: null, findings: 1 });
    expect(found.facts).toEqual(
      [
        "review",
        "findings",
        "criteria",
        "guards",
        "tests",
        "returns",
        "starter",
        "size",
      ].map((fact) => ({ fact, holds: true })),
    );
  });

  it("ask when the last review does not carry the delivered commit", () => {
    expect(why({ review: { verdict: "changes_requested" } })).toBe(
      "its last review did not approve it",
    );
    const same = { independence: "same-model-new-session" };
    expect(why({ reviewer: same })).toContain("no reviewer of another model");
    const other = "the delivered commit is not the reviewed one";
    expect(why({ reviewed: "c".repeat(40) })).toBe(other);
    expect(why({}, { head: "c".repeat(40) })).toBe(other);
    expect(why({}, { clean: false })).toBe(other);
    expect(
      why({ after: [event("stage.started", { headCommit: null }, "review")] }),
    ).toBe("its last review has not ended");
    expect(factsOf([], CHANGE).why).toBe("no review is recorded");
  });

  it("AC2: ask for a finding of medium or higher, and for one of security at any severity", () => {
    const asks = (more: Payload) =>
      why({ review: { findings: [finding(), finding(more)] } });
    expect(asks({ severity: "medium" })).toBe(
      "its review has a finding of severity medium (src/a.ts:3)",
    );
    expect(asks({ severity: "high" })).toContain("severity high");
    expect(asks({ category: "security" })).toBe(
      "its review has a finding of category security (src/a.ts:3)",
    );
    expect(asks({ category: "looks" })).toBeNull();
  });

  it("ask for a criterion the review does not record as met, also one an answer added", () => {
    const open = { id: "AC1", met: false, evidence: "not seen" };
    expect(why({ review: { criteria: [open] } })).toBe(
      "AC1 is not recorded as met",
    );
    const two = ["AC1", "AC2"].map((id) => ({ id, text: "It works." }));
    const before = [event("gate.answered", { criteria: two })];
    expect(why({ before })).toBe("AC2 is not recorded as met");
  });

  it("AC4: ask after a landing sent it back, a visit limit and a message nobody answered", () => {
    for (const result of ["broken", "failed", "behind"])
      expect(why({ before: [ended("land", { result })] })).toBe(
        "the landing sent it back before",
      );
    // Who sent it back sees what became of it (the commit may even be the same).
    const answered = (gate: string, choice: string) =>
      why({ before: [event("gate.answered", { gate, choice })] });
    expect(answered("ship", "rework")).toBe(
      "it was sent back at the ship gate before",
    );
    expect(answered("blocked", "go-on")).toBeNull();
    const accept = { atVisitLimit: { answer: "accept" } };
    expect(why({ before: [event("edge.chosen", accept)] })).toBe(
      "it was accepted at a visit limit",
    );
    const sent = event("message.sent", { to: "implementer", text: "Wait." });
    expect(why({ after: [sent] })).toBe(
      "a message to its implementer is not answered yet",
    );
    const got = event("message.delivered", { messages: [sent.id] });
    expect(why({ after: [sent, got] })).toBeNull();
  });

  it("AC4: ask for a task that no person, delegate or small finding started", () => {
    const by = (created: Payload) => why({ created });
    const poll = { kind: "runtime", name: "runtime", via: "poll" };
    const automation = (name: string) => ({
      trigger: { automation: name, key: "k" },
      actor: poll,
    });
    expect(by(automation("small-findings"))).toBeNull();
    expect(by({ actor: { ...PERSON, kind: "delegate" } })).toBeNull();
    for (const name of ["self-healing", "issues"])
      expect(by(automation(name))).toBe(`the automation ${name} started it`);
    // An agent's session outside any task is the person's own, as for the runtime.
    expect(by({ actor: { ...PERSON, kind: "agent" } })).toBeNull();
    for (const kind of ["person", "agent"])
      expect(by({ actor: { ...PERSON, kind, ofTask: true } })).toBe(
        "another task started it",
      );
    const nobody = "its log names nobody who started it";
    expect(by({ actor: poll })).toBe(nobody);
    expect(by({ actor: undefined })).toBe(nobody);
    const marked = (type: string) => why({ before: [event(type)] });
    expect(marked("complaint.fix_started")).toContain("complaints");
    expect(marked("task.from_proposal")).toContain("a proposal");
  });

  it("ask above forty files", () => {
    expect(why({}, { files: paths(MOST_FILES) })).toBeNull();
    expect(why({}, { files: paths(MOST_FILES + 1) })).toBe(
      "it changes 41 files, and 40 is the most",
    );
  });
});

describe("the guards", () => {
  it("AC3: are the files that decide, in any folder where a name says it", () => {
    for (const path of [
      "factory/stages/review.md",
      "src/harness/permissions.ts",
      "src/exec/turn-guard.ts",
      "src/registry/turn-guard-git.ts",
      "src/cli/actions/answer.ts",
      "src/ui/server/http.ts",
      "src/ui/server/loopback.ts",
      "src/runtime/human.ts",
      "app/package.json",
      "app/package-lock.json",
      "tsconfig.build.json",
      "app/vitest.config.ts",
      "eslint.config.js",
      "CLAUDE.md",
      "docs/Security.md",
    ])
      expect(isGuarded(path), path).toBe(true);
    for (const path of ["src/exec/executor.ts", "docs/cli.md", "app/src/a.tsx"])
      expect(isGuarded(path), path).toBe(false);
  });

  it("are all there: one that was moved is named here again", () => {
    for (const path of [...GUARDED_FOLDERS, ...GUARDED_FILES])
      expect(existsSync(join(ROOT, path)), path).toBe(true);
  });
});

/** In two parts: Vitest reads the tag anywhere in a file. */
const tagged = (group: string, body = "") =>
  `// @module${"-tag"} ${group}\n${body}`;

/** A repository whose newest commit is the task's, and the script run in it with this log. */
function task(files: Record<string, string>, gone?: string) {
  const dir = mkdtempSync(join(tmpdir(), "ofs-ship-facts-"));
  folders.push(dir);
  const repo = copyRepo(join(dir, "repo"), {
    "src/a.ts": "export const a = 1;\n",
    "test/a.test.ts": tagged("ordinary"),
    "test/guard.test.ts": tagged("protection"),
  });
  const base = git(repo, "rev-parse", "HEAD");
  if (gone !== undefined) {
    git(repo, "rm", "-q", gone);
    git(repo, "commit", "-q", "-m", "gone");
  }
  commitAgain(repo, files, "Change it");
  // A setting of the checkout that writes codes into every diff.
  git(repo, "config", "color.ui", "always");
  const head = git(repo, "rev-parse", "HEAD");
  const log = join(dir, "log.jsonl");
  const program = join(dir, "ofs.mjs");
  writeFileSync(
    program,
    `import { readFileSync } from "node:fs";\nprocess.stdout.write(readFileSync(${JSON.stringify(log)}, "utf8"));\n`,
  );
  const run = `"${process.execPath}" "${program}"`;
  writeFileSync(join(dir, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(dir, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${dir}${delimiter}${process.env["PATH"] ?? ""}`;
  const events = logWith({}, head);
  const outputs = join(dir, "outputs.json");
  const script = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    writeFileSync(log, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: path,
        Path: path,
        OFS_TASK_ID: "t-ship01",
        OFS_TASK_BASE: base,
        OFS_OUTPUTS_FILE: outputs,
        SHIP_UNASKED: "on",
        ...env,
      },
    });
  };
  return {
    /** The stage `ship_facts`: what it recorded, which the log then holds. */
    record: (env: NodeJS.ProcessEnv = {}) => {
      const ran = script(["--record"], env);
      expect(ran.status, ran.stderr).toBe(0);
      const recorded = JSON.parse(readFileSync(outputs, "utf8"));
      events.push(ended("ship_facts", recorded));
      return recorded;
    },
    /** What the gate asks. */
    asks: (env: NodeJS.ProcessEnv = {}) => script([], env).status !== 0,
    line: () => script(["--why"]).stdout.trim(),
  };
}

const MORE = { "src/a.ts": "export const a = 2;\n" };

describe("the script in a task's worktree", () => {
  it("AC1: records that every fact holds, and says to the gate that nobody has to be asked", () => {
    const t = task({ ...MORE, "test/a.test.ts": tagged("ordinary", "// 1\n") });
    // Not before the stage has recorded it.
    expect(t.asks()).toBe(true);
    expect(t.record()).toMatchObject({
      on: true,
      asks: false,
      why: null,
      line: null,
      files: ["src/a.ts", "test/a.test.ts"],
    });
    expect(t.asks()).toBe(false);
    expect(t.line()).toBe("");
    // What cannot be read does not hold.
    expect(t.asks({ OFS_TASK_BASE: "" })).toBe(true);
    expect(t.asks({ OFS_TASK_ID: "" })).toBe(true);
  });

  it("AC3: asks for a guard, a deleted test and a weakened one, and says which", () => {
    const says = (files: Record<string, string>, gone?: string) => {
      const t = task(files, gone);
      const { why: said } = t.record();
      expect(t.asks(), said).toBe(true);
      expect(t.line()).toBe(`Not landed on its review alone: ${said}`);
      return said;
    };
    expect(says({ "scripts/a.mjs": "// 1\n" })).toBe(
      "it touches a guard: scripts/a.mjs",
    );
    expect(says({ "test/guard.test.ts": tagged("protection", "// 1\n") })).toBe(
      "it touches a guard: test/guard.test.ts",
    );
    // Its group before the change counts too.
    expect(says({ "test/guard.test.ts": tagged("ordinary") })).toBe(
      "it touches a guard: test/guard.test.ts",
    );
    expect(says(MORE, "test/a.test.ts")).toBe("it deletes test/a.test.ts");
    expect(
      says({ "test/a.test.ts": tagged("ordinary", 'it.skip("x");\n') }),
    ).toBe("it adds .skip in test/a.test.ts");
  });

  it("AC7: asks for every change when the rule is turned off, and says so", () => {
    const t = task(MORE);
    expect(t.record({ SHIP_UNASKED: "off" })).toMatchObject({
      on: false,
      asks: true,
      why: expect.stringContaining("the rule is turned off"),
    });
    // The gate goes by what the stage recorded, whatever its own environment says.
    expect(t.asks()).toBe(true);
    expect(t.line()).toContain("the rule is turned off");
  });
});

describe("the list", () => {
  const facts = factsOf(logWith(), CHANGE);
  const landed = (open: boolean, commit: string, recorded: Payload) => [
    ended("ship_facts", recorded),
    event("gate.evaluated", { gate: "ship", open }, "ship"),
    ended("land", { result: "merged", commit }),
  ];
  const logs = new Map<string, LogEvent[]>(
    Object.entries({
      "t-first": landed(false, REVIEWED, { ...facts }),
      "t-asked": landed(true, REVIEWED, { ...facts, asks: true }),
      "t-old": landed(false, REVIEWED, {}),
      "t-second": landed(false, MERGED, { ...facts, files: ["src/b.ts"] }),
    }),
  );
  const tasks = [...logs].map(([id, log]) => ({
    id,
    ticket: `X-${id.slice(2)}`,
    updatedAt: log.at(-1)?.time ?? "",
  }));
  const readLog = (id: string) => logs.get(id) ?? [];

  it("AC6: shows what landed unasked with the facts that held, newest first", () => {
    const found = listOf(tasks, readLog, DAY);
    expect(found.map(({ task: id }) => id)).toEqual(["t-second", "t-first"]);
    const text = listText(found, 7);
    expect(text).toMatch(/^2 changes landed unasked in the last 7 days\n/);
    expect(text).toContain("X-second t-second\n  on its review; commit bbbbbb");
    expect(text).toContain(
      "held: review, findings, criteria, guards, tests, returns, starter, size",
    );
    expect(text).toContain("findings of the review: 1");
    expect(text).toContain("files (1): src/b.ts");
    expect(listOf(tasks, readLog, DAY + 86_400_000)).toEqual([]);
  });
});
