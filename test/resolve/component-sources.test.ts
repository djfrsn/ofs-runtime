/** Version selection across several component sources (§4.1). */
import { afterAll, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import {
  componentSourceOptions,
  defaultConfig,
} from "../../src/registry/config.js";
import { writeTestRegistry } from "../helpers/registry.js";
import {
  cleanupFixtures,
  F,
  factory,
  imported,
  resolveOk,
} from "./expand-helpers.js";

afterAll(cleanupFixtures);

describe("version selection (§4.1)", () => {
  it("the first source that holds a component wins; versions are not merged", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "work" },
      stages: { work: { extends: "warp/loop@latest", to: "end" } },
    });
    writeTestRegistry(f.path("../second"));
    f.write(
      "../first/blueprints/loop/blueprint.yaml",
      'version: "0.1.0"\nblueprint:\n  worker: warp/crew/boss@^1\n  start:\n    to: only\n  stages:\n    only:\n      worker: warp/crew/maker@^1\n      prompt: Only stage.\n      to: end\n',
    );
    f.set(F, ["x-ofs"], {
      sources: [{ path: "../first" }, { path: "../second" }],
    });
    const e = await resolveOk(f);
    expect(e.components.find((c) => c.kind === "blueprint")).toEqual({
      kind: "blueprint",
      ref: "warp/loop@latest",
      version: "0.1.0",
      source: "path:../first",
    });
    // The worker is not in ../first, so the second source supplies it.
    expect(
      e.components.find((c) => c.ref === "warp/crew/maker@^1")?.source,
    ).toBe("path:../second");
  });

  it("stage references of automations, scorers and suites are checked against imported stages", async () => {
    const f = factory(imported({}));
    f.write(
      "automations/nightly/automation.md",
      '---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 3 * * *"\nstage: check\n---\nRun the nightly check.\n',
    );
    await resolveOk(f);
    f.set("automations/nightly/automation.md", ["stage"], "deploy");
    const { diagnostics } = await validateFactory(f.root);
    expect(diagnostics.map((d) => [d.code, d.file])).toEqual([
      ["automations/unknown-stage", "automations/nightly/automation.md"],
    ]);
  });

  it("`sources` of the machine config are looked in after the factory's own, in their order", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "work" },
      stages: { work: { extends: "warp/loop@^2", to: "end" } },
    });
    for (const name of ["own", "one", "two"])
      writeTestRegistry(f.path(`../${name}`));
    const paths = ["one", "two"].map((name) => ({
      path: f.path(`../${name}`),
    }));
    const options = componentSourceOptions({
      ...defaultConfig(),
      sources: paths,
    });
    const usedWith = async () => {
      const { effective, diagnostics } = await validateFactory(f.root, options);
      expect(diagnostics).toEqual([]);
      return effective?.components[0]?.source;
    };
    f.set(F, ["x-ofs"], { sources: [{ path: "../own" }] });
    expect(await usedWith()).toBe("path:../own");
    f.del(F, ["x-ofs"]);
    expect(await usedWith()).toBe("path:one");
  });

  it("caller sources come after the factory sources", async () => {
    const f = factory({
      worker: "foreman",
      start: { to: "work" },
      stages: { work: { extends: "warp/loop@^2", to: "end" } },
    });
    f.del(F, ["x-ofs"]);
    const result = await validateFactory(f.root, {
      sources: [{ path: f.path("../registry") }],
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.effective!.components[0]!.source).toBe("path:registry");
  });
});
