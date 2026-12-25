/**
 * `scripts/startup-time.mjs` gives numbers only for commands that ran: the guarantees checker
 * records them on a task (docs/guarantees.md), and the time a failing start took is not one.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";

const SCRIPTS = fileURLToPath(new URL("../../scripts", import.meta.url));
const temp = useTemp();

/** Runs a copy of the script beside a build whose command is `main`, or beside no build. */
function measure(main?: string) {
  const root = temp("startup-time");
  cpSync(SCRIPTS, join(root, "scripts"), { recursive: true });
  if (main !== undefined) {
    mkdirSync(join(root, "dist", "cli"), { recursive: true });
    writeFileSync(join(root, "dist", "cli", "main.js"), main);
  }
  const script = join(root, "scripts", "startup-time.mjs");
  const args = [script, "--runs", "1", "--home", temp("home"), "--json"];
  return spawnSync(process.execPath, args, { encoding: "utf8" });
}

it("ends with the medians as JSON when every command ran", () => {
  const { status, stdout, stderr } = measure("");
  expect(status, stderr).toBe(0);
  expect(stdout.trim().split("\n").at(-1)).toMatch(/^\{"version":\{"medianMs"/);
});

it.each([
  { what: "there is no build", main: undefined, failed: /--version.*tasks$/ },
  {
    what: "one command fails",
    main: 'process.exitCode = process.argv[2] === "tasks" ? 3 : 0;',
    failed: /failed: ofs tasks$/,
  },
])("fails and gives no number when $what", ({ main, failed }) => {
  const { status, stdout, stderr } = measure(main);
  expect(status).toBe(1);
  expect(stdout).not.toContain("medianMs");
  expect(stderr.trim().split("\n").at(-1)).toMatch(failed);
});
