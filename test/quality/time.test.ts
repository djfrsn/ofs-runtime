/**
 * The time budget (quality/time-budget.ts): what a Vitest JSON report says the files took, held
 * against pins that may only fall. Each rule the budget rests on is a case: under passes, a file
 * over its cap fails, a suite over its total fails, lowering never raises and never pins a bare
 * measurement, and a report that is malformed, empty or another suite's is refused.
 */
import { describe, expect, it } from "vitest";
import {
  fileSpans,
  isSuite,
  LOWER_NEEDS,
  lowerPin,
  measure,
  mergeReports,
  overBudget,
  parsePins,
  parseReport,
  type Report,
  type SuitePin,
  slowest,
  wrongSuite,
  wrongSystem,
} from "../../quality/time-budget.ts";

const ROOT = "/work/repo";
const WINDOWS_ROOT = "D:\\a\\repo";
const START = 1_800_000_000_000;

interface File {
  readonly name: string;
  readonly seconds?: number;
  readonly statuses?: readonly string[];
}

/** A report as the JSON reporter writes it; a file without seconds has no times. */
function report(files: readonly File[]): Report {
  const testResults: Report["testResults"] = [];
  for (const { name, seconds, statuses = ["passed"] } of files) {
    const assertionResults = statuses.map((status) => ({ status }));
    if (seconds === undefined) {
      testResults.push({ name, assertionResults });
      continue;
    }
    const endTime = START + seconds * 1000;
    testResults.push({ name, startTime: START, endTime, assertionResults });
  }
  return { testResults };
}

function gate(seconds: readonly number[]): Report {
  return report(
    seconds.map((value, index) => ({
      name: `${ROOT}/test/exec/file-${index}.test.ts`,
      seconds: value,
    })),
  );
}

const PIN: SuitePin = {
  job: "test",
  margin: 0.25,
  fileSeconds: 30,
  totalSeconds: 100,
};

