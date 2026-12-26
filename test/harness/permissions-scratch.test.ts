// @module-tag protection
/**
 * Where a turn may work outside the workspace: the task's scratch folder and the machine's
 * temporary folder, for each kind of turn (docs/harness.md, "The scratch folder"). The places are
 * made-up paths laid out as in a run, and native ones, so the same cases hold on Windows.
 */
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { openScratch } from "../../src/exec/scratch.js";
import { SCRATCH_HINT } from "../../src/model/commands.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

const HOME = path.resolve("/srv/user/.ofs");
const TASKS = path.join(HOME, "factories", "web-1a2b3c4d", "workspaces");
const TASK = path.join(TASKS, "t-abc123");
const WORKTREE = path.join(TASK, "web");
const SCRATCH = path.join(TASK, ".scratch");
const POLICY = defaultPermissionPolicy({ OFS_HOME: HOME });

type Turn = Parameters<typeof decideTurnPermission>[2];
const STAGE: Turn = { kind: "stage", scratch: SCRATCH };
/** The stage turns that may not change the task's files. */
const HELD: Turn[] = [
  { ...STAGE, review: true },
  { ...STAGE, deliver: true },
  { ...STAGE, readOnly: true },
];

const PLACES = {
  worktree: path.join(WORKTREE, "src", "a.ts"),
  scratch: path.join(SCRATCH, "old", "src", "a.ts"),
  "the scratch folder's top": path.join(SCRATCH, "x.json"),
  "/tmp": path.resolve("/tmp/ofs-bench/x.mjs"),
  "the system's temporary folder": path.join(tmpdir(), "ofs-bench", "x.mjs"),
  "another task's worktree": path.join(TASKS, "t-other", "web", "a.ts"),
  "another task's scratch": path.join(TASKS, "t-other", ".scratch", "a.ts"),
  "the task's manifest": path.join(TASK, ".ofs-workspace.json"),
  "the home": path.join(HOME, "config.yaml"),
  "the user's checkout": path.resolve("/srv/user/code/web/src/a.ts"),
};
/** The first of them are the task's to use, and the two after them its to read. */
const OWN = Object.keys(PLACES).slice(0, 5);
const READ = Object.keys(PLACES).slice(0, 7);

function ask(asked: Partial<PermissionQuery>, by: Turn, policy = POLICY) {
  const query = { kind: "other", title: "", paths: [], workspace: WORKTREE };
  return decideTurnPermission(policy, { ...query, ...asked }, by);
}
const run = (command: string, by: Turn) =>
  ask({ kind: "execute", command, paths: commandPaths(command) }, by);
const allowedPlaces = (kind: string, by: Turn) =>
  Object.entries(PLACES).flatMap(([name, file]) =>
    ask({ kind, paths: [file] }, by).action === "allow" ? [name] : [],
  );

describe("each kind of turn in each place", () => {
  it("a stage's turn reads and changes files in its worktree, its scratch folder and the temporary folder", () => {
    for (const kind of ["read", "search"])
      expect(allowedPlaces(kind, STAGE), kind).toEqual(READ);
    for (const kind of ["edit", "delete", "move"])
      expect(allowedPlaces(kind, STAGE), kind).toEqual(OWN);
  });

  it("a review, a delivering and a read-only turn do too, but change nothing in the worktree", () => {
    for (const by of HELD) {
      expect(allowedPlaces("read", by)).toEqual(READ);
      for (const kind of ["edit", "delete", "move"])
        expect(allowedPlaces(kind, by), kind).toEqual(OWN.slice(1));
      // Moving a file out of the worktree changes it.
      const paths = [PLACES.worktree, PLACES.scratch];
      expect(ask({ kind: "move", paths }, by).action).toBe("deny");
      expect(ask({ kind: "edit" }, by).action).toBe("deny");
    }
  });

  it("an edge, a gate and a judge turn stay as they are", () => {
    for (const kind of ["edge", "gate", "judge"] as const) {
      const by: Turn = { kind, scratch: SCRATCH };
      expect(allowedPlaces("read", by)).toEqual(["worktree"]);
      expect(allowedPlaces("edit", by)).toEqual([]);
      expect(run("ls", by)).toEqual(run("ls", { kind }));
    }
  });

  it("a turn without a scratch folder has neither place", () => {
    expect(allowedPlaces("edit", { kind: "stage" })).toEqual(["worktree"]);
  });
});

