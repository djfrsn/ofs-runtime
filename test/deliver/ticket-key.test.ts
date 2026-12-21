/**
 * What a ticket key may be (decision D-key-1) and the branch name a key gives a task
 * (decision D-key-3). Pure: no home, no store, no agent. `git check-ref-format` is asked whether
 * each branch name is one git accepts, so the rule and git cannot drift apart.
 */
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import {
  isTicketKey,
  TICKET_KEY_RULE,
  ticketKeyProblem,
} from "../../src/deliver/tracker.js";
import { taskBranchName } from "../../src/exec/task-branch.js";

/** Whether git accepts `branch` as a branch name. It reads no repository. */
function gitAccepts(branch: string): boolean {
  try {
    execFileSync("git", ["check-ref-format", "--branch", branch], {
      cwd: tmpdir(),
      stdio: "pipe",
    });
    return true;
  } catch {
    return false;
  }
}

/** Every key that was valid before the dot was allowed, and must stay valid. */
const VALID_BEFORE = ["OFS-13", "OFS#13", "a_b", "13", "ABC-123-x", "-lead"];

/** Keys the dot makes possible, the owner's own `0.2.5-2` among them. */
const VALID_NOW = ["0.2.5-2", "v1.2.3", "a.b_c-d#1"];

describe("what a ticket key may be", () => {
  it("keeps every key that was valid before the dot was allowed", () => {
    for (const key of VALID_BEFORE) {
      expect(isTicketKey(key), key).toBe(true);
      expect(ticketKeyProblem(key), key).toBeUndefined();
    }
  });

  it("takes a key that names a slice of the plan", () => {
    for (const key of VALID_NOW) {
      expect(isTicketKey(key), key).toBe(true);
      expect(ticketKeyProblem(key), key).toBeUndefined();
    }
  });

  it("refuses what cannot be a key", () => {
    for (const key of [
      "", // nothing
      "OFS 13", // a space
      "a/b", // a separator: one key would be several segments of a ref and of an address
      "a..b", // git refuses a ref holding ..
      ".lead", // git refuses a ref component starting with a dot
      "a~b",
      "a:b",
      "a?b",
      "a\\b",
      "ü",
      "x".repeat(65),
    ]) {
      expect(isTicketKey(key), JSON.stringify(key)).toBe(false);
      expect(ticketKeyProblem(key), JSON.stringify(key)).toBe(TICKET_KEY_RULE);
    }
  });

  it("refuses a key shaped like a task id, saying why", () => {
    const problem = ticketKeyProblem("t-k3m9qa");
    expect(problem).toContain("shaped like a task id");
    expect(problem).toContain("told apart");
    // It is a key by every other rule: only the shape refuses it.
    expect(isTicketKey("t-k3m9qa")).toBe(true);
    // One character longer than the pattern allows is a key again.
    expect(ticketKeyProblem("t-k3m9qaaaaaaaaaaaaaa")).toBeUndefined();
  });

  it("refuses a key whose first word before a dot is a Windows device name", () => {
    // The branch of such a key is a loose ref whose file name starts with `CON.`, and Windows
    // reserves that name with any extension, so git could not make the ref (decision D-key-1).
    for (const key of ["CON.slice", "con.1", "NUL.x", "com1.a", "LPT9.b"]) {
      expect(isTicketKey(key), key).toBe(false);
      expect(ticketKeyProblem(key), key).toBe(TICKET_KEY_RULE);
    }
    // Only a key with a dot runs into it: the device name alone was valid before and stays valid,
    // because its branch file is `CON-t-k3m9qa`, a name like any other.
    for (const key of ["CON", "NUL", "COM1", "CON-slice", "CONSOLE.x"]) {
      expect(isTicketKey(key), key).toBe(true);
      expect(ticketKeyProblem(key), key).toBeUndefined();
    }
  });

  it("states the rule in one sentence", () => {
    expect(TICKET_KEY_RULE).toContain("at most 64 characters");
    expect(TICKET_KEY_RULE).toContain("not a leading . and no ..");
    expect(TICKET_KEY_RULE).toContain("reserved device name");
  });
});

describe("the branch name of a task", () => {
  it("carries the key, and is the task id alone without one", () => {
    expect(taskBranchName("t-k3m9qa", "0.2.5-2")).toBe("ofs/0.2.5-2-t-k3m9qa");
    expect(taskBranchName("t-k3m9qa")).toBe("ofs/t-k3m9qa");
  });

  it("leaves out a key the pattern refuses, rather than putting it into a ref", () => {
    // A log written by another version could hold one; the branch is still a branch.
    expect(taskBranchName("t-k3m9qa", "../escape")).toBe("ofs/t-k3m9qa");
  });

  it("is a name git accepts, for every character and shape the pattern allows", () => {
    // One key per thing git has a rule about, rather than every key above: each run of
    // `git check-ref-format` is a process, and these cover the whole character set, a key that
    // starts with the one punctuation mark that may start one, dots, and the longest key.
    for (const key of ["a.b_c-d#1", "-lead", "0.2.5-2", "x".repeat(64)]) {
      expect(gitAccepts(taskBranchName("t-k3m9qa", key)), key).toBe(true);
    }
    expect(gitAccepts(taskBranchName("t-k3m9qa"))).toBe(true);
    // The test would be empty if git accepted anything: it does not.
    expect(gitAccepts("ofs/a..b-t-k3m9qa")).toBe(false);
  });
});