describe("a file's span", () => {
  it("is the time from its first test's start to its last test's end, by path from the root", () => {
    const spans = fileSpans(gate([12.5, 3]), ROOT);
    expect(spans).toEqual([
      { name: "test/exec/file-0.test.ts", seconds: 12.5 },
      { name: "test/exec/file-1.test.ts", seconds: 3 },
    ]);
    expect(measure(spans)).toEqual({
      files: 2,
      fileSeconds: 12.5,
      totalSeconds: 15.5,
    });
  });

  it("reads a Windows path as the same file", () => {
    const written = report([
      { name: `${WINDOWS_ROOT}\\test\\exec\\a.test.ts`, seconds: 2 },
      { name: "D:/a/repo/test/exec/b.test.ts", seconds: 1 },
    ]);
    expect(fileSpans(written, WINDOWS_ROOT).map(({ name }) => name)).toEqual([
      "test/exec/a.test.ts",
      "test/exec/b.test.ts",
    ]);
  });

  describe("of a report written in another checkout", () => {
    const FILES = new Set([
      "test/a.test.ts",
      "test/b.test.ts",
      "app/test/a.test.ts",
      "app/src/page.ts",
    ]);
    const names = (...written: string[]) =>
      fileSpans(
        report(written.map((name) => ({ name, seconds: 1 }))),
        ROOT,
        FILES,
      ).map(({ name }) => name);

    it("is named by its path in the repository, from either system", () => {
      expect(names("D:/a/repo/repo/test/a.test.ts")).toEqual([
        "test/a.test.ts",
      ]);
      expect(names("D:\\a\\repo\\repo\\test\\a.test.ts")).toEqual([
        "test/a.test.ts",
      ]);
      expect(names("/home/other/copy/test/a.test.ts")).toEqual([
        "test/a.test.ts",
      ]);
      // Shards whose runners had their checkouts in two places.
      expect(names("C:/w/test/a.test.ts", "D:/w/test/b.test.ts")).toEqual([
        "test/a.test.ts",
        "test/b.test.ts",
      ]);
    });

    it("keeps its whole path when the repository has no such file, and takes no other's name", () => {
      const inside = ["D:/r/test/a.test.ts", "D:/r/test/b.test.ts"];
      for (const strange of [
        "D:/r/test/gone.test.ts",
        // Each ends like `test/b.test.ts`, which is another file.
        "D:/r/app/test/b.test.ts",
        "D:/r/node_modules/dep/test/b.test.ts",
      ]) {
        expect(names(...inside, strange)).toEqual([
          "test/a.test.ts",
          "test/b.test.ts",
          strange,
        ]);
      }
      expect(names("D:/r/app/test/b.test.ts")).toEqual([
        "D:/r/app/test/b.test.ts",
      ]);
      expect(names("D:/r/app/test/a.test.ts")).toEqual(["app/test/a.test.ts"]);
    });
  });

  it("keeps both spans of a file that two projects ran", () => {
    const name = `${ROOT}/test/ui/server.test.ts`;
    const spans = fileSpans(
      report([
        { name, seconds: 4 },
        { name, seconds: 6 },
      ]),
      ROOT,
    );
    expect(measure(spans)).toEqual({
      files: 2,
      fileSeconds: 6,
      totalSeconds: 10,
    });
  });

  it("leaves out a file that ran no test or has no times", () => {
    const spans = fileSpans(
      report([
        { name: `${ROOT}/test/a.test.ts`, seconds: 5, statuses: ["skipped"] },
        { name: `${ROOT}/test/b.test.ts` },
        { name: `${ROOT}/test/c.test.ts`, seconds: 0 },
        { name: `${ROOT}/test/d.test.ts`, seconds: 1, statuses: ["failed"] },
      ]),
      ROOT,
    );
    expect(spans.map(({ name }) => name)).toEqual(["test/d.test.ts"]);
  });

  it("lists the slowest first, and files of one span by name", () => {
    const spans = fileSpans(gate([1, 9, 9, 4]), ROOT);
    expect(slowest(spans, 3).map(({ name }) => name)).toEqual([
      "test/exec/file-1.test.ts",
      "test/exec/file-2.test.ts",
      "test/exec/file-3.test.ts",
    ]);
    expect(slowest(fileSpans(gate(Array(14).fill(1)), ROOT))).toHaveLength(10);
  });
});

describe("the budget", () => {
  it("passes a suite that is under both pins, and one that is exactly on them", () => {
    expect(overBudget(fileSpans(gate([10, 20, 29]), ROOT), PIN)).toEqual({
      files: [],
    });
    expect(overBudget(fileSpans(gate([30, 30, 30, 10]), ROOT), PIN)).toEqual({
      files: [],
    });
  });

  it("names each file over the cap for one file, the slowest first, apart from the total", () => {
    const over = overBudget(fileSpans(gate([31, 5, 40.25]), ROOT), PIN);
    expect(over).toEqual({
      files: [
        { name: "test/exec/file-2.test.ts", seconds: 40.25 },
        { name: "test/exec/file-0.test.ts", seconds: 31 },
      ],
    });
  });

  it("fails a suite whose files add up to more than its total, though no file is over", () => {
    const over = overBudget(fileSpans(gate([25, 25, 25, 25, 1]), ROOT), PIN);
    expect(over).toEqual({
      files: [],
      total: "101.0 s over 5 files, pinned 100 s",
    });
  });

  it("says both when both are over", () => {
    const over = overBudget(fileSpans(gate([60, 50]), ROOT), PIN);
    expect(over.files).toHaveLength(2);
    expect(over.total).toMatch(/^110\.0 s/);
  });
});

