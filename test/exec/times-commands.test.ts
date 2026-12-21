/**
 * The table of the agents' commands under the report of `ofs show <task> --times`: the grouping
 * by the whole command line, and the one line each is printed as — cut so that it fits a terminal,
 * whole with `--wide` and in `--json` (D-command-width-1).
 */
import { describe, expect, it } from "vitest";
import { renderTaskTimes } from "../../src/cli/actions/show-times.js";
import { displayWidth } from "../../src/cli/text-width.js";
import {
  commandTimes,
  type CommandTime,
} from "../../src/exec/command-times.js";
import { taskTimes } from "../../src/exec/times.js";
import { useTempHome } from "./helpers.js";
import { call, retimed, runTimesSample } from "./times-sample.js";

const ctx = useTempHome();

/** A command an agent wrote as a page of shell, with a line for each file it looks at. */
const PAGE = `set -euo pipefail
for file in $(git ls-files 'src/**/*.ts'); do
  npx vitest run --reporter dot "$file" || echo "the suite failed on $file"
done`;

/** `PAGE` as the report groups it: one line, its runs of blanks made one. */
const ONE_LINE = PAGE.replaceAll(/\s+/g, " ");

describe("a long command in the table of commands", () => {
  const commands = commandTimes([
    {
      kind: "stage",
      toolCalls: [call(PAGE, 0, 30), call(`${PAGE} --bail`, 0, 10)],
    },
  ]);

  it("keeps the whole command, with its blanks made one, and groups by it", () => {
    expect(commands).toHaveLength(2);
    expect(commands[0]?.command).toBe(ONE_LINE);
    // The two differ only after the cut, and they are two entries all the same.
    expect(commands[1]?.command).toBe(`${ONE_LINE} --bail`);
  });

  it("prints one line that fits, cut with a mark, and the whole command with the flag", async () => {
    const run = await runTimesSample(ctx.home);
    const times = { ...taskTimes(retimed(run.events), run.turns), commands };
    const lines = renderTaskTimes("t-long", times)
      .split("\n")
      .filter((line) => line.includes("set -euo"));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(80);
      expect(line).toContain("…");
    }
    // Both lines are cut to the same text; what tells them apart is in --json and with --wide.
    expect(lines[0]?.replace("30.0 s", "10.0 s")).toBe(lines[1]);
    expect(
      renderTaskTimes("t-long", times).includes("--wide or --json prints it"),
    ).toBe(true);
    const wide = renderTaskTimes("t-long", times, { wide: true });
    expect(wide).toContain(`    ${ONE_LINE}: 1 run, 30.0 s`);
    expect(wide).not.toContain("…");
  });

  it("fits the line whatever follows the command: many runs, a long time, and only some of them timed", async () => {
    const run = await runTimesSample(ctx.home);
    // The worst case of the text after the command: many runs, the longest duration, and a
    // count of the timed ones beside it.
    const many: CommandTime[] = [
      { command: ONE_LINE, runs: 2, timedRuns: 1, ms: 542_000 },
      { command: ONE_LINE, runs: 9999, timedRuns: 9998, ms: 86_340_000 },
      { command: ONE_LINE, runs: 7, timedRuns: 0, ms: 0 },
    ];
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: many,
    };
    const lines = renderTaskTimes("t-long", times)
      .split("\n")
      .filter((line) => line.includes("set -euo"));
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(80);
    expect(lines[0]).toContain("2 runs, 9 min 2 s of 1 timed run");
  });

  it("fits a terminal when the command is written in letters it draws two cells wide", async () => {
    const run = await runTimesSample(ctx.home);
    // 40 of these are 40 characters and 80 cells: a count of characters would print them whole.
    const command = `echo ${"一二三四五六七八九十".repeat(4)}`;
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [{ command, runs: 1, timedRuns: 1, ms: 1000 }],
    };
    const line = renderTaskTimes("t-wide", times)
      .split("\n")
      .find((l) => l.includes("echo 一"));
    expect(line).toBeDefined();
    expect(line).toContain("…");
    expect(displayWidth(line ?? "")).toBeLessThanOrEqual(80);
    // Whole with the flag, however many cells it takes.
    expect(renderTaskTimes("t-wide", times, { wide: true })).toContain(
      `    ${command}: 1 run, 1.0 s\n`,
    );
  });

  it("cuts between characters, not inside one", async () => {
    const run = await runTimesSample(ctx.home);
    // Every character outside the base plane is two UTF-16 code units; the cut keeps them whole.
    const command = `echo ${"🧪".repeat(60)}`;
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [{ command, runs: 1, timedRuns: 1, ms: 1000 }],
    };
    const line = renderTaskTimes("t-emoji", times)
      .split("\n")
      .find((l) => l.includes("echo 🧪"));
    expect(line).toBeDefined();
    expect(line).toContain("…");
    expect(line).not.toContain("�");
    // No half of a character is left: every unit of the cut text is part of a whole one.
    const cut = line?.slice(4, line.indexOf("…")) ?? "";
    expect([...cut].join("")).toBe(cut);
    expect(cut.codePointAt(cut.length - 2)).toBe("🧪".codePointAt(0));
  });
});

