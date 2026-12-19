/**
 * The shells a command stage may name: how each one is started, and the check that refuses a
 * factory whose shell this machine does not have. `pwsh`, `powershell` and `cmd` are covered
 * here by their argument list only: nothing of this runtime has run on Windows
 * (docs/execution.md).
 */
import { describe, expect, it } from "vitest";
import {
  checkRunShells,
  shellArgv,
  shellFound,
} from "../../src/exec/shells.js";
import { makeFactory } from "./helpers.js";

/** A factory with one command stage, run with `shell`. */
function factory(shell: string) {
  return makeFactory({
    name: "shells",
    root: "/nowhere/shells",
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "measure",
      stages: {
        measure: {
          worker: "foreman",
          prompt: "The command measures.",
          x: { run: { shell, command: "measure --all" } },
          to: "end",
        },
      },
    },
  });
}

describe("how each shell is started", () => {
  it("gives the command as one argument, never through spawn's own shell", () => {
    expect(shellArgv("sh", "a && b")).toEqual({
      file: "sh",
      args: ["-c", "a && b"],
    });
    expect(shellArgv("bash", "a && b")).toEqual({
      file: "bash",
      args: ["-c", "a && b"],
    });
  });

  it("builds the PowerShell argument lists without a profile and without a prompt", () => {
    expect(shellArgv("pwsh", "Get-Item .")).toEqual({
      file: "pwsh",
      args: ["-NoProfile", "-NonInteractive", "-Command", "Get-Item ."],
    });
    expect(shellArgv("powershell", "Get-Item .")).toEqual({
      file: "powershell",
      args: ["-NoProfile", "-NonInteractive", "-Command", "Get-Item ."],
    });
  });

  it("builds the cmd argument list", () => {
    expect(shellArgv("cmd", "dir /b")).toEqual({
      file: "cmd.exe",
      args: ["/d", "/s", "/c", "dir /b"],
    });
  });
});

describe("whether a shell is on this machine", () => {
  it("finds a program on PATH and not one that is absent", () => {
    expect(shellFound("sh")).toBe(true);
    expect(shellFound("sh", { PATH: "/nowhere" })).toBe(false);
  });
});

describe("the check that runs before a task starts", () => {
  it("says nothing for a factory whose shell this machine has", () => {
    expect(checkRunShells(factory("sh"))).toEqual([]);
  });

  it("names the stage and the shell a machine does not have", () => {
    const found = checkRunShells(factory("sh"), { PATH: "/nowhere" });
    expect(found).toHaveLength(1);
    expect(found[0]?.code).toBe("commands/shell-missing");
    expect(found[0]?.severity).toBe("error");
    expect(found[0]?.message).toContain("measure");
    expect(found[0]?.message).toContain("`sh`");
    expect(found[0]?.pointer).toBe("/blueprint/stages/measure/x-ofs/run/shell");
  });

  it("says nothing about a stage that runs no command", () => {
    const plain = makeFactory({
      name: "no-commands",
      root: "/nowhere/no-commands",
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "work",
        stages: { work: { worker: "foreman", to: "end" } },
      },
    });
    expect(checkRunShells(plain, { PATH: "/nowhere" })).toEqual([]);
  });
});
