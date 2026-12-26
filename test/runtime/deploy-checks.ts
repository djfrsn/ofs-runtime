/**
 * What the tests of a deploy (`own-factory-deploys*.test.ts`) look at on a machine of `deploy-kit.ts`: which
 * version runs, and that no turn was asked for twice.
 */
import { join } from "node:path";
import { expect } from "vitest";
import { http } from "../ui/helpers.js";
import type { machine } from "./deploy-kit.js";

type Machine = Awaited<ReturnType<typeof machine>>;

/**
 * Asks the control room, each time on a connection of its own: one that was kept from before may lead to the
 * server that was replaced since.
 */
export const page = (at: Machine) =>
  http(at.port, "/api/tasks", { headers: { Connection: "close" } });

/** One whole version: the link, the checkout, the runner and the page. */
export async function runsWhole(at: Machine, release: string) {
  expect(at.runs()).toBe(release);
  expect(at.head()).toBe(release);
  const status: unknown = JSON.parse(at.ok("status", "--json"));
  expect(status).toMatchObject({ alive: true, version: release.slice(1) });
  expect((await page(at)).status).toBe(200);
}

/** Every turn of the task was asked for once, and ended. */
export function turnedOnce(at: Machine, id: string) {
  const types = at.log(id).map(({ type }) => type);
  expect(types.filter((type) => type === "turn.started")).toHaveLength(1);
  expect(types.filter((type) => type === "turn.completed")).toHaveLength(1);
}

/** The machine's keeper is up with v0.1.0, and its factory is registered. */
export async function started(at: Machine) {
  const keep = at.keep("v0.1.0");
  await keep.up();
  const repository = `gigabrain-os/ofs-runtime=${at.checkout}`;
  at.ok("register", join(at.checkout, "factory"), "--checkout", repository);
  return keep;
}
