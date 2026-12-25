/**
 * The built `ofs` when nobody reads its output any more, as in `ofs log <task> | head -1`
 * (docs/cli.md, "Exit codes"): no stack trace, the work is done, and the exit code is the command's.
 */
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { cli, personEnv, useTemp, writeFactory } from "../runtime/helpers.js";

const temp = useTemp("file");

describe("ofs whose reader has gone", BESIDE, () => {
  const { entry } = useBuiltCli("modules");

  /** Runs `ofs` with one of its outputs closed before it writes; what the other one got is returned. */
  function closed(
    args: string[],
    dir: string,
    which: "stdout" | "stderr" = "stdout",
    input?: string,
  ): Promise<{ code: number | null; other: string }> {
    const child = spawn(process.execPath, [entry(), ...args], {
      cwd: dir,
      env: personEnv({ OFS_HOME: dir, OFS_HUMAN_NON_INTERACTIVE: "1" }),
    });
    child[which].destroy();
    // Left open where there is input: the command has to end without the end of it.
    if (input === undefined) child.stdin.end();
    else child.stdin.write(input);
    let other = "";
    child[which === "stdout" ? "stderr" : "stdout"].on(
      "data",
      (chunk: Buffer) => (other += chunk.toString("utf8")),
    );
    return new Promise((done) => {
      child.on("exit", () => child.stdin.destroy());
      child.on("close", (code) => done({ code, other }));
    });
  }

  async function home(): Promise<string> {
    const dir = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "closed-factory",
      repositories: [],
    });
    expect((await cli(["register", factory], { home: dir })).code).toBe(0);
    return dir;
  }

  it("does what it was asked and ends without a stack trace", async () => {
    const dir = await home();
    const queued = await closed(
      ["run", "Add it.", "--detach", "--factory", "closed-factory"],
      dir,
    );
    expect(queued).toEqual({ code: 0, other: "" });
    const { out } = await cli(["tasks"], { home: dir });
    const id = /\bt-[0-9a-z]+/.exec(out)?.[0] ?? "";
    expect(id, out).not.toBe("");
    expect(await closed(["log", id], dir)).toEqual({ code: 0, other: "" });
  });

  it("keeps the exit code of a command that failed", async () => {
    const dir = await home();
    const args = ["answer", "g-zzzzzz", "approve"];
    expect(await closed(args, dir, "stderr")).toEqual({ code: 2, other: "" });
  });

  it("stops a command that would go on for ever", async () => {
    const dir = await home();
    expect(await closed(["start"], dir)).toEqual({ code: 0, other: "" });
    const ask = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      },
    };
    const line = `${JSON.stringify(ask)}\n`;
    const mcp = await closed(["mcp"], dir, "stdout", line);
    expect(mcp.code).toBe(0);
    expect(mcp.other).not.toContain("EPIPE");
  });
});
