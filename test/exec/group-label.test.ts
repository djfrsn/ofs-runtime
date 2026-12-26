// @module-tag ordinary
/**
 * `x-ofs.group` is for the drawing alone (docs/architecture.md, "Groups of stages"): a task takes
 * the same stages in the same order, and its agents are told the same, with labels and without.
 */
import { expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { Scope } from "../../src/model/types.js";
import { drive, promptsWithoutScratch, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

/** Labels every stage of the scope and of those in it, neighbours alike and unlike. */
function label(scope: Scope): void {
  Object.values(scope.stages).forEach((stage, at) => {
    const own = stage.ext["x-ofs"];
    const settings = own instanceof Object && !Array.isArray(own) ? own : {};
    stage.ext["x-ofs"] = { ...settings, group: at < 2 ? "Build" : "Release" };
    if (stage.kind === "scope") label(stage.scope);
  });
}

/** Sent back once at the last gate, then shipped: what the task did, and what it was told. */
async function ran(name: string, labelled: boolean) {
  const factory = sampleFactory(ctx.home, name);
  if (labelled && factory.blueprint) label(factory.blueprint.root);
  const store = Store.open(factory);
  const driver = new FakeAgent(sampleScript([]));
  const executor = new Executor({ factory, store, driver });
  const task = executor.createTask("Add a --quiet flag.");
  const { outcome } = await drive(executor, task.id, ANSWERS);
  const events = store.events(task.id);
  return {
    status: outcome.status,
    steps: events.map((event) => [event.type, event.stage]),
    entered: events.flatMap((event) =>
      event.type === "stage.started" ? [event.stage] : [],
    ),
    prompts: promptsWithoutScratch(events, store).map((prompt) =>
      prompt?.replaceAll(name, "the factory"),
    ),
  };
}

const ANSWERS = [
  { gate: "go_live", choice: "rework" },
  { gate: "go_live", choice: "ship" },
];

it("a task takes the same stages in the same order with labels and without", async () => {
  const without = await ran("lamplighter", false);
  const labelled = await ran("lamplighter-labelled", true);
  expect(without.status).toBe("completed");
  expect(without.entered.length).toBeGreaterThan(6);
  expect(labelled.entered).toEqual(without.entered);
  expect(labelled.steps).toEqual(without.steps);
  expect(labelled.prompts).toEqual(without.prompts);
});
