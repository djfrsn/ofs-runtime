// @module-tag ordinary
/** The loop `checking-cost`: its file, and its command (`factory/checking/cost.mjs`) with a fake `gh` and `ofs`. */
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { optionsOf, read } from "../../factory/checking/cost.mjs";
import { loadFactory } from "../../src/load/index.js";
import { type GhReply, fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const FACTORY = fileURLToPath(new URL("../../factory", import.meta.url));
const SCRIPT = join(FACTORY, "checking", "cost.mjs");
const AUTOMATION = join(FACTORY, "automations/checking-cost/automation.md");

describe("the automation's file", () => {
  it("is a loop that is off, runs once a week and has one task open at most, with the number in its command", async () => {
    const { loaded } = await loadFactory(FACTORY);
    expect(loaded?.automations["checking-cost"]?.data).toMatchObject({
      enabled: false,
      triggers: [{ schedule: { cron: "0 7 * * 1" } }],
      "x-ofs": {
        loop: "self-improvement",
        poll: { maxItems: 1, maxOpen: 1 },
      },
    });
    const own = optionsOf(readFileSync(AUTOMATION, "utf8"));
    expect(own).toContain("--loop");
    expect(read(own)).toEqual({ over: 25, since: Date.parse("2026-12-25") });
  });
});

/** Runs the command as a poll does. */
async function command(replies: readonly GhReply[], ...args: string[]) {
  const dir = temp("checking");
  const gh = fakeGh(dir, replies);
  writeFileSync(join(dir, "ofs"), "#!/bin/sh\necho '[]'\n", { mode: 0o755 });
  writeFileSync(join(dir, "ofs.cmd"), "@echo []\r\n");
  const path = `${dir}${delimiter}${gh.env["PATH"] ?? ""}`;
  const env = { ...process.env, ...gh.env, PATH: path, Path: path };
  return new Promise<{ code: unknown; out: string; err: string }>((done) => {
    const child = execFile(
      process.execPath,
      [SCRIPT, ...args],
      { env },
      (_, out, err) => done({ code: child.exitCode, out, err }),
    );
  });
}

describe("the command", () => {
  const NO_RUNS: GhReply[] = [
    { match: ["api", "graphql"], stdout: "0\n" },
    { match: ["api"], stdout: "" },
  ];
  const TOO_FEW = "Nothing starts: this week has too few runs";

  it("AC7: as the loop lists nothing and says why on standard error; for a person it prints the measurement", async () => {
    const own = optionsOf(readFileSync(AUTOMATION, "utf8"));
    const loop = await command(NO_RUNS, ...own);
    expect(loop).toMatchObject({ code: 0, out: "" });
    expect(loop.err).toContain(TOO_FEW);
    const person = await command(NO_RUNS);
    expect(person).toMatchObject({ code: 0, err: "" });
    expect(person.out).toContain(TOO_FEW);
  });

  it("fails with what the forge said when it does not answer", async () => {
    const { code, out, err } = await command([
      { match: ["api"], stderr: "HTTP 503\n", exitCode: 1 },
    ]);
    expect({ code, out, err }).toEqual({
      code: 1,
      out: "",
      err: "checking-cost: HTTP 503\n",
    });
  });
});
