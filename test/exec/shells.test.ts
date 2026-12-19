/**
 * The shells a command stage may name: how each one is started, and the check that refuses a
 * factory whose shell this machine does not have. Each shell runs for real in
 * command-shells.test.ts on a machine that has it (the Windows job has all five).
 */
import { describe, expect, it } from "vitest";
import {
  checkRunShells,
  shellArgv,
  shellFound,
  shellPath,
} from "../../src/exec/shells.js";
import { makeFactory } from "./helpers.js";
import { isAbsolute } from "node:path";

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

/** A PATH that holds no shell. */
const NOWHERE = { PATH: "/nowhere" };

/** The command PowerShell is given, decoded from its `-EncodedCommand` argument. */
function decoded(args: string[]): string {
  return Buffer.from(args.at(-1) ?? "", "base64").toString("utf16le");
}

describe("how each shell is started", () => {
  it("gives the command as one argument, never through spawn's own shell", () => {
    expect(shellArgv("sh", "a && b", NOWHERE, "linux")).toEqual({
      file: "sh",
      args: ["-c", "a && b"],
    });
    expect(shellArgv("bash", "a && b", NOWHERE, "linux")).toEqual({
      file: "bash",
      args: ["-c", "a && b"],
    });
  });

  it("starts the program found on PATH, by its absolute path", () => {
    const sh = shellArgv("sh", "true");
    expect(sh.file).toBe(shellPath("sh"));
    expect(isAbsolute(sh.file)).toBe(true);
  });

  it("gives PowerShell the command encoded, with lines that keep a native program's exit code", () => {
    for (const shell of ["pwsh", "powershell"] as const) {
      const argv = shellArgv(shell, 'Write-Output "a b"', NOWHERE, "linux");
      expect(argv.file).toBe(shell);
      expect(argv.args.slice(0, 3)).toEqual([
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
      ]);
      expect(argv.args.at(-1)).toMatch(/^[A-Za-z0-9+/=]+$/);
      const script = decoded(argv.args);
      expect(script.startsWith('Write-Output "a b"\n')).toBe(true);
      expect(script).toContain("exit $LASTEXITCODE");
    }
  });

  it("gives cmd the command in one pair of quotes, passed as written", () => {
    expect(shellArgv("cmd", 'echo "a" > b', NOWHERE, "win32")).toEqual({
      file: "cmd.exe",
      args: ["/d", "/s", "/c", '"echo "a" > b"'],
      verbatim: true,
    });
  });

  it("looks for a program with the .exe Windows gives it", () => {
    expect(shellArgv("pwsh", "x", NOWHERE, "win32").file).toBe("pwsh.exe");
    expect(shellArgv("sh", "x", NOWHERE, "win32").file).toBe("sh.exe");
  });
});

describe("the shells of Windows", () => {
  it.skipIf(process.platform !== "win32")(
    "finds sh and bash outside the folders of WSL (Windows only)",
    () => {
      const root = (process.env["SystemRoot"] ?? "").toLowerCase();
      for (const shell of ["sh", "bash"] as const) {
        const path = shellPath(shell);
        expect(path, shell).toBeDefined();
        expect(path?.toLowerCase().startsWith(root)).toBe(false);
      }
    },
  );

  it.skipIf(process.platform !== "win32")(
    "does not count WSL's bash when it is the only one (Windows only)",
    () => {
      const root = process.env["SystemRoot"] ?? "C:\\Windows";
      const env = {
        SystemRoot: root,
        PATH: `${root}\\System32`,
        PATHEXT: ".EXE",
      };
      expect(shellFound("bash", env)).toBe(false);
      expect(shellFound("cmd", env)).toBe(true);
    },
  );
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