describe("lowering", () => {
  it("lowers each pin to the highest of the runs plus the margin", () => {
    const runs = [gate([10, 20]), gate([16, 8]), gate([12, 12, 12])].map(
      (run) => measure(fileSpans(run, ROOT)),
    );
    expect(lowerPin(PIN, runs)).toEqual({
      job: "test",
      margin: 0.25,
      // 20 s and 36 s were the highest; a quarter more is 25 and 45.
      fileSeconds: 25,
      totalSeconds: 45,
    });
  });

  it("never raises a pin, whatever was measured", () => {
    const slow = [measure(fileSpans(gate([200, 300]), ROOT))];
    expect(lowerPin(PIN, slow)).toEqual(PIN);
  });

  it("lowers one pin and leaves the other when only one fell", () => {
    const runs = [measure(fileSpans(gate([28, 8]), ROOT))];
    // 28 s plus a quarter is 35, over the pin of 30: the file pin stays.
    expect(lowerPin(PIN, runs)).toEqual({ ...PIN, totalSeconds: 45 });
  });

  it("rounds up to a whole second and changes nothing when no run measured anything", () => {
    const runs = [measure(fileSpans(gate([10.1]), ROOT))];
    expect(lowerPin(PIN, runs).fileSeconds).toBe(13);
    expect(lowerPin(PIN, [])).toEqual(PIN);
    expect(lowerPin(PIN, [measure([])])).toEqual(PIN);
  });

  it("asks for several runs", () => {
    expect(LOWER_NEEDS).toBeGreaterThanOrEqual(5);
  });
});

describe("a report that cannot be read", () => {
  it("is refused when it is not JSON or not a Vitest report", () => {
    expect(() => parseReport("<html>")).toThrow("the report is not JSON");
    expect(() => parseReport("{}")).toThrow("the report is malformed");
    expect(() =>
      parseReport(JSON.stringify({ testResults: [{ name: 1 }] })),
    ).toThrow("the report is malformed");
  });

  it("is read when it is one, whatever else the reporter adds", () => {
    const text = JSON.stringify({ ...gate([2]), numTotalTests: 1 });
    expect(fileSpans(parseReport(text), ROOT)).toHaveLength(1);
  });
});

describe("the reports of a run's shards", () => {
  const shard = (file: string, seconds: number) =>
    JSON.stringify({
      numTotalTests: 1,
      ...report([
        { name: `${ROOT}/test/browser/next/${file}.test.ts`, seconds },
      ]),
    });

  it("are one report of every file, measured as one run", () => {
    const merged = parseReport(
      mergeReports([shard("task", 40), shard("inbox", 20), shard("shell", 5)]),
    );
    expect(measure(fileSpans(merged, ROOT))).toEqual({
      files: 3,
      fileSeconds: 40,
      totalSeconds: 65,
    });
    expect(wrongSuite("browser", merged)).toBeUndefined();
  });

  it("keep what the reporter wrote of a file and of each of its tests", () => {
    const one = {
      name: `${ROOT}/test/browser/next/task.test.ts`,
      startTime: START,
      endTime: START + 40_000,
      message: "",
      assertionResults: [
        { status: "passed", fullName: "a task is drawn", duration: 39_000 },
      ],
    };
    const merged: unknown = JSON.parse(
      mergeReports([JSON.stringify({ numTotalTests: 1, testResults: [one] })]),
    );
    expect(merged).toEqual({ testResults: [one] });
  });

  it("are refused when a file is in two of them, or one is no report", () => {
    expect(() => mergeReports([shard("task", 40), shard("task", 41)])).toThrow(
      "test/browser/next/task.test.ts is in two of the reports",
    );
    expect(() => mergeReports([shard("task", 40), "{}"])).toThrow(
      "the report is malformed",
    );
  });

  it("keep both runs of a file that two projects ran on one runner", () => {
    // The root suite runs the server tests in two projects: one report holds the file twice.
    const twice = JSON.stringify(
      report([
        { name: `${ROOT}/test/ui/server.test.ts`, seconds: 7 },
        { name: `${ROOT}/test/ui/server.test.ts`, seconds: 9 },
      ]),
    );
    const other = JSON.stringify(
      report([{ name: `${ROOT}/test/load/rules.test.ts`, seconds: 4 }]),
    );
    const merged = parseReport(mergeReports([twice, other]));
    expect(measure(fileSpans(merged, ROOT))).toEqual({
      files: 3,
      fileSeconds: 9,
      totalSeconds: 20,
    });
    // The same runner's report given twice is still refused.
    expect(() => mergeReports([twice, other, twice])).toThrow(
      "test/ui/server.test.ts is in two of the reports",
    );
  });
});

