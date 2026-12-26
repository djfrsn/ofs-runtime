/**
 * This repository's own factory with a change of the page: the browser suite is started on the
 * task's branch before the review, a browser test that fails goes back to the implementer, and a
 * result that is missing goes to the person at the ship gate (docs/delivery.md, "The browser suite
 * beside the review"). What the scripts decide by themselves is in `test/factory/browser.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BESIDE } from "../helpers/beside.js";
import {
  browserRed,
  errorOf,
  isStart,
  listed,
  mainRan,
  mainRed,
  testNamed,
} from "../factory/browser-forge.js";
import { commitAt } from "../factory/mend-forge.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { present, useTemp } from "./helpers.js";
import {
  results,
  type Round,
  SEED,
  setup,
  stagesOf,
} from "./own-factory-early-setup.js";
import { LANDING_SEED, ownFactoryStages } from "./own-factory-yaml.js";

const temp = useTemp("file");
const TITLE = "a long name";
/** Until a review names the commit, the forge lists no run of it, and takes the request for one. */
const NONE_YET: GhReply[] = [
  { match: ["workflow", "run"] },
  { match: ["api"], stdout: '{"workflow_runs":[]}' },
];

/** The factory with an implementer that changes a page, and the calls that started the suite. */
async function withPage(rounds: Round[], also = NONE_YET) {
  const s = await setup(temp, rounds, {
    seed: { ...SEED, ...LANDING_SEED },
    files: (visit) => ({
      "app/src/page.ts": `export const visit = ${visit};\n`,
    }),
    also,
  });
  /** The note a person reads at the open `ship` gate. */
  const noteOf = (id: string) => {
    const opened = s
      .events(id)
      .flatMap((e) => (e.type === "gate.opened" ? [e.payload] : []))
      .at(-1);
    const { gate, presented } = present(opened, "an open gate");
    expect(gate).toBe("ship");
    return z.object({ note: z.string() }).parse(JSON.parse(presented)).note;
  };
  const starts = () => s.gh.calls().filter(({ args }) => isStart(args));
  return { ...s, starts, noteOf };
}

/** What the forge says when the required checks passed and the browser run said `replies`. */
const green =
  (replies: (commit: string) => GhReply[]): Round["forge"] =>
  (commit) => [commitAt(commit, [{}]), ...replies(commit)];

// `early_started` and `early_result` name the shell `sh`, which Windows has not.
describe.skipIf(process.platform === "win32")(
  "factory/ with a change of the page",
  BESIDE,
  () => {
    it("gives the implementer the failed browser test and its error before the ship gate, and lands without another run", async () => {
      const at = { main: "" };
      const s = await withPage([
        {
          forge: green((commit) => [
            ...browserRed(commit, [TITLE], { attempt: 2 }),
            mainRan([{ commit: at.main, how: "success" }]),
          ]),
        },
        { forge: green((commit) => [listed(commit, { how: "success" })]) },
      ]);
      at.main = s.main;
      const task = await s.run();
      expect(task.status, task.why).toBe("waiting_gate");
      const events = s.events(task.id);
      const round = [
        "implement",
        "early_checks",
        "early_started",
        "review",
        "early_result",
      ];
      expect(stagesOf(events).slice(0, 10)).toEqual([...round, ...round]);
      expect(stagesOf(events).at(-1)).toBe("ship");
      expect(s.prompt(2)).toContain(testNamed(TITLE));
      expect(s.prompt(2)).toContain(errorOf(TITLE));
      expect(results(events)).toMatchObject([
        { result: "implement", checks: "green", browser: { state: "red" } },
        { result: "deliver", checks: "green", browser: { state: "green" } },
      ]);
      expect(s.noteOf(task.id)).not.toContain("browser tests");
      // One run for each round, on the task's branch.
      const branch = `ofs/${task.id}`;
      expect(
        s.starts().map(({ args }) => args[args.indexOf("--ref") + 1]),
      ).toEqual([branch, branch]);

      // From the answer to the end nothing asks for the suite or reads it.
      const before = s.gh.calls().length;
      await s.answer("ship");
      const landed = await s.run(task.id);
      expect(landed.status, landed.why).toBe("completed");
      const after = s.gh.calls().slice(before);
      expect(after.filter(({ args }) => isStart(args))).toEqual([]);
      expect(JSON.stringify(after)).not.toMatch(/actions\/(?:runs|workflows)/);
    });

    it("says at the ship gate that the browser result is missing when it did not come in time", async () => {
      const s = await withPage([
        { forge: green((commit) => [listed(commit, {})]) },
      ]);
      // The visit starts more than the limit before the script looks.
      s.clock.ahead = -2 * 3_600_000;
      const task = await s.run();
      expect(task.status, task.why).toBe("waiting_gate");
      const reason = "the browser run was not waited for after 1800 seconds";
      expect(results(s.events(task.id))).toMatchObject([
        {
          result: "deliver",
          browser: {
            state: "missing",
            reason: expect.stringContaining(reason),
          },
        },
      ]);
      // Said by the runtime and not by the one who writes the note; the gate is open all the same.
      const [address, first, ...rest] = s.noteOf(task.id).split("\n\n");
      expect(address).toMatch(/^https:/);
      expect(first).toMatch(
        /^The browser tests of this change gave no result, /,
      );
      expect(first).toContain(reason);
      expect(rest).toEqual(["One function and its test."]);
    });

    it("says first at the ship gate that the browser tests did not run, and why, when they could not be started", async () => {
      const refusal = "HTTP 403: the workflow is disabled";
      const s = await withPage(
        [{ forge: green((commit) => [listed(commit)]) }],
        [
          { match: ["workflow", "run"], stderr: refusal, exitCode: 1 },
          { match: ["api"], stdout: '{"workflow_runs":[]}' },
        ],
      );
      // More than the time a run may be missing from the forge's list.
      s.clock.ahead = -180_000;
      const task = await s.run();
      expect(task.status, task.why).toBe("waiting_gate");
      const [address, first] = s.noteOf(task.id).split("\n\n");
      expect(address).toMatch(/^https:/);
      expect(first).toMatch(/^The browser tests did not run on this change, /);
      expect(first).toContain(refusal);
      expect(s.turnsOf("ship_note")).toBe(1);
    });

    it("lets a change go on whose browser test is red on main too, and records why", async () => {
      const at = { main: "" };
      const s = await withPage([
        {
          forge: green((commit) => [
            ...browserRed(commit, [TITLE]),
            ...mainRed(at.main, [TITLE]),
          ]),
        },
      ]);
      at.main = s.main;
      const task = await s.run();
      expect(task.status, task.why).toBe("waiting_gate");
      expect(s.turnsOf("implement")).toBe(1);
      expect(results(s.events(task.id))).toMatchObject([
        {
          result: "deliver",
          browser: {
            state: "main",
            reason: expect.stringContaining("not this change's"),
          },
        },
      ]);
    });
  },
);

it("only the stages before the delivery know the browser suite", () => {
  const known = Object.entries(ownFactoryStages())
    .filter(([, stage]) =>
      /land\/(?:browser|early)\.mjs/.test(JSON.stringify(stage)),
    )
    .map(([name]) => name);
  expect(known).toEqual(["early_started", "early_result"]);
});
