/**
 * What the stage `ship` of this repository's own factory puts in front of the note a person reads at
 * its gate: that the browser tests of a changed page gave no result, and why. Its command runs as
 * the runtime runs it, beside the outputs files the stages before it left. A whole task is in
 * `own-factory-browser.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { JsonObject } from "../../src/model/types.js";
import { useTemp } from "./helpers.js";
import { ownFactoryStages } from "./own-factory-yaml.js";

const temp = useTemp("file");

const ADDRESS = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const TEXT = "Adds greet() and its test.\n\nNothing else.";
const NOTE = `${ADDRESS}\n\n${TEXT}`;

const Outputs = z.strictObject({ note: z.string() });
const Ship = z.looseObject({ run: z.looseObject({ command: z.string() }) });

/** The note at the gate, with what the earlier stages wrote in each visit. */
function atGate(files: Record<string, JsonObject>, note = NOTE): string {
  const dir = temp("commands");
  for (const [name, outputs] of Object.entries(files))
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(outputs));
  const file = join(dir, "ship-1.json");
  writeFileSync(file, "");
  const { command } = Ship.parse(ownFactoryStages()["ship"]?.["x-ofs"]).run;
  const ran = spawnSync("sh", ["-c", command], {
    env: { ...process.env, OFS_OUTPUTS_FILE: file, NOTE: note },
    encoding: "utf8",
  });
  expect(ran.status, ran.stderr).toBe(0);
  return Outputs.parse(JSON.parse(readFileSync(file, "utf8"))).note;
}

const NEVER =
  "The browser tests did not run on this change, and the landing does not run them: ";
const NO_RESULT =
  "The browser tests of this change gave no result, and the landing does not run them: ";
const NOT_LISTED = "the forge has no browser run of 1a2b3c4d5e6f";

const never = { browser: { state: "missing", ran: false, reason: NOT_LISTED } };
const green = { browser: { state: "green", reason: "they passed" } };
const asked = (browser: string, reason = "words"): JsonObject => ({
  checks: "started",
  browser,
  reason,
});

// The command names the shell `sh`, which Windows has not.
describe.skipIf(process.platform === "win32")("the stage ship", () => {
  it.each<[string, Record<string, JsonObject>, string]>([
    [
      "could not be started",
      {
        "early-started-1": asked("failed", 'gh: it\'s "off" `here`.'),
        "early-result-1": never,
      },
      `${NEVER}they could not be started: gh: it's "off" \`here\`.`,
    ],
    [
      "were asked for and never listed",
      { "early-started-1": asked("started"), "early-result-1": never },
      `${NEVER}${NOT_LISTED}.`,
    ],
    [
      "were not asked for by the factory's files",
      { "early-started-1": { checks: "started" }, "early-result-1": never },
      `${NEVER}the stage early_started did not ask the forge for them.`,
    ],
    [
      "could not be started, on a branch whose result does not speak of them",
      {
        "early-started-1": asked("failed", "no answer"),
        "early-result-1": { checks: "unused" },
      },
      `${NEVER}they could not be started: no answer.`,
    ],
    [
      "did not end in time",
      {
        "early-started-1": asked("started"),
        "early-result-1": { browser: { state: "missing", reason: "too slow" } },
      },
      `${NO_RESULT}too slow.`,
    ],
  ])("says first that the browser tests %s", (_, files, sentence) => {
    expect(atGate(files)).toBe(`${ADDRESS}\n\n${sentence}\n\n${TEXT}`);
    expect(atGate(files, TEXT)).toBe(`${sentence}\n\n${TEXT}`);
  });

  it.each<[string, Record<string, JsonObject>]>([
    ["no early checks", {}],
    [
      "browser tests that passed",
      { "early-started-1": asked("failed"), "early-result-1": green },
    ],
    [
      "a change that touches no page",
      {
        "early-started-1": asked("none"),
        "early-result-1": { checks: "green" },
      },
    ],
    [
      "a result that was missing only in an earlier round",
      {
        "early-started-9": asked("failed"),
        "early-result-9": never,
        "early-started-10": asked("started"),
        "early-result-10": green,
      },
    ],
  ])("leaves the note as it is with %s", (_, files) => {
    expect(atGate(files)).toBe(NOTE);
  });
});
