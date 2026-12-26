// @module-tag protection
/**
 * The loosening check on what the control view keeps beyond gates, checks and permissions: what
 * a worker can reach, the factory's proof and default settings, component sources, and the
 * documents that trigger runs. A proposal may change none of them.
 */
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkLoosening } from "../../src/improve/loosen.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { edit, writeImproveFactory } from "./helpers.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-improve-reach-")),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const F = "factory.yaml";
const WORKER = "workers/implementer/worker.md";

async function load(dir: string): Promise<EffectiveFactory> {
  const result = await validateFactory(dir);
  if (!result.effective)
    throw new Error(
      `invalid factory: ${result.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`,
    );
  return result.effective;
}

type Change = (dir: string) => void;

/** Two copies of the improve factory, `before` applied to both and `after` to the second. */
async function refusals(before: Change, after: Change): Promise<string[]> {
  n += 1;
  const a = writeImproveFactory(join(root, `case-${n}-before`));
  const b = writeImproveFactory(join(root, `case-${n}-after`));
  before(a);
  before(b);
  after(b);
  return checkLoosening(await load(a), await load(b)).map(
    (r) => `${r.rule}: ${r.message}`,
  );
}

const none: Change = () => undefined;

describe("what a worker can reach", () => {
  it("a proposal that gives a worker a network policy is refused as widening its reach", async () => {
    expect(
      await refusals(none, (d) =>
        edit(
          d,
          WORKER,
          "description: Implements changes.\n",
          "description: Implements changes.\nnetworkPolicy:\n  allowedHosts: [example.com]\n",
        ),
      ),
    ).toContain(
      "permission: changes networkPolicy of worker implementer: that can widen what the worker can reach",
    );
  });

  it("a proposal that changes a worker's secrets is refused as widening its reach", async () => {
    expect(
      await refusals(
        (d) =>
          edit(
            d,
            WORKER,
            "description: Implements changes.\n",
            "description: Implements changes.\nsecrets: [API_TOKEN]\n",
          ),
        (d) =>
          edit(
            d,
            WORKER,
            "secrets: [API_TOKEN]",
            "secrets: [API_TOKEN, DEPLOY_KEY]",
          ),
      ),
    ).toContain(
      "permission: changes secrets of worker implementer: that can widen what the worker can reach",
    );
  });
});

describe("the factory's own settings", () => {
  it("a proposal that sets the proof setup command is refused", async () => {
    expect(
      await refusals(none, (d) =>
        edit(
          d,
          F,
          "    mutation: true\n",
          "    mutation: true\n    setup: npm ci\n",
        ),
      ),
    ).toEqual([
      "proof: changes x-ofs.proof.setup: a proposal may only turn allowUnproven off and mutation on",
    ]);
  });

  it("a proposal that turns the runtime's commits off is refused", async () => {
    expect(
      await refusals(none, (d) =>
        edit(
          d,
          F,
          "    maxVisits: 4\n",
          '    maxVisits: 4\n    commit: "off"\n',
        ),
      ),
    ).toEqual(["structure: changes x-ofs.defaults.commit"]);
  });

  it("a proposal that adds a component source is refused", async () => {
    expect(
      await refusals(none, (d) =>
        edit(
          d,
          F,
          "  risk:\n",
          "  sources:\n    - git: example-org/components\n  risk:\n",
        ),
      ),
    ).toContain("structure: changes the component sources (x-ofs.sources)");
  });
});

/** Adds an automation `nightly` run by the implementer. */
const nightly: Change = (d) => {
  mkdirSync(join(d, "automations/nightly"), { recursive: true });
  writeFileSync(
    join(d, "automations/nightly/automation.md"),
    '---\ndisplayName: Nightly\nworker: implementer\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 3 * * *"\n---\nRun the nightly job.\n',
  );
};

describe("the documents that trigger runs", () => {
  it("a proposal that changes an automation is refused", async () => {
    expect(
      await refusals(nightly, (d) =>
        edit(
          d,
          "automations/nightly/automation.md",
          "Run the nightly job.",
          "Run it hourly.",
        ),
      ),
    ).toEqual(["structure: changes automations/nightly"]);
  });
});
