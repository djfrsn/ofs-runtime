// @module-tag ordinary
/**
 * What one visit of a stage changed (`GET /api/task/<id>/visit/<n>/files`, and `&visit=<n>` of a
 * file's change): read from a real repository, between the commits the log has for the visit.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import type { VisitFilesResponse } from "../../src/ui/server/api/file-change-types.js";
import {
  bytes,
  commit,
  committed,
  pathOf,
  prepared,
  REPOSITORY,
  useChangedRepo,
} from "./changed-repo.js";
import { http } from "./helpers.js";
import type { PullHome } from "./pull-home.js";

const { changed } = useChangedRepo();

/** A stage's visit from its start at one commit to its end at another. */
const began = (stage: string, headCommit: string | null): NewEvent => ({
  type: "stage.started",
  context: { stage },
  payload: {
    visit: 1,
    kind: "leaf",
    mode: "inline",
    headCommit,
    baseCommit: null,
  },
});
const ended = (stage: string, headCommit: string | null): NewEvent => ({
  type: "stage.ended",
  context: { stage },
  payload: { visit: 1, headCommit },
});

const filesOf = async (home: PullHome, n: number | string) => {
  const reply = await http(
    home.port,
    `/api/task/${home.task}/visit/${n}/files`,
  );
  const answer: VisitFilesResponse = JSON.parse(reply.body);
  return { status: reply.status, answer };
};

const file = (
  path: string,
  change: string,
  added: number,
  removed: number,
) => ({
  repository: REPOSITORY,
  path,
  change,
  added,
  removed,
});

describe("what one visit of a stage changed", () => {
  const TWO = { "a.txt": "one\ntwo\n", "b.txt": "b\n", "logo.bin": bytes(4) };

  /** Two stages that each changed `a.txt`; the first also added a file and removed one. */
  async function twoStages(alone: boolean) {
    const { home, repo, base, head } = await changed(TWO, {
      "a.txt": "ONE\ntwo\n",
      "b.txt": null,
      "logo.bin": bytes(6),
      "new.txt": "x\ny\n",
    });
    const later = commit(repo, { "a.txt": "ONE\nTWO\nthree\n" });
    const at = (sha: string) => (alone ? sha : null);
    await home.write([
      began("tidy-up", at(base)),
      committed(head),
      ended("tidy-up", at(head)),
      began("polish", at(head)),
      committed(later),
      ended("polish", at(later)),
      began("look-over", at(later)),
      ended("look-over", at(later)),
    ]);
    return { home, repo, base, head, later };
  }

  it.each([
    ["by the commits the stage began and ended at", true],
    [
      "by the commits the runtime made in it, where the log has no others",
      false,
    ],
  ])("is listed with its lines, %s", async (_how, alone) => {
    const { home } = await twoStages(alone);
    expect((await filesOf(home, 1)).answer).toEqual({
      state: "files",
      count: 4,
      added: 3,
      removed: 2,
      files: [
        file("a.txt", "changed", 1, 1),
        file("b.txt", "removed", 0, 1),
        { ...file("logo.bin", "changed", 0, 0), binary: true },
        file("new.txt", "added", 2, 0),
      ],
    });
    expect((await filesOf(home, 2)).answer).toMatchObject({
      count: 1,
      files: [file("a.txt", "changed", 2, 1)],
    });
    // A visit that made no commit changed nothing.
    expect((await filesOf(home, 3)).answer).toMatchObject({
      count: 0,
      files: [],
    });
    expect((await filesOf(home, 4)).status).toBe(404);
  });

  it("has the lines of a file as that visit changed them, not as the whole task did", async () => {
    const { home, base, head, later } = await twoStages(true);
    const read = async (rest: string) => {
      const reply = await http(home.port, pathOf(home, "a.txt") + rest);
      return JSON.parse(reply.body);
    };
    expect(await read("&visit=1")).toMatchObject({
      base,
      head,
      added: 1,
      removed: 1,
    });
    expect(await read("&visit=2")).toMatchObject({
      base: head,
      head: later,
      added: 2,
      removed: 1,
    });
    expect(await read("")).toMatchObject({ base, head: later });
    const other = await http(home.port, `${pathOf(home, "new.txt")}&visit=2`);
    expect(other.status).toBe(404);
  });

  it("is that of the branch its round worked on, after a landing and a round on another", async () => {
    const { home, repo, base, head, later } = await twoStages(true);
    const reopened: NewEvent = {
      type: "task.reopened",
      payload: {
        from: "tidy-up",
        reason: "one more",
        round: 2,
        ended: "completed",
        by: "human",
        channel: "cli",
        position: { stack: [], phase: { kind: "done" } },
        again: ["tidy-up", "polish", "look-over"],
        branch: "ofs/x-2",
      },
    };
    await home.write([reopened]);
    // The new round has no workspace yet: the visits before it have their files still.
    expect((await filesOf(home, 1)).answer).toMatchObject({ count: 4 });
    // The new branch begins at another commit, and one stage changes a file on it.
    const next = commit(repo, { "a.txt": "again\n" });
    await home.write([
      prepared(later),
      began("tidy-up", later),
      committed(next),
      ended("tidy-up", next),
    ]);
    const read = async (rest: string) =>
      JSON.parse((await http(home.port, pathOf(home, "a.txt") + rest)).body);
    expect(await read("&visit=1")).toMatchObject({ base, head });
    expect(await read("&visit=4")).toMatchObject({ base: later, head: next });
    // The task's change is the one of the branch it is on now.
    expect(await read("")).toMatchObject({ base: later, head: next });
    expect((await filesOf(home, 4)).answer).toMatchObject({
      count: 1,
      files: [file("a.txt", "changed", 1, 3)],
    });
  });

  it("says that it cannot be read once the commits are gone", async () => {
    const { home } = await twoStages(true);
    rmSync(join(home.workspace, "storefront"), { recursive: true });
    expect((await filesOf(home, 1)).answer).toMatchObject({ state: "gone" });
  });
});
