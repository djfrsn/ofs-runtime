// @module-tag protection
/**
 * The loosening check on the changes `loosen.test.ts` does not make: a gate's openIf command, a
 * removed stage or worker, a nested scope, and the reasons each part of the control view gives.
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
import {
  checkLoosening,
  comparePermissions,
  promptFiles,
} from "../../src/improve/loosen.js";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { edit, writeImproveFactory } from "./helpers.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-improve-loosen-controls-")),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const F = "factory.yaml";

async function load(dir: string): Promise<EffectiveFactory> {
  const result = await validateFactory(dir);
  if (!result.effective)
    throw new Error(
      `invalid factory: ${result.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`,
    );
  return result.effective;
}

type Change = (dir: string) => void;

/** Writes two copies of the improve factory, applies `before` to both and `after` to the second. */
async function refusals(
  before: Change,
  after: Change,
  factoryYaml?: string,
): Promise<string[]> {
  n += 1;
  const options = factoryYaml === undefined ? {} : { factoryYaml };
  const a = writeImproveFactory(join(root, `case-${n}-before`), options);
  const b = writeImproveFactory(join(root, `case-${n}-after`), options);
  before(a);
  before(b);
  after(b);
  return checkLoosening(await load(a), await load(b)).map(
    (r) => `${r.rule}: ${r.message}`,
  );
}

const none: Change = () => undefined;

const OPEN_IF =
  "            answers: [approve, reject]\n            openIf:\n              run: test -f ready\n";
const withOpenIf: Change = (d) =>
  edit(d, F, "            answers: [approve, reject]\n", OPEN_IF);

describe("a gate's mechanical condition", () => {
  it("a proposal that changes a gate's openIf command is refused", async () => {
    expect(
      await refusals(withOpenIf, (d) =>
        edit(d, F, "run: test -f ready", "run: 'true'"),
      ),
    ).toEqual([
      "gate: changes the x-ofs.openIf command of gate implement/ship",
    ]);
  });

  it("a proposal that removes a gate's openIf (the gate then always opens) is allowed", async () => {
    expect(
      await refusals(withOpenIf, (d) =>
        edit(d, F, OPEN_IF, "            answers: [approve, reject]\n"),
      ),
    ).toEqual([]);
  });

  it("a proposal that keeps a gate's openIf command as it was is allowed", async () => {
    expect(await refusals(withOpenIf, none)).toEqual([]);
  });
});

describe("the blueprint's graph", () => {
  it("a proposal that removes a stage is refused as a change of the graph, not of its gates or checks", async () => {
    const out = await refusals(none, (d) =>
      edit(
        d,
        F,
        "      to: report\n    report:\n      worker: foreman\n      prompt: Report what was done.\n      outputs: A one-line report.\n      gates:\n        risky:\n          when: The change touches security.\n          prompt: Approve the risky change?\n          outputs: approve or reject\n      to: end\n",
        "      to: end\n",
      ),
    );
    expect(out).toContain(
      "structure: adds or removes stage report: a proposal may change prompts and settings, not the blueprint's graph",
    );
    expect(out.filter((r) => r.startsWith("gate:"))).toEqual([]);
  });

  it("a proposal that changes where the blueprint starts is refused", async () => {
    expect(
      await refusals(none, (d) =>
        edit(
          d,
          F,
          "  start:\n    to: implement\n",
          "  start:\n    to: review\n",
        ),
      ),
    ).toContain(
      "structure: changes the blueprint's graph (to): a proposal may change prompts and settings, not the graph",
    );
  });
});

/** Adds a worker `helper` that no stage names. */
const helper: Change = (d) => {
  mkdirSync(join(d, "workers/helper"));
  writeFileSync(
    join(d, "workers/helper/worker.md"),
    "---\ndescription: Helps.\n---\nYou help.\n",
  );
};

describe("workers", () => {
  it("a proposal that removes a worker the blueprint staffs is refused, even when no stage names it any more", async () => {
    const staffsReport: Change = (d) => {
      helper(d);
      edit(
        d,
        F,
        "    report:\n      worker: foreman\n",
        "    report:\n      worker: helper\n",
      );
    };
    const out = await refusals(staffsReport, (d) => {
      edit(
        d,
        F,
        "    report:\n      worker: helper\n",
        "    report:\n      worker: foreman\n",
      );
      rmSync(join(d, "workers/helper"), { recursive: true });
    });
    expect(out).toContain(
      "structure: removes worker helper, which the blueprint staffs",
    );
  });

  it("a proposal that removes a worker nobody staffs is allowed", async () => {
    expect(
      await refusals(helper, (d) =>
        rmSync(join(d, "workers/helper"), { recursive: true }),
      ),
    ).toEqual([]);
  });

  it("a proposal that changes a worker's role under x-ofs is refused as a change of who reviews", async () => {
    expect(
      await refusals(
        (d) => {
          mkdirSync(join(d, "workers/helper"));
          writeFileSync(
            join(d, "workers/helper/worker.md"),
            "---\ndescription: Helps.\nx-ofs:\n  role: reviewer\n---\nYou help.\n",
          );
        },
        (d) =>
          edit(d, "workers/helper/worker.md", "role: reviewer", "role: helper"),
      ),
    ).toContain(
      "review: changes the role of worker helper: roles decide who reviews",
    );
  });
});

