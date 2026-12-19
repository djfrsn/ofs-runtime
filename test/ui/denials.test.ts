/**
 * `GET /api/numbers`: a refused tool call is grouped by the task's **real** workspace folder, the
 * one the improvement report uses, and not by whatever a path looks like. The control room must
 * tell the fold where the workspaces are; this checks that it does, over a real home and a real
 * server, so the two views can never drift apart (decision 190).
 *
 * It has a fixture of its own because it appends to the log, which the other tests of the numbers
 * route count exactly.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { factoryPaths, taskWorkspaceSpellings } from "../../src/exec/home.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import type { NumbersResponse } from "../../src/ui/web/api-types.js";
import {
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
}, 60_000);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

/** A `permission.decided` event that refused a read of `title`. */
const deniedRead = (title: string) => ({
  type: "permission.decided",
  payload: { tool: `Read ${title}`, toolKind: "read", decision: "denied" },
});

describe("permission denials of a tool call", () => {
  it("are grouped by the task’s own workspace folder, however the path is spelled", async () => {
    const entry = ui.home.factories().find((e) => e.name === "storefront");
    if (!entry) throw new Error("the fixture has no storefront factory");
    const taskId = (fixture.manifest.tasks as Record<string, string>)[
      "completed"
    ] as string;
    const paths = factoryPaths(
      { name: entry.name, root: entry.path },
      fixture.env,
    );
    const roots = taskWorkspaceSpellings(paths, taskId);
    const inside = `${roots[roots.length - 1] as string}/src/a.ts`;
    // The same shape, in a home that is not this one: only a reader that knows the real root can
    // tell that this is outside the task's workspace.
    const planted = `/planted/factories/f-9/workspaces/${taskId}/secret.txt`;
    const writer = Store.open(
      { name: entry.name, root: entry.path },
      { env: fixture.env },
    );
    try {
      writer.append(
        taskId,
        [deniedRead(inside), deniedRead(planted)] as never[],
        {
          runId: rootRunId(taskId),
        },
      );
    } finally {
      writer.close();
    }

    const n = await json<NumbersResponse>(port, "/api/numbers?range=all");
    const group = (name: string) => n.denials.find((d) => d.name === name);
    expect(group("tool Read, inside the workspace")?.value).toBe(1);
    expect(group("tool Read, outside the workspace")?.value).toBe(1);
    // The label never holds a path of this machine; the request itself is an example of the row.
    for (const name of n.denials.map((d) => d.name))
      expect(name).not.toContain("/");
    expect(group("tool Read, outside the workspace")?.examples).toEqual([
      `Read ${planted}`,
    ]);
  });
});
