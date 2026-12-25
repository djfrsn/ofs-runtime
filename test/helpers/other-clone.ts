/**
 * Another person's work on a test's remote, for tests in which `main` moves: made with git the first
 * time and put in place as files after that (`repo-again.ts`).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { putOn, refOf } from "./repo-again.js";
import { copyCheckout } from "./repo-template.js";

/** The clone `otherClone` last gave of each remote. */
const others = new Map<string, string>();

/**
 * Another person's clone of `remote`, on `main` as it is there now. `files` are the ones the remote
 * was made with (`makeRemote`): until `main` moves a clone is a copy, and one whose own push moved
 * it is given again. `folder` makes the folder for a new one.
 */
export function otherClone(
  folder: () => string,
  remote: string,
  files: Record<string, string>,
): string {
  const tip = refOf(remote, "refs/heads/main");
  const last = others.get(remote);
  if (last !== undefined && refOf(last) === tip) return last;
  const work = join(folder(), "work");
  copyCheckout(work, files, remote);
  if (refOf(work) !== tip)
    execFileSync("git", ["pull", "-q", "--ff-only", "origin", "main"], {
      cwd: work,
      stdio: "pipe",
    });
  others.set(remote, work);
  return work;
}

/** `putOn` on `main` for a clone of `to`, which then knows, as after a push, where `main` is. */
export function pushAgain(to: string, clone: string): string {
  const id = putOn(to, clone);
  const known = join(clone, ".git", "refs", "remotes", "origin", "main");
  mkdirSync(dirname(known), { recursive: true });
  writeFileSync(known, id + "\n");
  return id;
}
