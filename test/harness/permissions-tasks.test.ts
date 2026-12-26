// @module-tag protection
/**
 * The files of the factory's other tasks (docs/harness.md, "The files of other tasks"): a stage's
 * turn reads them, with its file tools and with commands, and changes none; what the runtime keeps
 * beside them, and every other factory, stays closed. On a home laid out on disk as in a run.
 */
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openScratch } from "../../src/exec/scratch.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import {
  defaultPermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

type Turn = Parameters<typeof decideTurnPermission>[2];

let temp: ReturnType<typeof tempDir>;
/** The home as the environment names it: on macOS below a link, as the temporary folder is. */
let home: string;
let factory: string;
let worktree: string;
let scratch: string;
let other: string;
/** A task without worktrees, and its scratch folder. */
let plain: string;
let plainScratch: string;

function file(...parts: string[]): string {
  const at = path.join(...parts);
  mkdirSync(path.dirname(at), { recursive: true });
  writeFileSync(at, "x\n");
  return at;
}

beforeEach(() => {
  temp = tempDir("tasks");
  // On Windows in the long form, in which the runtime gives an agent its folders.
  const dir = path.sep === "/" ? temp.dir : realpathSync.native(temp.dir);
  home = path.join(dir, ".ofs");
  factory = path.join(home, "factories", "web-1a2b3c4d");
  const tasks = path.join(factory, "workspaces");
  worktree = path.join(tasks, "t-own", "web");
  other = path.join(tasks, "t-other");
  plain = path.join(tasks, "t-plain");
  plainScratch = path.join(factory, "scratch", "t-plain");
  for (const task of [path.join(tasks, "t-own"), other]) {
    file(task, ".ofs-workspace.json");
    file(task, "web", "src", "a.ts");
    file(task, ".scratch", "notes.txt");
  }
  file(plain, "report.md");
  file(plainScratch, "notes.txt");
  file(factory, "state.db");
  file(home, "config.yaml");
  file(home, "runtime.db");
  file(home, "factories", "app-5e6f", "workspaces", "t-1", "app", "a.ts");
  scratch = openScratch(path.join(tasks, "t-own", ".scratch"));
});
afterEach(() => temp.cleanup());

/** An implementing turn, and the three that may not change the task's files. */
const stages = (): Turn[] => [
  { kind: "stage", scratch },
  { kind: "stage", scratch, review: true },
  { kind: "stage", scratch, deliver: true },
  { kind: "stage", scratch, readOnly: true },
];

function ask(asked: Partial<PermissionQuery>, by: Turn): string {
  const policy = defaultPermissionPolicy({ OFS_HOME: home });
  const query = { kind: "other", title: "", paths: [], workspace: worktree };
  return decideTurnPermission(policy, { ...query, ...asked }, by).action;
}
const run = (command: string, by: Turn) =>
  ask({ kind: "execute", command, paths: commandPaths(command) }, by);

/** What the task beside this one made. */
const readable = () => [
  path.join(other, "web", "src", "a.ts"),
  path.join(other, "web"),
  path.join(other, ".scratch", "notes.txt"),
  path.join(other, ".scratch"),
  path.join(plain, "report.md"),
  plain,
  path.join(plainScratch, "notes.txt"),
];
/** What is the runtime's, or another factory's. */
const closed = () => [
  path.join(other, ".ofs-workspace.json"),
  path.join(other, ".OFS-workspace.json"),
  path.join(other, ".ofs-workspace.json.12.tmp"),
  other,
  path.join(factory, "workspaces"),
  path.join(factory, "scratch"),
  path.join(factory, "state.db"),
  factory,
  path.join(home, "config.yaml"),
  path.join(home, "runtime.db"),
  path.join(home, "factories", "app-5e6f", "workspaces", "t-1", "app", "a.ts"),
];