describe("the table of commands of a task that is running", () => {
  it("fits a terminal when the command is written in symbols it draws two cells wide", async () => {
    const run = await runTimesSample(ctx.home);
    // 50 check marks are 50 characters and 100 cells.
    const command = `echo ${"✅".repeat(50)}`;
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [{ command, runs: 1, timedRuns: 1, ms: 1000 }],
    };
    const line = renderTaskTimes("t-marks", times)
      .split("\n")
      .find((l) => l.includes("echo ✅"));
    expect(line).toBeDefined();
    expect(line).toContain("…");
    expect(displayWidth(line ?? "")).toBeLessThanOrEqual(80);
  });

  it("lists the commands the running turn has not ended, however many finished ones took longer", async () => {
    const run = await runTimesSample(ctx.home);
    // Eleven finished commands, each of them slower than the one that is still running.
    const finished: CommandTime[] = Array.from({ length: 11 }, (_, i) => ({
      command: `npm run step-${i}`,
      runs: 1,
      timedRuns: 1,
      ms: 600_000 - i,
    }));
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [
        ...finished,
        {
          command: "npx vitest run test",
          runs: 1,
          timedRuns: 0,
          runningRuns: 1,
          ms: 60_000,
        },
      ],
    };
    const text = renderTaskTimes("t-busy", times);
    // The ten slowest, then the one that is running, and a count of what is left out.
    expect(text).toContain(
      "    npx vitest run test: 1 run, 1 min 0 s, 1 still running\n",
    );
    expect(text).toContain("    (1 more: --json lists them all)\n");
    expect(text).not.toContain("npm run step-10:");
  });

  it("writes a control character of a command visibly instead of sending it to the terminal", async () => {
    const run = await runTimesSample(ctx.home);
    // A command an agent wrote, printed before anything ran it: the escape sequence would clear
    // the screen and colour the rest of the table if it were passed through.
    const esc = String.fromCharCode(27);
    const bell = String.fromCharCode(7);
    const command = `echo ${esc}[2J${esc}[1;31mgone${bell}`;
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [{ command, runs: 1, timedRuns: 1, ms: 1000 }],
    };
    const text = renderTaskTimes("t-escape", times);
    expect(text).toContain("    echo ^[[2J^[[1;31mgone^G: 1 run, 1.0 s\n");
    expect(text).not.toContain(esc);
    expect(text).not.toContain(bell);
    // `--wide` prints the command whole and still prints no control character.
    const wide = renderTaskTimes("t-escape", times, { wide: true });
    expect(wide).toContain("echo ^[[2J^[[1;31mgone^G");
    expect(wide).not.toContain(esc);
  });

  it("says the lines are cut only when one was, not when a command holds the mark itself", async () => {
    const run = await runTimesSample(ctx.home);
    const times = {
      ...taskTimes(retimed(run.events), run.turns),
      commands: [
        { command: 'echo "one … two"', runs: 1, timedRuns: 1, ms: 1000 },
      ],
    };
    const text = renderTaskTimes("t-mark", times);
    expect(text).toContain('    echo "one … two": 1 run, 1.0 s\n');
    expect(text).not.toContain("--wide or --json prints it whole");
  });
});

describe("commandTimes", () => {
  it("leaves out a judge's turns and tool calls that are not commands", () => {
    expect(
      commandTimes([
        { kind: "judge", toolCalls: [call("cat rubric.md", 0, 1)] },
        {
          kind: "stage",
          toolCalls: [{ kind: "edit", title: "edit a.ts", startedAt: "x" }],
        },
      ]),
    ).toEqual([]);
  });
});
