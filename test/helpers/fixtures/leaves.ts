/** Tests that clean up nothing, in a run of their own (`test/helpers/leftovers.test.ts`). */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { makeLanding } from "../../factory/direct-repos.js";

test("leaves folders behind, its own and those of a program", () => {
  // The repository templates, and the temporary folder of the landings' own.
  makeLanding(mkdtempSync(join(tmpdir(), "ofs-leaves-")));
  const program = `const { mkdtempSync } = require("node:fs");
mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "ofs-leaves-program-"));`;
  execFileSync(process.execPath, ["-e", program]);
  expect(process.env["LEAVES"]).toBe("pass");
});
