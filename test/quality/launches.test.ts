/**
 * How many programs the runtime starts for one task, pinned (docs/quality.md, "Launches are
 * pinned"). The task is the small factory of `test/runtime/helpers.ts` on a fixture repository:
 * run to its gate, answered, run to its end, and shown. The number is a count, so a loaded
 * machine gives the same one. It may fall and not rise.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { countLaunches } from "../helpers/count-spawns.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();
const PIN = new URL("../../quality/pins/launches.json", import.meta.url);
const pinSchema = z.strictObject({ launches: z.number().int().nonnegative() });

/** The launches `src/` made, as `command (call sites)`; the test's own are left out. */
function fromSource(log: string): string[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([, , caller]) => caller === "src")
    .map(([, , , command = "", sites = ""]) => `${command}  (${sites})`);
}

it("one task through a blueprint starts no more programs than its pin", async () => {
  const home = temp("home");
  const factory = makeRepo(
    join(temp("factory"), "factory"),
    "git@github.com:acme-test/factory.git",
  );
  writeFactory(factory, {
    name: "counted-factory",
    repositories: [{ owner: "acme-test", name: "counted" }],
  });
  const repo = makeRepo(
    join(temp("repo"), "counted"),
    "git@github.com:acme-test/counted.git",
  );
  const opts = { home, cwd: repo, driverFactory: fakeDrivers().factory };
  const ofs = async (...args: string[]) => {
    const run = await cli(args, opts);
    expect([args[0], run.code, run.err]).toEqual([args[0], 0, ""]);
    return run.out;
  };
  await ofs("register", factory, "--checkout", `acme-test/counted=${repo}`);

  const log = join(temp("log"), "launches.tsv");
  countLaunches(log);
  const waiting = await ofs("run", "Add a change file");
  await ofs("answer", gateIdFrom(waiting), "approve");
  expect(await ofs("show", taskIdFrom(waiting))).toContain("completed");

  const found = fromSource(log);
  const { launches } = pinSchema.parse(JSON.parse(readFileSync(PIN, "utf8")));
  // A count of nothing would pass any pin: the task's own check is always a program.
  expect(found.length).toBeGreaterThan(0);
  expect(
    found.length,
    `src/ started ${found.length} programs for one task, over the pin of ${launches}:\n${found.join("\n")}`,
  ).toBeLessThanOrEqual(launches);
});
