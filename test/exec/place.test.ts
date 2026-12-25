/**
 * The place each turn and each command of a task ran at (docs/events.md): on every event that
 * says one started, over the real executor with the fake agent and real commands.
 */
import { describe, expect, it } from "vitest";
import { checkRunPlaces } from "../../src/exec/check-runs.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { turnEfforts } from "../../src/exec/turn-cost.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const NOTHING = { shell: "sh", command: "exit 0" };

/** An agent stage with a check, a command stage, and a step before and after them. */
async function finishedLog(): Promise<OfsEvent[]> {
  const factory = makeFactory({
    name: "places",
    root: `${ctx.home}/checkouts/places`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "build",
      stages: {
        build: {
          worker: "foreman",
          prompt: "Build it.",
          x: { checks: [{ name: "ok", run: 'node -e "0"' }] },
          to: "land",
        },
        land: {
          worker: "foreman",
          prompt: "The command lands it.",
          x: { run: NOTHING },
          to: "end",
        },
      },
    },
    blueprintX: {
      setup: [{ name: "prepare", ...NOTHING }],
      finally: [{ name: "tidy", ...NOTHING }],
    },
  });
  const store = Store.open(factory);
  const driver = new FakeAgent(
    scriptTable([
      { kind: "stage", stage: "build", reply: reply.done({ built: true }) },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver });
  const { id } = executor.createTask("Build and land it.");
  const { outcome } = await drive(executor, id, []);
  expect(outcome.status, outcome.failureReason).toBe("completed");
  return store.events(id);
}

const STARTS = [
  "setup.ran",
  "turn.started",
  "check.ran",
  "command.started",
  "finally.started",
];

/** The type and the place of each event that carries one. */
const placesOf = (events: readonly OfsEvent[]) =>
  events.flatMap((e) =>
    "place" in e.payload ? [[e.type, e.payload.place]] : [],
  );

describe("the place of a turn and of a command", () => {
  it("is on the start of each, once", async () => {
    const events = await finishedLog();
    expect(placesOf(events)).toEqual(STARTS.map((type) => [type, "local"]));
  });

  it("reads as local in a log written before it was recorded", async () => {
    const old = (await finishedLog()).map((event): OfsEvent => {
      const copy = structuredClone(event);
      if ("place" in copy.payload) delete copy.payload.place;
      return copy;
    });
    expect(placesOf(old)).toEqual([]);
    expect(turnEfforts(old).map(({ place }) => place)).toEqual(["local"]);
    expect(checkRunPlaces(old).map(({ place }) => place)).toEqual(["local"]);
  });
});
