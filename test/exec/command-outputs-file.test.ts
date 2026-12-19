/**
 * The outputs file of a command stage, read on its own (`readOutputsFile`, docs/execution.md):
 * the cases a command cannot easily produce through `sh` in the end-to-end tests.
 */
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readOutputsFile } from "../../src/exec/command-stage.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-outputs-file-"));
});

afterEach(() => {
  chmodSync(dir, 0o700);
  rmSync(dir, { recursive: true, force: true });
});

describe("the outputs file of a command stage", () => {
  it("is {} when it holds only blanks, such as the newline `echo >` leaves", () => {
    const file = join(dir, "out.json");
    writeFileSync(file, "\n  \n");
    expect(readOutputsFile(file)).toEqual({ outputs: {} });
  });

  it("is {} when it is not there", () => {
    expect(readOutputsFile(join(dir, "none.json"))).toEqual({ outputs: {} });
  });

  // A folder the runtime may not enter: the file is not known to be empty, so it is not `{}`.
  // Running as root, or on Windows, the mode does not keep the runtime out.
  const locked = process.platform !== "win32" && process.getuid?.() !== 0;
  it.skipIf(!locked)("fails when the runtime cannot look at it", () => {
    const inner = join(dir, "inner");
    mkdirSync(inner);
    const file = join(inner, "out.json");
    writeFileSync(file, '{"ok": true}');
    chmodSync(inner, 0o000);
    try {
      expect(readOutputsFile(file)).toEqual({
        failed: "the outputs file cannot be looked at",
      });
    } finally {
      chmodSync(inner, 0o700);
    }
  });
});
