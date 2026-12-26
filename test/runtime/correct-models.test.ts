// @module-tag data
/**
 * What `scripts/correct-models.mjs` does, here by its old spelling `ofs correct-models` (the script
 * itself: `test/scripts/claude-code-models.test.ts`). A file says which model version agent sessions
 * ran on, and a correction is added to the log for each of their turns. What is checked here: that nothing is written
 * without `--add`, that a second run adds nothing, what is refused, that no event changes, and
 * every reader of a turn's model.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { taskTimes } from "../../src/exec/times.js";
import { spendReport } from "../../src/numbers/index.js";
import { ReadHome } from "../../src/runtime/read.js";
import { NumbersIndex } from "../../src/ui/server/numbers-index.js";
import { SpendIndex } from "../../src/ui/server/spend-index.js";
import { aliasHome, type AliasHome } from "./alias-home.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();
const SOURCE = "the agent's transcript, read by hand";

let made: AliasHome;
beforeEach(async () => {
  made = await aliasHome(temp);
});

/** Runs the command over a file with these lines. */
function correct(lines: string[], ...flags: string[]) {
  const file = join(made.home, "models.txt");
  writeFileSync(file, lines.join("\n"));
  return cli(["correct-models", file, "--factory", made.factory, ...flags], {
    home: made.home,
    env: { OFS_ACTOR: "alex" },
  });
}

const ALL = [
  `s-one, claude-opus-5, ${SOURCE}`,
  `s-two, claude-sonnet-5, ${SOURCE}`,
  "",
  `s-judge, claude-haiku-4-5-20251001, ${SOURCE}`,
];

/** Reads the factory's store as the control room does. */
function reading<T>(read: (store: ReturnType<ReadHome["store"]>) => T): T {
  const home = new ReadHome({ env: { ...process.env, OFS_HOME: made.home } });
  try {
    const [entry] = home.factories();
    if (entry === undefined) throw new Error("no factory");
    return read(home.store(entry));
  } finally {
    home.close();
  }
}

const bodies = () =>
  reading((store) => Array.from(store.rawEvents(), ({ body }) => body));

/** The spend by model over everything, as the report has it. */
const byModel = () =>
  reading((store) => {
    const index = new SpendIndex(store);
    index.refresh();
    const now = Date.parse("2026-03-03T00:00:00.000Z");
    return spendReport(
      [...index.tasks.values()].map((spend) => ({ spend, visits: {} })),
      { range: { from: 0, to: now }, now, offsetMinutes: 0 },
    ).byModel.map(({ model, cost }) => [model, cost.usd]);
  });