describe("a stage's turn and the files of another task", () => {
  it("reads and searches them with its file tools (AC1)", () => {
    for (const by of stages())
      for (const at of readable())
        for (const kind of ["read", "search"])
          expect([kind, at, ask({ kind, paths: [at] }, by)]).toEqual([
            kind,
            at,
            "allow",
          ]);
  });

  it("reads them with commands, however the path is written (AC1)", () => {
    const web = path.join(other, "web");
    const commands = [
      ...readable().map((at) => `ls ${at}`),
      `cd ${web} && git log --oneline -5 && git diff main -- src/a.ts`,
      `git -C${web} status`,
      `diff src/a.ts "${web}/src/a.ts" 2>/dev/null`,
      `rg --file=${web}/src/a.ts x`,
      `cat ${web}/src/*.ts ${web}/src/{a,b}.ts`,
      "cat $OFS_SCRATCH/../../t-other/web/src/a.ts",
    ];
    for (const by of stages())
      for (const command of commands)
        expect([command, run(command, by)]).toEqual([command, "allow"]);
  });

  it("changes none of them with its file tools (AC2)", () => {
    for (const by of stages())
      for (const at of [...readable(), ...closed()])
        for (const kind of ["edit", "delete", "move", "other"])
          expect([kind, at, ask({ kind, paths: [at] }, by)]).toEqual([
            kind,
            at,
            "deny",
          ]);
    const paths = [
      path.join(other, "web", "src", "a.ts"),
      path.join(scratch, "a.ts"),
    ];
    for (const by of stages())
      expect(ask({ kind: "move", paths }, by)).toBe("deny");
  });

  it("a command the policy knows as destructive stays refused there (AC2)", () => {
    const web = path.join(other, "web");
    const commands = [
      `rm -rf ${web}/src`,
      `cd ${web} && rm src/a.ts`,
      `echo x > ${web}/src/a.ts`,
      `mv ${web}/src/a.ts .`,
      `git -C${web} clean -fd`,
      `git --work-tree=${web} clean -fd`,
      "rm -rf $OFS_SCRATCH/../../t-other/web",
    ];
    for (const by of stages())
      for (const command of commands)
        expect([command, run(command, by)]).toEqual([command, "deny"]);
    // The same command in the task's own worktree is its own business.
    const own = `git -C${worktree} clean -fd && rm ${worktree}/src/a.ts`;
    expect(run(own, { kind: "stage", scratch })).toBe("allow");
  });

  it("a command that writes and that the policy does not know gets through, as docs/harness.md says", () => {
    const web = path.join(other, "web");
    const commands = [
      `cp src/a.ts ${web}/src/a.ts`,
      `echo x | tee ${web}/src/a.ts`,
      `touch ${web}/b.ts && mkdir ${web}/c && ln -s a.ts ${web}/d.ts`,
      `sed -i s/x/y/ ${web}/src/a.ts`,
      `git -C ${web} commit -am x && git -C ${web} reset --hard`,
      `git -C ${web} checkout -- . && git -C ${web} stash`,
      `cd ${web} && npm ci && node build.mjs`,
    ];
    for (const command of commands)
      expect([command, run(command, { kind: "stage", scratch })]).toEqual([
        command,
        "allow",
      ]);
    // It changes the file it writes, not what it reads; Windows takes a line with a `\\` whole.
    const into = `diff src/a.ts ${web}/src/a.ts > out.txt`;
    const said = path.sep === "/" ? "allow" : "deny";
    expect(run(into, { kind: "stage", scratch })).toBe(said);
  });

  it("neither reads nor names what is the runtime's or another factory's (AC3)", () => {
    for (const by of stages())
      for (const at of closed()) {
        for (const kind of ["read", "search"])
          expect([kind, at, ask({ kind, paths: [at] }, by)]).toEqual([
            kind,
            at,
            "deny",
          ]);
        for (const command of [`cat ${at}`, `tar -C${at} -cf- .`])
          expect([command, run(command, by)]).toEqual([command, "deny"]);
      }
  });

  it("no spelling of a path leads out of the task's files (AC3)", () => {
    const by: Turn = { kind: "stage", scratch };
    const commands = [
      `cat ${other}/web/../.ofs-workspace.json`,
      `cat ${other}/web/../../../state.db`,
      `cat ${other}/.ofs-*`,
      `cat ${other}/{web/a.ts,.ofs-workspace.json}`,
      `cat ${other}/{web/a,../../state.db}`,
      `cat ${other}/web/{a,../../../../state.db}`,
      `cat ${other}/web/.?/.ofs-workspace.json`,
      `cat ${factory}/workspaces/{t-other/.ofs-workspace.json,x}`,
      `cat ${other}/web/src/a.ts ${factory}/state.db`,
    ];
    // On Windows a backslash is what separates the names.
    if (path.sep === "/")
      commands.push(
        `cat ${other}/\\.ofs-workspace.json`,
        `cat ${other}/web/.\\./.ofs-workspace.json`,
      );
    for (const command of commands)
      expect([command, run(command, by)]).toEqual([command, "deny"]);
  });

  it("judges a link in another task's folder by where it leads (AC3)", () => {
    const web = path.join(other, "web");
    symlinkSync(home, path.join(web, "up"), "junction");
    symlinkSync(worktree, path.join(web, "back"), "junction");
    symlinkSync(web, path.join(worktree, "beside"), "junction");
    const by: Turn = { kind: "stage", scratch };
    const config = path.join(web, "up", "config.yaml");
    expect(ask({ kind: "read", paths: [config] }, by)).toBe("deny");
    expect(run(`cat ${config}`, by)).toBe("deny");
    const own = path.join(web, "back", "src", "a.ts");
    expect(ask({ kind: "edit", paths: [own] }, by)).toBe("allow");
    // A link of one's own does not make the other task's file one's own.
    const theirs = path.join(worktree, "beside", "src", "a.ts");
    expect(ask({ kind: "read", paths: [theirs] }, by)).toBe("allow");
    expect(ask({ kind: "edit", paths: [theirs] }, by)).toBe("deny");
    expect(run(`rm ${theirs}`, by)).toBe("deny");
  });

  it("a task without worktrees reads them too", () => {
    const by: Turn = { kind: "stage", scratch: openScratch(plainScratch) };
    const asked = (kind: string, at: string) =>
      ask({ kind, paths: [at], workspace: plain }, by);
    expect(asked("read", path.join(other, "web", "src", "a.ts"))).toBe("allow");
    expect(asked("edit", path.join(other, "web", "src", "a.ts"))).toBe("deny");
    expect(asked("read", path.join(factory, "state.db"))).toBe("deny");
  });
});