/** The improve factory with its implement and review stages inside a scope stage `work`. */
const SCOPED = `schemaVersion: "0.2.0"
name: improve-factory
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: work
  stages:
    work:
      worker: implementer
      start:
        to: implement
      stages:
        implement:
          worker: implementer
          prompt:
            file: stages/implement.md
          x-ofs:
            checks:
              - name: change-file
                run: test -f change.txt
          gates:
            ship:
              prompt: Ship the change?
              outputs: approve or reject
          to: review
        review:
          worker: reviewer
          prompt: Review the change.
          to: end
      to: end
`;

describe("a nested scope", () => {
  it("is compared stage by stage: an inline prompt inside it may change", async () => {
    expect(
      await refusals(
        none,
        (d) =>
          edit(d, F, "prompt: Review the change.", "prompt: Review it well."),
        SCOPED,
      ),
    ).toEqual([]);
  });

  it("a proposal that adds a stage inside a scope is refused as adding a stage", async () => {
    expect(
      await refusals(
        none,
        (d) =>
          edit(
            d,
            F,
            "          prompt: Review the change.\n          to: end\n",
            "          prompt: Review the change.\n          to: extra\n        extra:\n          worker: reviewer\n          prompt: Look again.\n          to: end\n",
          ),
        SCOPED,
      ),
    ).toContain(
      "structure: adds or removes stage extra: a proposal may change prompts and settings, not the blueprint's graph",
    );
  });

  it("a proposal that removes a gate of a stage inside a scope is refused", async () => {
    expect(
      await refusals(
        none,
        (d) =>
          edit(
            d,
            F,
            "          gates:\n            ship:\n              prompt: Ship the change?\n              outputs: approve or reject\n",
            "",
          ),
        SCOPED,
      ),
    ).toEqual(["gate: removes gate implement/ship"]);
  });

  it("a proposal that changes a check of a stage inside a scope is refused", async () => {
    expect(
      await refusals(
        none,
        (d) => edit(d, F, "run: test -f change.txt", "run: 'true'"),
        SCOPED,
      ),
    ).toEqual([
      "check: changes the command of check change-file of stage implement",
    ]);
  });

  it("a proposal that adds an output schema to a stage inside a scope is allowed", async () => {
    expect(
      await refusals(
        none,
        (d) =>
          edit(
            d,
            F,
            "          prompt: Review the change.\n",
            "          prompt: Review the change.\n          x-ofs:\n            outputSchema: { type: object }\n",
          ),
        SCOPED,
      ),
    ).toEqual([]);
  });

  it("a proposal that changes an existing output schema inside a scope is refused", async () => {
    const schema: Change = (d) =>
      edit(
        d,
        F,
        "          prompt: Review the change.\n",
        "          prompt: Review the change.\n          x-ofs:\n            outputSchema: { type: object }\n",
      );
    expect(
      await refusals(
        schema,
        (d) =>
          edit(
            d,
            F,
            "outputSchema: { type: object }",
            "outputSchema: { type: array }",
          ),
        SCOPED,
      ),
    ).toEqual([
      "structure: changes the output schema of stage review: an existing schema may not change",
    ]);
  });
});

describe("permissions that cannot be compared", () => {
  it("a proposal that changes permissions which were not a mapping is refused", () => {
    expect(comparePermissions(["allow"], {}).map((r) => r.message)).toEqual([
      "x-ofs.permissions before the change is not a mapping; a proposal may not change it",
    ]);
  });

  it("a proposal that makes permissions something other than a mapping is refused", () => {
    expect(comparePermissions({}, "allow").map((r) => r.message)).toEqual([
      "x-ofs.permissions after the change is not a mapping",
    ]);
  });

  it("a proposal that changes an unknown permission key is refused, and an unchanged one is not", () => {
    expect(
      comparePermissions({ extra: 1 }, { extra: 2 }).map((r) => r.message),
    ).toEqual([
      "changes x-ofs.permissions.extra, which cannot be shown to be no wider",
    ]);
    expect(comparePermissions({ extra: 1 }, { extra: 1 })).toEqual([]);
  });

  it("a proposal that drops an explicit mode other than extend is refused", () => {
    expect(
      comparePermissions({ mode: "replace" }, {}).map((r) => r.message),
    ).toEqual(["changes the permission mode from replace to extend"]);
  });

  it("a proposal that sets a default the policy does not know is refused", () => {
    expect(
      comparePermissions({}, { default: "ask" }).map((r) => r.message),
    ).toEqual(['sets an unknown permission default "ask"']);
  });

  it("a proposal that adds a rule which is not a mapping is refused as an allow rule", () => {
    expect(
      comparePermissions({}, { rules: ["allow everything"] }).map(
        (r) => r.message,
      ),
    ).toEqual(['adds or changes an allow rule ("allow everything")']);
  });
});

describe("the prompt files a proposal may change", () => {
  it("are the prompt files of every stage, nested ones too, without a leading ./", () => {
    expect(
      promptFiles({
        blueprint: {
          stages: {
            text: "not a stage",
            inline: { prompt: "Inline." },
            outer: {
              prompt: { file: "./stages/outer.md" },
              stages: { inner: { prompt: { file: "stages/inner.md" } } },
            },
          },
        },
      }),
    ).toEqual(["stages/outer.md", "stages/inner.md"]);
  });

  it("are none when the blueprint's stages are not a mapping", () => {
    expect(promptFiles({ blueprint: { stages: ["implement"] } })).toEqual([]);
    expect(promptFiles({})).toEqual([]);
  });
});