describe("ofs correct-models", () => {
  it("without --add says what would move, by model, and changes nothing", async () => {
    const before = bodies();
    const run = await correct(ALL);
    expect(run.code, run.err).toBe(0);
    // The second turn of s-one counts with its own share, 3 of the 5 recorded.
    expect(run.out).toContain(
      "would correct 4 turns of 2 tasks in alias-factory; cost that moves: $5.4500 reported\n",
    );
    expect(run.out).toContain(
      "  opus -> claude-opus-5: 2 turns, $5.0000 reported\n",
    );
    expect(run.out).toContain(
      "  sonnet -> claude-sonnet-5: 1 turn, $0.4000 reported\n",
    );
    expect(run.out).toContain(
      "  haiku -> claude-haiku-4-5-20251001: 1 turn, $0.0500 reported\n",
    );
    expect(run.out).toContain("nothing was added");
    expect(run.err).toBe(
      "note: `ofs correct-models` is an old spelling, gone in the next version; write `node scripts/correct-models.mjs <file>` in a checkout of the ofs-runtime repository, after `npm run build`: an installed ofs does not have the script\n",
    );
    expect(bodies()).toEqual(before);
  });

  it("with --add moves the cost, leaves every event as it was, and adds nothing the second time", async () => {
    const before = bodies();
    expect(byModel()).toEqual([
      ["opus", 5],
      ["claude-opus-5-6", 1],
      ["sonnet", 0.4],
      ["haiku", 0.05],
    ]);
    const run = await correct(ALL, "--add");
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("corrected 4 turns of 2 tasks");
    expect(byModel()).toEqual([
      ["claude-opus-5", 5],
      ["claude-opus-5-6", 1],
      ["claude-sonnet-5", 0.4],
      ["claude-haiku-4-5-20251001", 0.05],
    ]);
    const after = bodies();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 4);

    const again = await correct(ALL, "--add");
    expect(again.code).toBe(0);
    expect(again.out).toContain("nothing to correct in alias-factory");
    expect(bodies()).toEqual(after);
  });

  it("adds what is left when some of the file was added before", async () => {
    await correct(ALL.slice(0, 1), "--add");
    const run = await correct(ALL, "--add", "--json");
    expect(JSON.parse(run.out)).toMatchObject({
      added: true,
      turns: 2,
      tasks: 2,
      models: [
        { from: "sonnet", to: "claude-sonnet-5", turns: 1 },
        { from: "haiku", to: "claude-haiku-4-5-20251001", turns: 1 },
      ],
    });
  });

  it("refuses the file for a session the log does not have, and names the line", async () => {
    const before = bodies();
    const run = await correct(
      [...ALL, `s-nobody, claude-opus-5, ${SOURCE}`],
      "--add",
    );
    expect(run.code).toBe(2);
    expect(run.err).toContain(
      "line 5 names session s-nobody, which the log of alias-factory does not have",
    );
    expect(bodies()).toEqual(before);
  });

  it("refuses a line that is not whole, and a session named with two models", async () => {
    const before = bodies();
    const run = await correct(
      [
        "s-one, claude-opus-5",
        `s-two, a-1, ${SOURCE}`,
        `s-two, a-2, ${SOURCE}`,
      ],
      "--add",
    );
    expect(run.code).toBe(2);
    expect(run.err).toContain(
      'line 1 is not "session id, model, where that is known from"',
    );
    expect(run.err).toContain(
      "line 3 names session s-two with a-2, and line 2 with a-1",
    );
    expect(bodies()).toEqual(before);
    const none = await cli(["correct-models", "no-such-file"], {
      home: made.home,
    });
    expect(none.code).toBe(2);
    expect(none.err).toContain("no-such-file: no such file");
  });
});

describe("the readers of a corrected turn", () => {
  it("ofs log has the turn as it was recorded and the correction, with who added it", async () => {
    await correct(ALL, "--add");
    const { out } = await cli(["log", made.work], { home: made.home });
    expect(out).toContain("claude-code/opus, effort not reported");
    expect(out).toMatch(
      /turn #\d+ corrected: it ran on claude-opus-5, known from "the agent's transcript, read by hand" \[alex \(person\) via cli\]/,
    );
  });

  it("ofs show names the corrected model and the recorded one", async () => {
    await correct(ALL, "--add");
    const { out } = await cli(["show", made.work], { home: made.home });
    expect(out).toContain(
      "claude-code/claude-sonnet-5 (recorded as sonnet), effort",
    );
    const { out: other } = await cli(["show", made.judged], {
      home: made.home,
    });
    expect(other).toContain("claude-code/claude-opus-5-6, effort");
  });

  it("the numbers split a task by the corrected model of its last stage turn", async () => {
    const models = () =>
      reading((store) => {
        const index = new NumbersIndex(store);
        index.refresh();
        return [made.work, made.judged].map((id) => index.tasks.get(id)?.model);
      });
    expect(models()).toEqual(["opus", "claude-opus-5-6"]);
    await correct(ALL, "--add");
    expect(models()).toEqual(["claude-opus-5", "claude-opus-5-6"]);
  });

  it("a correction adds no time to its task", async () => {
    const wall = () =>
      reading((store) => taskTimes(store.events(made.work), []).task.wallMs);
    const before = wall();
    await correct(ALL, "--add");
    expect(wall()).toBe(before);
  });
});
