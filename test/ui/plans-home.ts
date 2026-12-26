/**
 * A repository whose remote has a branch `plans`, a factory in a folder of its checkout and the
 * control room over it: what the tests of `GET /api/factory/<id>/plans` read.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { expect, vi } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { PlansResponse } from "../../src/ui/server/plans/types.js";
import { PERSON, room, type Room } from "../app/act-helpers.js";
import { addOrigin, copyRepo } from "../helpers/repo-template.js";
import { gitIn, personEnv, writeFactory } from "../runtime/helpers.js";

export const PULLS = "https://github.com/example-org/storefront/pull";

export const FIRST = `
plan: first
goal: Search that finds things
owner: nobody reads this field
groups:
- group: index
  title: The index
  tasks:
  - key: X-index
    title: Build the index
    colour: blue
  - key: X-swap
    title: <b>Swap</b> it when it is whole
    note: At night
    after:
    - X-index
    - X-page
  - key: before-keys
    title: Work from before tasks had keys
    landed:
    - 3
    - 5
  - key: half-landed
    title: One of its two is not there
    landed:
    - 3
    - 99
- group: rest
  tasks:
  - key: X-page
    title: The page
  - key: choose
    title: Choose the words
    by: person
  - key: X-never
    title: Decided against
    dropped: true
  - key: by-hand
    title: Ended by hand
    done: true
releases:
- needs:
  - index
  when: tested
  raises: middle
`;

export const SECOND = `
plan: second
goal: Everything after it
paused: Until the first is done
groups:
- group: later
  title: Later
  tasks:
  - key: X-later
    title: Waits for a task of the other plan
    after:
    - X-index
    - X-never
`;

type Files = Record<string, string>;

/**
 * Sets a branch of `remote` to one more commit, with these files in `plans/` when there are any, and
 * beside that folder the order of work, or none.
 */
export function commit(
  remote: string,
  branch: string,
  message: string,
  plans?: Files,
  order?: string,
): void {
  gitIn(remote, "checkout", "-q", "-B", branch, branch);
  if (plans !== undefined) {
    const folder = join(remote, "plans");
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder);
    for (const [name, text] of Object.entries(plans))
      writeFileSync(join(folder, name), text);
    const next = join(remote, "next.yaml");
    if (order === undefined) rmSync(next, { force: true });
    else writeFileSync(next, order);
    gitIn(remote, "add", "-A");
  }
  gitIn(remote, "commit", "-q", "--allow-empty", "-m", message);
}

/** The live stream of the room, and all it has said. */
export function listen({ port }: Room) {
  const heard = { text: "" };
  const stream = get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      heard.text += chunk;
    });
  });
  // The test ends the stream itself.
  stream.on("error", () => undefined);
  return { heard, stream };
}

/** Until it holds. */
export const soon = (check: () => void) =>
  vi.waitFor(check, { timeout: 20_000, interval: 10 });

/** A factory in a folder of a checkout of `remote`, and the control room over it. */
export async function planned(dir: string, plans?: Files, order?: string) {
  const remote = copyRepo(join(dir, "remote"), { "README.md": "# shop\n" });
  gitIn(remote, "branch", "-q", "-m", "main", "trunk");
  if (plans !== undefined) {
    gitIn(remote, "branch", "-q", "plans");
    commit(remote, "plans", "The plan", plans, order);
  }
  const checkout = copyRepo(join(dir, "shop"), { "README.md": "# shop\n" });
  addOrigin(checkout, "git@github.com:example-org/storefront.git");
  const fetch = () =>
    gitIn(
      checkout,
      "fetch",
      "-q",
      remote,
      "+refs/heads/*:refs/remotes/origin/*",
    );
  fetch();
  gitIn(
    checkout,
    "symbolic-ref",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/trunk",
  );
  const home = join(dir, "home");
  const env = personEnv({ OFS_HOME: home });
  const files = { name: "shop-factory", repositories: [] };
  const root = writeFactory(join(checkout, "factory"), files);
  const { factory } = await registerFactory(root, { env });

  /** A new task with a ticket, and what its log goes on to say. */
  const task = async (ticket: string, events: readonly NewEvent[] = []) => {
    const runtime = openRuntime({ env });
    try {
      const { executor, store } = await runtime.prepare(factory);
      const { id } = executor.createTask(`Do ${ticket}`, { ticket });
      if (events.length > 0)
        store.append(id, [...events], { runId: rootRunId(id) });
      return id;
    } finally {
      await runtime.close();
    }
  };
  /** An `ofs start` is there until what this returns is called. */
  const startRunner = () => {
    const machine = MachineState.open(env);
    const { held } = machine.acquireRuntimeLock();
    return () => {
      held?.release();
      machine.close();
    };
  };
  const path = `/api/factory/${factory.id}/plans`;
  const read = async (r: Room): Promise<PlansResponse> => {
    const sent = await r.get(path);
    expect(sent.status, sent.body).toBe(200);
    return JSON.parse(sent.body);
  };
  return {
    remote,
    checkout,
    factory,
    path,
    fetch,
    task,
    startRunner,
    read,
    /** With what landed on the default branch since, as last fetched. */
    lands: (...messages: string[]) => {
      for (const message of messages) commit(remote, "trunk", message);
      fetch();
    },
    open: (pollMs = 500) => room(home, PERSON, { pollMs }),
  };
}

export const pulled = (number: number): NewEvent => ({
  type: "deliver.pull_request",
  payload: {
    visit: 1,
    attempt: 1,
    action: "opened",
    draft: false,
    base: "trunk",
    head: "ofs/work",
    commit: "1f".repeat(20),
    number,
    url: `${PULLS}/${number}`,
  },
});
export const COMPLETED: NewEvent[] = [
  { type: "task.completed", payload: { result: {} } },
  {
    type: "step.committed",
    payload: {
      step: "task.completed",
      status: "completed",
      position: { stack: [], phase: { kind: "done" } },
    },
  },
];
