/**
 * What waits on a person, in the three places that say it (docs/ui/inbox.md, docs/ui/dashboard.md,
 * docs/cli.md): `ofs gates`, the Inbox page's Open tab (`GET /api/inbox?factory=`) and the
 * Dashboard's Inbox (`GET /api/overview`). The gates are the same gates in all three. A failed
 * task has no gate: it is in none of the first two, and in the Dashboard's list only until a
 * person marks it as finished by hand (`ofs resolve`), after which it waits on nobody.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  InboxResponse,
  OverviewResponse,
} from "../../src/ui/server/api-types.js";
import { cli } from "../runtime/helpers.js";
import {
  FIXTURE_HOOK_MS,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const overview = () => json<OverviewResponse>(port, "/api/overview");
const ofs = (...args: string[]) => cli(args, { home: fixture.manifest.home });

describe("what waits on a person", () => {
  it("is the same gates in ofs gates, in the Open tabs of the factories and in the Dashboard's Inbox", async () => {
    const listed = await ofs("gates", "--json");
    expect(listed.code, listed.err).toBe(0);
    const parsed: unknown = JSON.parse(listed.out);
    const byCommand = (Array.isArray(parsed) ? parsed : [])
      .map((gate: { id?: unknown }) => String(gate.id))
      .toSorted();
    expect(byCommand).toHaveLength(3);
    const dashboard = await overview();
    expect(dashboard.gates.map((gate) => gate.id).toSorted()).toEqual(
      byCommand,
    );
    // The Inbox page is of one factory: its Open tabs together are those gates, each once.
    const tabs = await Promise.all(
      dashboard.factories.map(({ id }) =>
        json<InboxResponse>(
          port,
          `/api/inbox?factory=${encodeURIComponent(id)}`,
        ),
      ),
    );
    const open = tabs.flatMap((tab) => tab.open);
    expect(open.map((gate) => gate.id).toSorted()).toEqual(byCommand);
    // A failed task waits on a person and has no gate: the Dashboard lists it, the others do not.
    const failed = idOf(fixture.manifest.tasks, "failed");
    expect(dashboard.failed.map((task) => task.id)).toEqual([failed]);
    expect(dashboard.failed[0]).not.toHaveProperty("resolved");
    expect(open.map((gate) => gate.taskId)).not.toContain(failed);
  });

  it("says of a failed task that a person finished it by hand, so the Dashboard leaves it out", async () => {
    const failed = idOf(fixture.manifest.tasks, "failed");
    const done = await ofs("resolve", failed, "--note", "merged by hand");
    expect(done.code, done.err).toBe(0);
    const [task] = (await overview()).failed;
    expect(task?.id).toBe(failed);
    expect(task?.resolved).toMatchObject({ note: "merged by hand" });
  });
});
