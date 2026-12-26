// @module-tag ordinary
/**
 * A task of this repository's own factory (`factory/`), with the scripted agent, a fake `gh` and a
 * local remote: what `ofs trace` tells of it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createsPr, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { makeDeliveryRepos, mapRoles, setupGh } from "../helpers/delivery.js";
import {
  factoryCopy,
  LANDING_SEED,
  landingGh,
  ownCriteriaFile,
  ownFactoryRules,
} from "../runtime/own-factory-yaml.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { traceIn } from "./helpers.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const REPOSITORY = "gigabrain-os/ofs-runtime";

const files = (visit: number) => ({
  [`docs/note${visit}.md`]: "# a note\n",
});

describe("a task of factory/", () => {
  it("has its stages in order, the owners add up, and 95% of the runtime's time has a name (AC1, AC2, AC6)", async () => {
    const home = temp("home");
    const factory = factoryCopy(
      temp("factory"),
      join(temp("checks"), "checks.jsonl"),
    );
    const { checkout } = makeDeliveryRepos(
      temp("remote"),
      temp("checkout"),
      {
        "README.md": "# ofs-runtime\n",
        ...LANDING_SEED,
        "docs/dogfood.md": "# Dogfood record\n",
        "src/exec/keep.ts": "export const keep = 1;\n",
      },
      "ofs-runtime",
    );
    mapRoles(home, ["reporter"]);
    const gh = setupGh(
      temp("gh"),
      home,
      landingGh([NO_OPEN_PR, createsPr(PR_URL)]),
    );
    const drivers = fakeDrivers(ownFactoryRules(PR_URL, files));
    const options = {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: gh.env,
    };
    const add = [
      "register",
      factory,
      "--checkout",
      `${REPOSITORY}=${checkout}`,
    ];
    expect((await cli(add, { home })).err).toBe("");
    const criteria = ownCriteriaFile(temp("criteria"));
    const run = await cli(
      ["run", "Write a note.", "--criteria", criteria],
      options,
    );
    expect(run.err).toBe("");
    const id = taskIdFrom(run.out);
    const trace = await traceIn(home, id);
    expect(trace.state).toBe("completed");
    const stages = trace.spans.filter(({ parent }) => parent === undefined);
    expect(stages.map(({ facts }) => facts?.["stage"])).toEqual([
      undefined,
      "implement",
      "review",
      "pages_changed",
      "deliver",
      "ship_facts",
      "ship",
      "land",
    ]);
    expect(trace.withoutDetail).toEqual([]);
    const names = new Set(trace.spans.map(({ name }) => name));
    for (const name of [
      "workspace.prepare",
      "git.worktree",
      "git.fetch",
      "git.commit",
      "prompt.build",
      "turn.save",
      "state.save",
      "stage.enter",
      "stage.leave",
      "edge.choose",
      "session.stop",
      "gate.command",
      "turn",
      "check",
    ])
      expect(names).toContain(name);
    // Read directly, the store holds nothing of the work itself (AC6).
    const stored = readFileSync(join(home, "telemetry.db"), "latin1");
    expect(stored).toContain(id);
    for (const text of ["Write a note", "a note", "node ", "docs/", home])
      expect(stored).not.toContain(text);
    const { runtime } = trace.owners;
    expect(runtime / (runtime + trace.notRecordedMs)).toBeGreaterThan(0.95);
  });
});
