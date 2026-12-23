/**
 * How the server of `ofs ui --next` names the places of a task: from the runtime's home, and
 * whether each is there. That no answer holds a path of the machine is `test/ui/no-paths.test.ts`.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startAppServer } from "../../src/app/server/server.js";
import { getTask, ReadHome } from "../../src/runtime/read.js";
import type { RepositoryView } from "../../src/ui/server/api-types.js";
import type { UiServer } from "../../src/ui/server/server.js";
import {
  FIXTURE_HOOK_MS,
  type Fixture,
  itemAt,
  json,
  makeFixture,
  PAGE_ROOT,
} from "../ui/helpers.js";

interface Answer {
  task: {
    id: string;
    factory: { id: string };
    workspace: { folder: string; present: boolean };
    repositories: (Omit<RepositoryView, "path"> & { folder: string })[];
  };
}

let fixture: Fixture;
let home: ReadHome;
let server: UiServer;

beforeAll(async () => {
  fixture = await makeFixture();
  home = new ReadHome({ env: fixture.env });
  server = await startAppServer({ home, port: 0, webRoot: PAGE_ROOT });
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await server?.close();
  home?.close();
  fixture?.cleanup();
});

it("names a task's workspace and worktrees from the runtime's home, and says whether they are there", async () => {
  const id = Object.values(fixture.manifest.tasks).find((task) =>
    getTask(home, task).repositories.some((r) => r.present),
  );
  if (id === undefined)
    throw new Error("the fixture has no task with a worktree");
  const recorded = itemAt(getTask(home, id).repositories, 0);
  const ask = async () =>
    (await json<Answer>(server.port, `/api/task/${id}`)).task;

  const task = await ask();
  const folder = `factories/${task.factory.id}/workspaces/${id}`;
  const repository = {
    repository: recorded.repository,
    branch: recorded.branch,
    baseCommit: recorded.baseCommit,
    folder: `${folder}/${recorded.path.split(/[\\/]/).at(-1)}`,
  };
  expect(task.id).toBe(id);
  expect(task.workspace).toEqual({ folder, present: true });
  expect(task.repositories).toEqual([
    { ...repository, present: true, headCommit: recorded.headCommit },
  ]);

  // As `ofs clean` leaves it: the names stay, and the answer says that nothing is there.
  rmSync(join(fixture.manifest.home, folder), { recursive: true, force: true });
  const cleaned = await ask();
  expect(cleaned.workspace).toEqual({ folder, present: false });
  expect(cleaned.repositories).toMatchObject([
    { ...repository, present: false },
  ]);
});
