/**
 * An agent may read, with its file tool, what its own session's harness saved for it, and nothing
 * else beside it (decision D-refusal-reasons-4).
 */
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { savedOutputFolder } from "../../src/harness/permissions-saved.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

let temp: ReturnType<typeof tempDir>;
let root: string;
let config: string;
let workspace: string;

beforeEach(() => {
  temp = tempDir("saved");
  root = realpathSync(temp.dir);
  config = path.join(root, "agent");
  workspace = path.join(root, "work.sp_ce~1");
  mkdirSync(workspace);
});
afterEach(() => temp.cleanup());

const folderOf = (id: string) =>
  savedOutputFolder("claude-code", {
    id,
    cwd: workspace,
    env: { CLAUDE_CONFIG_DIR: config },
  });

/**
 * Where Claude Code saves the output of session `id`, written out by hand. The `~` is that of a
 * short name on Windows (`OFS-TE~1`), under which CI keeps the temp folder.
 */
const onDisk = (id: string) =>
  path.join(
    config,
    "projects",
    workspace.replaceAll(/[/\\:._~]/g, "-"),
    id,
    "tool-results",
  );

/** Writes a file and its folder. */
function write(file: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "saved");
  return file;
}

function decide(
  kind: string,
  file: string,
  options: { policy?: PermissionPolicy; turn?: "stage" | "edge" } = {},
) {
  const query: PermissionQuery = {
    kind,
    title: `${kind} ${file}`,
    paths: [file],
    workspace,
  };
  return decideTurnPermission(
    options.policy ?? defaultPermissionPolicy({ OFS_HOME: root + "/home" }),
    query,
    { kind: options.turn ?? "stage" },
    folderOf("s-1"),
  );
}

describe("the output a session's own harness saved (AC5)", () => {
  it("may be read, in every kind of turn", () => {
    const file = write(path.join(onDisk("s-1"), "out.txt"));
    const allowed = {
      action: "allow",
      reason: "read what the session’s own harness saved for it",
      by: "saved-output",
    };
    expect(decide("read", file)).toEqual(allowed);
    expect(decide("read", file, { turn: "edge" })).toEqual(allowed);
  });

  it("may not be written, deleted or moved", () => {
    const file = write(path.join(onDisk("s-1"), "out.txt"));
    for (const kind of ["edit", "delete", "move"])
      expect(decide(kind, file).action, kind).toBe("deny");
  });

  it("is one folder of one session: nothing beside it may be read", () => {
    const refused = [
      path.join(onDisk("s-2"), "out.txt"),
      path.join(onDisk("s-10"), "out.txt"),
      path.join(path.dirname(onDisk("s-1")), "notes.txt"),
      path.join(onDisk("s-1") + "-old", "out.txt"),
      path.join(config, "settings.json"),
    ].map(write);
    refused.push(`${onDisk("s-1")}/../../s-2/tool-results/out.txt`);
    expect(refused.map((file) => decide("read", file).action)).toEqual(
      refused.map(() => "deny"),
    );
  });

  it("does not lead out of the folder through a link", () => {
    const secret = write(path.join(root, "elsewhere", "secret.txt"));
    write(path.join(onDisk("s-1"), "out.txt"));
    const link = path.join(onDisk("s-1"), "link.txt");
    symlinkSync(secret, link);
    symlinkSync(path.dirname(secret), path.join(onDisk("s-1"), "folder"));
    expect(decide("read", link).action).toBe("deny");
    expect(
      decide("read", path.join(onDisk("s-1"), "folder", "secret.txt")).action,
    ).toBe("deny");
  });

  it("is not a folder that is itself a link to another place", () => {
    const secret = write(path.join(root, "elsewhere", "secret.txt"));
    mkdirSync(path.dirname(onDisk("s-1")), { recursive: true });
    symlinkSync(path.dirname(secret), onDisk("s-1"));
    expect(decide("read", path.join(onDisk("s-1"), "secret.txt")).action).toBe(
      "deny",
    );
  });

  it("stays refused where a deny rule matches the read", () => {
    const file = write(path.join(onDisk("s-1"), "out.txt"));
    const { policy } = applyPolicyOverride(
      defaultPermissionPolicy({ OFS_HOME: root + "/home" }),
      { rules: [{ action: "deny", kinds: ["read"], paths: ["out"] }] },
    );
    expect(decide("read", file, { policy }).action).toBe("deny");
  });

  it("has no folder where the runtime does not know it", () => {
    const env = { CLAUDE_CONFIG_DIR: config };
    expect(
      savedOutputFolder(undefined, { id: "s-1", cwd: workspace, env }),
    ).toBeUndefined();
    // Claude Code shortens a long name with a hash of its own, and an id is one plain word.
    const long = `/${"a".repeat(200)}`;
    expect(
      savedOutputFolder("claude-code", { id: "s-1", cwd: long, env }),
    ).toBeUndefined();
    expect(folderOf("../s-2")).toBeUndefined();
    expect(
      savedOutputFolder("claude-code", {
        id: "s-1",
        cwd: workspace,
        env: { CLAUDE_CONFIG_DIR: "agent" },
      }),
    ).toBeUndefined();
    // Without the variable it is below the home of the agent's environment.
    expect(
      savedOutputFolder("claude-code", {
        id: "s-1",
        cwd: "/w",
        env: { HOME: root },
      }),
    ).toBe(path.join(root, ".claude", "projects", "-w", "s-1", "tool-results"));
    expect(
      Object.entries(builtinAdapters()).flatMap(([name, adapter]) =>
        adapter.savedOutput === undefined ? [] : [name],
      ),
    ).toEqual(["claude-code"]);
  });
});

describe("the driver", () => {
  it("allows the read for the session that asks, by the id the adapter gave it", async () => {
    const driver = new AcpAgentDriver({
      adapters: {
        mock: mockAdapter(
          path.join(root, "state"),
          { savedOutput: "claude-code" },
          { CLAUDE_CONFIG_DIR: config },
        ),
      },
      env: { PATH: process.env["PATH"] ?? "" },
    });
    try {
      const { sessionId = "" } = await driver.runTurn(turn(workspace, "hello"));
      expect(sessionId).not.toBe("");
      const own = write(path.join(onDisk(sessionId), "out.txt"));
      const other = write(path.join(onDisk("s-2"), "out.txt"));
      const ask = async (what: string) =>
        (await driver.runTurn(turn(workspace, `@tool ${what}`))).toolCalls[0];
      expect(await ask(`read ${own}`)).toMatchObject({
        permission: "allowed",
        permissionRule: "saved-output",
      });
      expect(await ask(`edit ${own}`)).toMatchObject({ permission: "denied" });
      const refused = await ask(`read ${other}`);
      expect(refused).toMatchObject({
        permission: "denied",
        permissionReason: "no rule matched; default is deny",
      });
      expect(refused).not.toHaveProperty("permissionRule");
    } finally {
      await driver.close();
    }
  });
});