it("a path from `~` is read as written too (AC3)", () => {
  // The default home of the test's throwaway home directory; nothing is made there.
  const tasks = path.join(homedir(), ".ofs", "factories", "f", "workspaces");
  const by: Turn = {
    kind: "stage",
    scratch: path.join(tasks, "t-own", ".scratch"),
  };
  const web = "~/.ofs/factories/f/workspaces/t-other/web";
  expect(run(`cat ${web}/a.ts`, by)).toBe("allow");
  expect(run(`rm ${web}/a.ts`, by)).toBe("deny");
  expect(run(`grep -r x ${web}/{..,x}/..`, by)).toBe("deny");
});

it("an edge, a gate and a judge turn read none of them", () => {
  for (const kind of ["edge", "gate", "judge"] as const)
    for (const at of readable()) {
      expect(ask({ kind: "read", paths: [at] }, { kind, scratch })).toBe(
        "deny",
      );
      expect(run(`cat ${at}`, { kind, scratch })).toBe("deny");
    }
});

describe("a link in the place of the scratch folder", () => {
  /** Puts a link where the scratch folder is, and asks as each turn that may not change files. */
  function through(target: string): string[][] {
    rmSync(scratch, { recursive: true });
    symlinkSync(target, scratch, "junction");
    return stages()
      .slice(1)
      .map((by) => [
        ask({ kind: "edit", paths: [path.join(scratch, "a.txt")] }, by),
        run(`rm -rf ${path.join(scratch, "a.txt")}`, by),
        run("rm -rf $TMPDIR/a.txt", by),
        // Glued to an option it is no word of its own, as every path of Windows is none.
        run(`git -C${scratch} clean -fd`, by),
        ask({ kind: "edit", paths: [path.join(target, "a.txt")] }, by),
      ]);
  }
  const denied = ["deny", "deny", "deny", "deny"];
  const refused = [1, 2, 3].map(() => [...denied, "deny"]);

  it("gives no right to what it leads to (AC5)", () => {
    const code = path.join(temp.dir, "code");
    mkdirSync(code);
    // `code` is itself below the machine's temporary folder, as every folder of a test is.
    expect(through(code)).toEqual(refused);
  });

  it("nor to another task's folder, nor to nothing at all (AC5)", () => {
    expect(through(path.join(other, "web"))).toEqual(refused);
    const nowhere = through(path.join(temp.dir, "gone"));
    expect(nowhere.map((said) => said.slice(0, 4))).toEqual(
      [1, 2, 3].map(() => denied),
    );
  });
});

it("a TMPDIR in the config that is empty or relative names no folder", () => {
  for (const tmpdir of ["", "tmp", "../code"]) {
    const by: Turn = { kind: "stage", scratch, review: true, tmpdir };
    const own = path.join(worktree, "tmp", "a.ts");
    expect(ask({ kind: "edit", paths: [own] }, by)).toBe("deny");
    const beside = path.resolve(tmpdir, "a.ts");
    expect(ask({ kind: "edit", paths: [beside] }, by)).toBe("deny");
    // The agent's process has that value and not the scratch folder.
    expect(run("rm -rf $TMPDIR/x", by)).toBe("deny");
    expect(run("rm -rf $OFS_SCRATCH/x", by)).toBe("allow");
  }
});

it("a real agent process reads another task's file and cannot edit it (AC1, AC2)", async () => {
  const adapter = mockAdapter(path.join(temp.dir, "state"));
  const driver = new AcpAgentDriver({
    adapters: { mock: adapter },
    policy: defaultPermissionPolicy({ OFS_HOME: home }),
  });
  const at = path.join(other, "web", "src", "a.ts");
  try {
    for (const review of [false, true]) {
      const asked = async (tool: string) => {
        const request = turn(worktree, `@tool ${tool}`, { scratch, review });
        return (await driver.runTurn(request)).text;
      };
      expect(await asked(`read ${at}`)).toBe("ALLOWED");
      expect(await asked(`edit ${at}`)).toMatch(/^DENIED/);
    }
  } finally {
    await driver.close();
  }
});
