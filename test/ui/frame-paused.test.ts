// @module-tag ordinary
/** The sidebar's tasks while a runner is on: one a person paused stands still once its step has ended. */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { FrameResponse } from "../../src/ui/server/api-types.js";
import { type DoingHome, openDoingHome, turnAt } from "./doing-home.js";
import { json } from "./helpers.js";

let dir: string;
let home: DoingHome;

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-frame-paused-")));
  home = await openDoingHome(dir);
  home.startRunner();
});

afterAll(async () => {
  await home?.close();
  rmSync(dir, { recursive: true, force: true });
});

it("says paused of a paused task, and not while its last step runs", async () => {
  const underWay = (request: string, paused: boolean, held: boolean) =>
    home.task(request, (task) => {
      task.step("running", turnAt("implement"));
      if (held) task.runs(undefined);
      if (paused)
        task.write({
          type: "task.paused",
          payload: { how: "pause", by: "human", channel: "cli" },
        });
    });
  const still = await underWay("Paused", true, false);
  const ends = await underWay("Pausing", true, true);
  const runs = await underWay("Runs", false, false);
  const { recent } = await json<FrameResponse>(home.port, "/api/frame");
  const paused = (id: string) => recent.find((one) => one.id === id)?.paused;
  expect([still, ends, runs].map(paused)).toEqual([true, undefined, undefined]);
});
