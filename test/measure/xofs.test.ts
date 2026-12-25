import { afterEach, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import { Fixture } from "../helpers/fixture.js";

const SCORER = "scorers/review-quality/scorer.md";
const TASK = "benchmarks/smoke/tasks/add-health-endpoint.yaml";

describe("x-ofs on scorers and benchmark tasks", () => {
  let fixture: Fixture | undefined;
  afterEach(() => fixture?.cleanup());

  async function codes(
    edit: (f: Fixture) => void,
  ): Promise<Array<[string, string | undefined, string | undefined]>> {
    fixture = Fixture.copy("sample");
    edit(fixture);
    const { diagnostics } = await validateFactory(fixture.root);
    return diagnostics.map((d) => [d.code, d.file, d.pointer]);
  }

  it("accepts valid values", async () => {
    expect(
      await codes((f) =>
        f
          .set(SCORER, ["x-ofs"], {
            validation: { minSamples: 30, minAgreement: 0.9 },
            maxAttempts: 2,
          })
          .set(TASK, ["x-ofs"], {
            checks: [{ name: "tests", run: "npm test", timeoutSeconds: 300 }],
            gateAnswers: {
              plan_approval: "approve",
              risky_change: { text: "proceed" },
            },
          }),
      ),
    ).toEqual([]);
  });

  it("reports a bad scorer x-ofs against the scorer file", async () => {
    const found = await codes((f) =>
      f.set(SCORER, ["x-ofs"], {
        validation: { minAgreement: 1.5 },
        samples: 3,
      }),
    );
    expect(found).toEqual([
      ["schema/unknown-property", SCORER, "/x-ofs/samples"],
      ["schema/maximum", SCORER, "/x-ofs/validation/minAgreement"],
    ]);
  });

  it("reports a bad benchmark task x-ofs and duplicate check names", async () => {
    const bad = await codes((f) =>
      f.set(TASK, ["x-ofs"], {
        checks: [{ name: "tests" }],
        gateAnswers: { plan_approval: 3 },
      }),
    );
    expect(
      bad.every(([code, file]) => code.startsWith("schema/") && file === TASK),
    ).toBe(true);
    expect(bad.map(([, , pointer]) => pointer)).toEqual(
      expect.arrayContaining([
        "/x-ofs/checks/0",
        "/x-ofs/gateAnswers/plan_approval",
      ]),
    );

    const dup = await codes((f) =>
      f.set(TASK, ["x-ofs"], {
        checks: [
          { name: "tests", run: "a" },
          { name: "tests", run: "b" },
        ],
      }),
    );
    expect(dup).toEqual([
      ["x-ofs/duplicate-check-name", TASK, "/x-ofs/checks/1/name"],
    ]);
  });

  it("checks the time limit of a suite, and the exam files and names of a task", async () => {
    const SUITE = "benchmarks/smoke/suite.yaml";
    expect(
      await codes((f) =>
        f
          .set(SUITE, ["x-ofs"], { timeLimitSeconds: 900 })
          .set(TASK, ["x-ofs"], {
            checks: [{ name: "tests", run: "npm test" }],
            examFiles: "exams/health",
            names: ["GET /health"],
          }),
      ),
    ).toEqual([]);
    expect(
      await codes((f) =>
        f.set(SUITE, ["x-ofs"], { timeLimitSeconds: 0, limit: 3 }),
      ),
    ).toEqual(
      expect.arrayContaining([
        ["schema/unknown-property", SUITE, "/x-ofs/limit"],
        [expect.any(String), SUITE, "/x-ofs/timeLimitSeconds"],
      ]),
    );
    for (const examFiles of ["/exam", "../exam", "a/../../exam", "a\\b"])
      expect(
        await codes((f) => f.set(TASK, ["x-ofs"], { examFiles, names: [] })),
        examFiles,
      ).toEqual(
        expect.arrayContaining([
          ["schema/pattern", TASK, "/x-ofs/examFiles"],
          [expect.any(String), TASK, "/x-ofs/names"],
        ]),
      );
  });
});
