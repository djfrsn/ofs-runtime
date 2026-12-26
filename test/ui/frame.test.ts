/**
 * What the frame of the new control room reads beside the overview: the runtime's version, the
 * person of this machine, the tasks that changed last, and of every registered factory its branch
 * and whether the factory map finds errors in it or a reason it cannot run here.
 */
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  FactoryMapResponse,
  FrameFactoriesResponse,
  FrameProposalsResponse,
  FrameResponse,
  ImproveResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { shownVersion } from "../../src/ui/server/version.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  fixture.env["OFS_ACTOR"] = "  release-desk ";
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

describe("GET /api/frame", () => {
  it("names the runtime's version and the person as their events do", async () => {
    const frame = await json<FrameResponse>(port, "/api/frame");
    // What a build before this run wrote is there or not: `version.test.ts` has both.
    expect(frame.version).toBe(
      shownVersion(pathToFileURL(`${process.cwd()}/`)),
    );
    expect(frame.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(frame.actor).toEqual({ name: "release-desk" });
    expect(frame.now).toBe("2026-03-08T15:00:00.000Z");
  });

  it("lists the four tasks that changed last, newest first, each a task of the list", async () => {
    const { recent } = await json<FrameResponse>(port, "/api/frame");
    const { tasks } = await json<TasksResponse>(port, "/api/tasks");
    expect(recent).toHaveLength(4);
    const times = recent.map(({ changedAt }) => changedAt);
    expect(times).toEqual(times.toSorted().toReversed());
    for (const task of recent) {
      const row = tasks.find(({ id }) => id === task.id);
      expect(row).toMatchObject({
        factory: task.factory,
        title: task.title,
        status: task.status,
      });
      expect(task.name).toBe(row?.name);
      expect(task.ticket).toBe(row?.ticket);
      expect(task.finishedByHand).toEqual(row?.finishedByHand);
    }
  });
});

describe("GET /api/frame/factories", () => {
  it("says of every registered factory what its map says: its errors and whether it can run here", async () => {
    const { factories } = await json<FrameFactoriesResponse>(
      port,
      "/api/frame/factories",
    );
    expect(factories.map(({ id }) => id)).toEqual(
      ui.home.registered().map(({ id }) => id),
    );
    expect(factories.length).toBeGreaterThan(1);
    for (const factory of factories) {
      const map = await json<FactoryMapResponse>(
        port,
        `/api/factory/${factory.id}`,
      );
      expect(factory.canRun).toBe(map.readiness.canRun);
      expect(factory.errors).toBe(
        map.diagnostics.filter(({ severity }) => severity === "error").length,
      );
    }
  });

  it("names the branch a source names, and none for a folder outside git", async () => {
    const { factories } = await json<FrameFactoriesResponse>(
      port,
      "/api/frame/factories",
    );
    for (const entry of ui.home.registered()) {
      const view = factories.find(({ id }) => id === entry.id);
      if (entry.source !== undefined)
        expect(view?.branch).toBe(entry.source.branch);
    }
    // The fixture's factories are folders of a temporary directory, in no repository.
    expect(
      factories
        .filter(
          ({ id }) =>
            ui.home.registered().find((entry) => entry.id === id)?.source ===
            undefined,
        )
        .map(({ branch }) => branch),
    ).not.toContain("");
  });
});

describe("GET /api/frame/proposals", () => {
  it("counts the proposals of the factory that the Self-improvement page lists as open", async () => {
    const counts: number[] = [];
    for (const { id } of ui.home.registered()) {
      const { open } = await json<FrameProposalsResponse>(
        port,
        `/api/frame/proposals?factory=${id}`,
      );
      const { proposals } = await json<ImproveResponse>(
        port,
        `/api/improve?factory=${id}`,
      );
      expect(open).toBe(proposals.filter((p) => p.state === "open").length);
      counts.push(open);
    }
    expect(Math.max(...counts)).toBeGreaterThan(0);
  });

  it("answers 404 for a factory that is not registered, and without one", async () => {
    for (const query of ["", "?factory=nope-00000000"])
      expect((await http(port, `/api/frame/proposals${query}`)).status).toBe(
        404,
      );
  });
});
