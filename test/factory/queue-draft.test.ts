/**
 * `factory/land/queue.mjs` with a pull request that is a draft: the early checks open one
 * (`factory/land/early.mjs`), and the forge merges none. The landing takes it out of draft right
 * before the add, and leaves one that a person turned into a draft as it is.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GhReply } from "../helpers/fake-gh.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import {
  adds,
  callsOf,
  drafted,
  PR_URL,
  pull,
  QUEUE_SCRIPT,
  READIES,
} from "./queue-forge.js";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-queue-draft-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** One look of the landing at the forge that answers with `replies`. */
function look(replies: readonly GhReply[]) {
  const gh = shellGh(dir, replies);
  const file = join(dir, "outputs.json");
  writeFileSync(file, "");
  const ran = spawnSync(process.execPath, [QUEUE_SCRIPT], {
    encoding: "utf8",
    env: {
      ...process.env,
      ...gh.env,
      PULL_REQUEST: PR_URL,
      OFS_VISIT_STARTED_AT: "2026-12-21T12:00:00Z",
      OFS_OUTPUTS_FILE: file,
    },
  });
  const outputs: unknown = JSON.parse(readFileSync(file, "utf8"));
  return { code: ran.status, outputs, calls: callsOf(gh) };
}

const REFUSES = { ...adds(), stderr: "gh: it is a draft", exitCode: 1 };

describe("factory/land/queue.mjs, when the pull request is a draft", () => {
  it("takes one that was opened as a draft out of draft and adds it in the same look", () => {
    const r = look([
      pull({ draft: true, checks: "SUCCESS" }),
      drafted(false),
      READIES,
      adds(),
    ]);
    expect(r.calls).toEqual(["read", "drafted", "pr ready", "add"]);
    expect(r).toMatchObject({
      code: 75,
      outputs: { waiting: "landing: in the merge queue, position 3, queued" },
    });
  });

  it("asks again when the forge refuses the add just after that", () => {
    const r = look([
      pull({ draft: true, checks: "SUCCESS" }),
      drafted(false),
      READIES,
      REFUSES,
    ]);
    expect(r).toMatchObject({
      code: 75,
      outputs: { waiting: expect.stringMatching(/did not take .*a draft/) },
    });
  });

  it("leaves one that a person turned into a draft as it is, and ends as failed", () => {
    const r = look([
      pull({ draft: true, checks: "SUCCESS" }),
      drafted(true),
      READIES,
      REFUSES,
    ]);
    expect(r.calls).toEqual(["read", "drafted", "add"]);
    expect(r).toMatchObject({ code: 0, outputs: { result: "failed" } });
  });

  it("does nothing to it while its checks still run", () => {
    const r = look([pull({ draft: true, checks: "PENDING" }), READIES]);
    expect(r.calls).toEqual(["read"]);
    expect(r.outputs).toEqual({ waiting: "landing: checks running" });
  });
});
