// @module-tag protection
/**
 * The files of other tasks in the paths of Windows, on every system: Node's own functions for
 * Windows' paths stand in for this system's while a request is decided. A command's `C:\…` is no
 * path to `commandPaths`, so what a command does there is decided by the places where it writes the
 * runtime's home.
 */
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  defaultPermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";

/** Gives `node:path` these functions, for every module that imports it. */
function usePaths(paths: typeof path): void {
  Object.assign(path, paths);
  syncBuiltinESMExports();
}

/** Runs `work`, which waits for nothing, with the paths of Windows. */
function withWindowsPaths<T>(work: () => T): T {
  const own = { ...path };
  usePaths(path.win32);
  try {
    return work();
  } finally {
    usePaths(own);
  }
}

const HOME = "C:\\Users\\dev\\.ofs";
const FACTORY = `${HOME}\\factories\\web-1a2b3c4d`;
const OWN = `${FACTORY}\\workspaces\\t-own`;
const OTHER = `${FACTORY}\\workspaces\\t-other`;
const READABLE = [
  `${OTHER}\\web\\src\\a.ts`,
  `${OTHER}\\.scratch\\notes.txt`,
  `${FACTORY}\\scratch\\t-plain\\notes.txt`,
];
const CLOSED = [
  `${OTHER}\\.ofs-workspace.json`,
  `${OTHER}\\.OFS-Workspace.json`,
  `${OTHER}\\web\\..\\.ofs-workspace.json`,
  `${FACTORY}\\state.db`,
  `${HOME}\\config.yaml`,
  `${HOME}\\factories\\app-5e6f\\workspaces\\t-1\\app\\a.ts`,
];

type Turn = Parameters<typeof decideTurnPermission>[2];
const STAGE: Turn = { kind: "stage", scratch: `${OWN}\\.scratch` };
const TURNS: Turn[] = [STAGE, { ...STAGE, review: true }];

function ask(asked: Partial<PermissionQuery>, by: Turn): string {
  const query = {
    kind: "other",
    title: "",
    paths: [],
    workspace: `${OWN}\\web`,
  };
  return withWindowsPaths(() => {
    const policy = defaultPermissionPolicy({ OFS_HOME: HOME });
    return decideTurnPermission(policy, { ...query, ...asked }, by).action;
  });
}
const run = (command: string, by: Turn) =>
  ask({ kind: "execute", command, paths: commandPaths(command) }, by);
const slashes = (at: string) => at.replaceAll("\\", "/");

describe("another task's files under Windows' names", () => {
  it("is decided on Windows' paths, and gives this system its own back", () => {
    const { sep } = path;
    expect(withWindowsPaths(() => path.sep)).toBe("\\");
    expect(path.sep).toBe(sep);
  });

  it("a file tool reads them and changes none, with either slash (AC1, AC2)", () => {
    for (const by of TURNS)
      for (const at of READABLE.flatMap((p) => [p, slashes(p)]))
        expect([
          at,
          ask({ kind: "read", paths: [at] }, by),
          ask({ kind: "edit", paths: [at] }, by),
        ]).toEqual([at, "allow", "deny"]);
  });

  it("a command may name them, and a destructive one may not (AC1, AC2)", () => {
    for (const by of TURNS)
      for (const at of READABLE)
        expect([
          at,
          run(`type ${at}`, by),
          run(`rm ${at}`, by),
          run(`echo x > "${at}"`, by),
          run(`git -C ${at} clean -fd`, by),
        ]).toEqual([at, "allow", "deny", "deny", "deny"]);
    expect(run(`rm ${OWN}\\web\\a.ts ${OWN}\\.scratch\\a.ts`, STAGE)).toBe(
      "allow",
    );
  });

  it("the runtime's own files and another factory's stay closed (AC3)", () => {
    for (const by of TURNS)
      for (const at of CLOSED)
        expect([
          at,
          ask({ kind: "read", paths: [at] }, by),
          ask({ kind: "read", paths: [slashes(at)] }, by),
          run(`type ${at}`, by),
        ]).toEqual([at, "deny", "deny", "deny"]);
  });
});
