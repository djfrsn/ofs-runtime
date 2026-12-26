// @module-tag ordinary
/** `ofs start --serve`, as it is started: its runner and its control room are both looked at (AC1). */
import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { readControlRoomState } from "../../src/runtime/control-room-state.js";
import { recordedMemory } from "../../src/telemetry/memory-read.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { gone } from "../helpers/pid-file.js";
import {
  cli,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const { entry: main } = useBuiltCli("quick");
const temp = useTemp("file");

/** How long a process may take to start or to end on a busy machine. */
const PROCESS_MS = 20_000;

/** Runs `ofs start --serve` while `use` looks at it, and waits until both processes are gone. */
async function whileServed(
  flags: string[],
  use: (at: {
    home: string;
    runner: number;
    room: () => number | undefined;
  }) => Promise<void>,
): Promise<string> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" });
  const factory = { name: "sample", repositories: [] };
  await registerFactory(writeFactory(temp("factory"), factory), { env });
  const args = [main(), "start", "--serve", "--port", "0", ...flags];
  const runner = spawn(process.execPath, args, { env, stdio: "ignore" });
  const closed = new Promise((done) => {
    runner.on("close", done);
  });
  const room = () => readControlRoomState(env)?.pid;
  let child: number | undefined;
  try {
    await vi.waitFor(() => expect(room()).toBeDefined(), {
      timeout: PROCESS_MS,
      interval: 20,
    });
    child = room();
    await use({ home, runner: present(runner.pid, "the runner"), room });
    runner.kill("SIGTERM");
    await closed;
  } finally {
    runner.kill("SIGKILL");
    // On Windows a signal ends the runner at once, and its control room a moment later by itself.
    if (child !== undefined) expect(await gone(child, PROCESS_MS)).toBe(true);
  }
  return home;
}

const running = (home: string) =>
  recordedMemory(home, Date.now())
    .processes.filter((one) => one.running)
    .map(({ kind }) => kind)
    .toSorted();

const sampled = (home: string, kinds: string[]) =>
  vi.waitFor(() => expect(running(home)).toEqual(kinds), {
    timeout: PROCESS_MS,
    interval: 20,
  });

const memoryOf = async (home: string): Promise<string> => {
  const { out, err } = await cli(["trace", "--memory"], { home });
  expect(err).toBe("");
  return out;
};

describe("the processes of the runtime", () => {
  it("are listed each with its memory now and its highest, and as ended once they are", async () => {
    const home = await whileServed([], async (at) => {
      await sampled(at.home, ["control-room", "runner"]);
      const out = await memoryOf(at.home);
      const line = String.raw`\(.+\): now [\d.]+ MB \(heap [\d.]+ MB\), highest [\d.]+ MB at 2.+Z`;
      expect(out).toMatch(new RegExp(`  runner ${at.runner} ${line}`));
      expect(out).toMatch(new RegExp(`  control room ${at.room()} ${line}`));
      expect(out).not.toMatch(/missing|not recorded/);
    });
    expect(running(home)).toEqual([]);
    const ended = (await memoryOf(home)).match(/: ended, last at /g);
    expect(ended).toHaveLength(2);
  });

  it("are the runner alone when the control room only reads, which is said", async () => {
    const home = await whileServed(["--read-only"], async (at) => {
      await sampled(at.home, ["runner"]);
      expect(await memoryOf(at.home)).toContain(
        `  control room ${at.room()}: not recorded, it only reads\n`,
      );
    });
    // Not when it ended either.
    const { processes } = recordedMemory(home, Date.now());
    expect(processes.map(({ kind }) => kind)).toEqual(["runner"]);
    expect(await memoryOf(home)).toContain(
      "a control room of ofs ui --read-only is not recorded",
    );
  });
});
