/**
 * `ofs stop` does not wait for the runtime's own pause (D-fast-processes-1). Both ends run here with
 * a pause of ten minutes: a runner that looked for the request that seldom, or a command that looked
 * that seldom whether the runner is gone, would not end within the time of a test.
 */
import { expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import { cli, personEnv, useTemp } from "./helpers.js";

const temp = useTemp();
const runtime = { pollMs: 600_000 };

it("ofs stop ends an idle runner whose pause between two looks for work is long", async () => {
  const home = temp("home");
  let out = "";
  let runner: Promise<number> | undefined;
  await new Promise<void>((started) => {
    const stdout = (text: string) => {
      out += text;
      if (out.includes("runner started")) started();
    };
    const env = personEnv({ OFS_HOME: home });
    runner = runCli(["start"], { stdout, stderr: stdout }, { env, runtime });
  });
  const stop = await cli(["stop"], { home, runtime });
  expect(stop.code, stop.err).toBe(0);
  expect(await runner, out).toBe(0);
  expect(out).toContain("runner stopped: 0 runs, 0 with errors");
});