describe("commands (AC1)", () => {
  it("a reviewer builds, measures and tidies a copy in its scratch folder", () => {
    for (const command of [
      `git worktree add --detach ${SCRATCH}/old HEAD~1 && cd ${SCRATCH}/old && npm ci`,
      `cp -R . ${SCRATCH}/new && npx vitest run --root ${SCRATCH}/new`,
      `node bench.mjs > ${SCRATCH}/old.txt 2>&1; echo exit $?`,
      'rm -rf $OFS_SCRATCH/old && mv ${OFS_SCRATCH}/new.txt "$OFS_SCRATCH"/kept.txt',
      "node bench.mjs > $TMPDIR/out.txt",
      "node bench.mjs > /tmp/out.txt && rm -rf /tmp/ofs-bench",
      "rm -rf ../.scratch/old",
    ])
      for (const by of [STAGE, ...HELD])
        expect([command, run(command, by).action]).toEqual([command, "allow"]);
  });

  it("no variable leads out of the folder", () => {
    for (const command of [
      "rm -rf $OFS_SCRATCH_OLD/x",
      "rm -rf ${OFS_SCRATCH%/*}",
      "OFS_SCRATCH=/srv; rm -rf $OFS_SCRATCH/user",
      "rm -rf $HOME/x",
    ])
      expect([command, run(command, STAGE).action]).toEqual([command, "deny"]);
    // The way back out of the folder, by path: a command's is read so on POSIX alone.
    const paths = [`${SCRATCH}/../../t-other/web/a.ts`];
    expect(ask({ kind: "delete", paths }, STAGE).action).toBe("deny");
  });

  it("$TMPDIR is the folder the machine's config names for the agent, when it names one", () => {
    const tmpdirs = path.resolve("/srv/agent-tmp");
    const by: Turn = { ...STAGE, tmpdir: tmpdirs };
    expect(run("rm -rf $TMPDIR/x", by).action).toBe("allow");
    const edit = { kind: "edit", paths: [path.join(tmpdirs, "x")] };
    expect(ask(edit, by).action).toBe("allow");
    expect(ask(edit, STAGE).action).toBe("deny");
    // One folder up is not in it, as it would be if the variable were read as the scratch folder.
    const up = `rm -rf $TMPDIR/../user/code`;
    if (process.platform !== "win32") expect(run(up, by).action).toBe("deny");
  });

  it("the other rules hold in the folder as anywhere", () => {
    expect(run(`cd ${SCRATCH}/old && git push`, STAGE)).toMatchObject({
      action: "deny",
      reason: "pushing is the runtime’s job, not the agent’s",
    });
    const { policy } = applyPolicyOverride(POLICY, {
      rules: [{ action: "deny", kinds: ["edit"], paths: ["\\.key$"] }],
    });
    const paths = [path.join(SCRATCH, "a.key")];
    expect(ask({ kind: "edit", paths }, STAGE, policy).action).toBe("deny");
  });
});

