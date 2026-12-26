/**
 * When `factory/land/mend.mjs` takes the forge's rerun as decided: with the first job that failed
 * in both attempts, while the others still run, and as passed only when all of them have ended.
 */
import { describe, expect } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import {
  commitAt,
  type Job,
  jobsAre,
  redAgain,
  type Reported,
  requires,
  RERUNS,
  runOf,
} from "./mend-forge.js";
import { it, type Mending, REVERT } from "./mend-setup.js";

const LINUX = "linux-tests (3)";
const WINDOWS = "windows-tests (4)";
/** The first attempt: a job on each system failed, and the job that stands for the check. */
const FIRST = jobsAre(1, [
  { name: "linux-tests (1)" },
  { name: LINUX, how: "failure" },
  { name: WINDOWS, how: "failure" },
  { name: "test", how: "failure" },
]);
/** The required check while its run goes on: the forge still shows the failure of before. */
const GOES_ON: Reported[] = [{ how: "FAILURE", runGoesOn: true }];

/** The forge while the second attempt has come as far as `jobs`. */
const rerunning = (m: Mending, red: string, jobs: Job[], checks = GOES_ON) => [
  requires(),
  commitAt(red, checks),
  runOf(red, 2),
  FIRST,
  jobsAre(2, jobs),
  commitAt(m.green, [{}]),
];

/** A red commit whose failed jobs the forge was asked to run again. */
async function askedAgain(m: Mending): Promise<string> {
  const red = m.breaks();
  m.gh.script([
    requires(),
    commitAt(red, [{ how: "FAILURE" }]),
    runOf(red, 1, "failure"),
    RERUNS,
    commitAt(m.green, [{}]),
  ]);
  const asked = await m.run(red, REVERT);
  expect(asked.waiting, asked.err).toContain("runs its failed jobs once more");
  return red;
}

describe("mend.mjs while the forge's rerun goes on", BESIDE, () => {
  it.for<[string, Reported[]]>([
    ["still shows the failure of before", GOES_ON],
    ["shows no required check yet", [{ name: WINDOWS, running: true }]],
  ])(
    "goes on as soon as one job has failed again, when the forge %s",
    async ([, checks], { m }) => {
      const red = await askedAgain(m);
      const ended = "2026-01-01T00:08:58Z";
      const jobs: Job[] = [
        { name: LINUX, how: "failure", completed_at: ended },
        { name: WINDOWS, how: "running" },
      ];
      m.gh.script(rerunning(m, red, jobs, checks));
      const r = await m.run(red, REVERT);
      expect(r.result, r.err).toBe("revert");
      expect(r.facts).toMatchObject({
        check: "test",
        rerun: "failed again",
        decidedBy: `${LINUX}: Tests`,
        jobs: [`${LINUX}: Tests`],
      });
      expect(r.times?.rerun?.ended).toBe(ended);
    },
  );

  it("waits while one job has passed and another runs, and says flaky when all have passed", async ({
    m,
  }) => {
    const red = await askedAgain(m);
    m.gh.script(
      rerunning(m, red, [{ name: LINUX }, { name: WINDOWS, how: "running" }]),
    );
    expect(await m.run(red, REVERT)).toMatchObject({
      code: 75,
      waiting: `mend: the checks of ${red.slice(0, 12)} have not ended`,
    });
    m.gh.script([
      requires(),
      commitAt(red, [{}]),
      runOf(red, 2, "success"),
      FIRST,
    ]);
    const r = await m.run(red, REVERT);
    expect(r.result, r.err).toBe("flaky");
    expect(r.jobs).toContain(`${LINUX}: Tests`);
    expect(m.head()).toBe(m.green);
  });

  it("does not take a failure of the first attempt for a second one", async ({
    m,
  }) => {
    const red = await askedAgain(m);
    // The forge lists a job it did not run again with the times it had.
    const old: Job = {
      name: LINUX,
      how: "failure",
      started_at: "2026-01-01T00:00:00Z",
      completed_at: "2026-01-01T00:05:00Z",
    };
    // Nor is one that failed only now a second failure.
    const other: Job = { name: "linux-tests (1)", how: "failure" };
    m.gh.script(
      rerunning(m, red, [old, other, { name: WINDOWS, how: "running" }]),
    );
    expect((await m.run(red, REVERT)).waiting).toContain("have not ended");
  });
});

describe("mend.mjs, once a job has failed again", BESIDE, () => {
  it("keeps to it when a newer attempt passes", async ({ m }) => {
    const red = await askedAgain(m);
    const tip = m.land("Add a file", { "other.txt": "o\n" });
    const direct = { ...REVERT, LAND_BY: "direct" };
    m.gh.script([
      ...rerunning(m, red, [{ name: LINUX, how: "failure" }]),
      commitAt(tip, [{ running: true }]),
    ]);
    const waits = await m.run(red, direct);
    expect(waits.waiting, waits.err).toContain("main's newest commit");
    m.gh.script([
      requires(),
      commitAt(red, [{}]),
      runOf(red, 3, "success"),
      commitAt(tip, [{ how: "FAILURE" }]),
      commitAt(m.green, [{}]),
    ]);
    const r = await m.run(red, direct);
    expect(r.result, r.err).toBe("revert");
    expect(r.facts).toMatchObject({ decidedBy: `${LINUX}: Tests` });
  });

  it("names the job that failed first when the whole run has ended", async ({
    m,
  }) => {
    const red = m.breaks();
    const ended = "2026-01-01T00:08:00Z";
    m.gh.script([
      jobsAre(2, [
        { name: WINDOWS, how: "failure" },
        { name: LINUX, how: "failure", completed_at: ended },
        { name: "test", how: "failure" },
      ]),
      FIRST,
      ...redAgain(red),
      commitAt(m.green, [{}]),
    ]);
    const r = await m.run(red, REVERT);
    expect(r.result, r.err).toBe("revert");
    expect(r.facts).toMatchObject({ decidedBy: `${LINUX}: Tests` });
    expect(r.times?.rerun?.ended).toBe(ended);
  });
});