describe("a report of the wrong suite", () => {
  const browser = report([
    { name: `${ROOT}/test/browser/next/task.test.ts`, seconds: 40 },
  ]);
  const windows = report([
    { name: `${WINDOWS_ROOT}\\test\\exec\\a.test.ts`, seconds: 2 },
  ]);

  it("accepts each suite's own report, and a gate's report from either system", () => {
    expect(wrongSuite("gate-linux", gate([1]))).toBeUndefined();
    expect(wrongSuite("gate-windows", windows)).toBeUndefined();
    expect(wrongSuite("gate-windows", gate([1]))).toBeUndefined();
    expect(wrongSuite("browser", browser)).toBeUndefined();
  });

  it("refuses another suite's, so that it does not pass against these pins", () => {
    expect(wrongSuite("browser", gate([1]))).toBe(
      "it holds files outside test/browser",
    );
    expect(wrongSuite("gate-linux", browser)).toBe(
      "it holds files of test/browser",
    );
    expect(wrongSuite("gate-windows", browser)).toBe(
      "it holds files of test/browser",
    );
  });

  it("before lowering, refuses a report written on the other system", () => {
    expect(wrongSystem("gate-linux", gate([1]))).toBeUndefined();
    expect(wrongSystem("browser", browser)).toBeUndefined();
    expect(wrongSystem("gate-windows", windows)).toBeUndefined();
    expect(
      wrongSystem(
        "gate-windows",
        report([{ name: "D:/a/repo/test/exec/b.test.ts", seconds: 1 }]),
      ),
    ).toBeUndefined();
    expect(wrongSystem("gate-linux", windows)).toBe(
      "it was written on Windows",
    );
    expect(wrongSystem("gate-windows", gate([1]))).toBe(
      "it was not written on Windows",
    );
  });

  it("refuses a report in which no file ran a test", () => {
    expect(wrongSuite("gate-linux", report([]))).toBe(
      "no file in it ran a test",
    );
    expect(
      wrongSuite(
        "gate-linux",
        report([{ name: `${ROOT}/test/a.test.ts`, statuses: ["skipped"] }]),
      ),
    ).toBe("no file in it ran a test");
  });

  it("knows the suites by name", () => {
    expect(isSuite("browser")).toBe(true);
    expect(isSuite("gate")).toBe(false);
    expect(isSuite("toString")).toBe(false);
  });
});

describe("the pin file", () => {
  const pins = {
    jobs: { test: { minutes: 11, testsMinutes: 10 }, last: { minutes: 1 } },
    suites: { "gate-linux": PIN, "gate-windows": PIN, browser: PIN },
  };

  it("is read when every suite has its pins", () => {
    expect(parsePins(JSON.stringify(pins)).suites.browser).toEqual(PIN);
  });

  it("is refused with a key it does not know, a pin that is not a whole second, or a suite missing", () => {
    const refused = [
      { ...pins, extra: 1 },
      { ...pins, suites: { ...pins.suites, browser: { ...PIN, margin: 2 } } },
      {
        ...pins,
        suites: { ...pins.suites, browser: { ...PIN, fileSeconds: 1.5 } },
      },
      { ...pins, suites: { "gate-linux": PIN, browser: PIN } },
    ];
    for (const file of refused) {
      expect(() => parsePins(JSON.stringify(file))).toThrow(
        "the time pin file is malformed",
      );
    }
    expect(() => parsePins("not json")).toThrow(
      "the time pin file is not JSON",
    );
  });
});