describe("what stays refused says where the folder is (AC5)", () => {
  const hint = `${SCRATCH_HINT}${SCRATCH}`;

  it("for a file tool, in every place that is not the task's", () => {
    for (const by of [STAGE, ...HELD])
      for (const [name, file] of Object.entries(PLACES).slice(OWN.length)) {
        const { action, reason } = ask({ kind: "edit", paths: [file] }, by);
        expect([name, action]).toEqual([name, "deny"]);
        expect(reason.endsWith(hint), reason).toBe(true);
      }
  });

  it("for a command that names such a place", () => {
    for (const command of [
      `echo x > ${PLACES["another task's worktree"]}`,
      `rm ${PLACES["another task's scratch"]}`,
      `cat ${PLACES["the task's manifest"]}`,
      `rm ${PLACES["the home"]}`,
      "rm -rf /srv/user/code/web/src",
      "rm $HOME/.ofs/config.yaml",
    ]) {
      const { action, reason } = run(command, STAGE);
      expect([command, action]).toEqual([command, "deny"]);
      expect(reason.endsWith(hint), reason).toBe(true);
    }
  });

  it("for a review's edit of the worktree, with the reason it always had", () => {
    const paths = [PLACES.worktree];
    expect(ask({ kind: "edit", paths }, { ...STAGE, review: true })).toEqual({
      action: "deny",
      by: "turn",
      reason: `a review stage's turn does not change files: it reports findings and the implementer makes the changes${hint}`,
    });
  });
});

/** A home with a task's workspace folder and its worktree, on disk. */
function places() {
  const temp = tempDir("scratch");
  onTestFinished(temp.cleanup);
  const task = path.join(temp.dir, "workspaces", "t-1");
  const work = path.join(task, "app");
  mkdirSync(work, { recursive: true });
  return { dir: temp.dir, task, work };
}

describe("on disk", () => {
  it("a home below the temporary folder is still the home, and its worktree still the task's", () => {
    const { dir, task, work } = places();
    const scratch = openScratch(path.join(task, ".scratch"));
    const policy = defaultPermissionPolicy({ OFS_HOME: dir });
    const by: Turn = { kind: "stage", review: true, scratch };
    const edit = (file: string) =>
      ask({ kind: "edit", paths: [file], workspace: work }, by, policy).action;
    expect(edit(path.join(scratch, "a.txt"))).toBe("allow");
    expect(edit(path.join(work, "a.txt"))).toBe("deny");
    expect(edit(path.join(dir, "config.yaml"))).toBe("deny");
  });

  it("a link in the folder does not make the worktree writable for a review", () => {
    const { work, task } = places();
    const scratch = openScratch(path.join(task, ".scratch"));
    symlinkSync(work, path.join(scratch, "link"), "junction");
    const paths = [path.join(scratch, "link", "a.txt")];
    const by: Turn = { kind: "stage", review: true, scratch };
    const asked = { kind: "edit", paths, workspace: work };
    expect(ask(asked, by).action).toBe("deny");
  });

  it("the agent's process has its temporary folder in it, unless the machine names one (AC4)", async () => {
    const { dir, task, work } = places();
    const scratch = openScratch(path.join(task, ".scratch"));
    const spy = path.join(dir, "spy.mjs");
    const said = path.join(dir, "said.json");
    writeFileSync(
      spy,
      `import { tmpdir } from "node:os";
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(said)}, JSON.stringify([process.env.OFS_SCRATCH, tmpdir(), process.env.GIT_OPTIONAL_LOCKS]));
`,
    );
    const seen = async (env: Record<string, string>) => {
      const adapter = mockAdapter(path.join(dir, "state"), {}, env);
      adapter.args = ["--import", pathToFileURL(spy).href, ...adapter.args];
      const driver = new AcpAgentDriver({ adapters: { mock: adapter } });
      try {
        // An edge turn may start the process that a stage's turn then uses.
        await driver.runTurn(turn(work, "hello", { kind: "edge", scratch }));
        const file = path.join(scratch, "notes.txt");
        const asked = turn(work, `@tool edit ${file}`, { scratch });
        expect((await driver.runTurn(asked)).text).toBe("ALLOWED");
      } finally {
        await driver.close();
      }
      return readFileSync(said, "utf8");
    };
    // Its git does without optional locks too, unless the machine's config says otherwise.
    expect(await seen({})).toBe(JSON.stringify([scratch, scratch, "0"]));
    const own = homedir();
    const named = { TMPDIR: own, TEMP: own, TMP: own, GIT_OPTIONAL_LOCKS: "1" };
    expect(await seen(named)).toBe(JSON.stringify([scratch, own, "1"]));
  });
});
