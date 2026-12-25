/**
 * What an agent started ends when its runner is killed (479), on a real `ofs start`
 * of the built CLI whose agent is the mock ACP agent, held in the middle of a turn. The processes
 * are real because their end is what is tested.
 */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { startAgent } from "../../src/harness/agent-watch.js";
import { registerFactory } from "../../src/registry/registry.js";
import { fileWritten } from "../harness/fixtures/mock-until.js";
import { alive, mockAdapterSetting } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, personEnv, present, useTemp } from "./helpers.js";

const built = useBuiltCli("quick");
// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

/** Processes a test started or caused, killed whatever the tests did. */
const started: number[] = [];
afterAll(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone, as it should be
    }
  }
});

/** Asks every 20 ms until `holds`, for at most `ms`; whether it did. */
async function within(ms: number, holds: () => boolean): Promise<boolean> {
  const until = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 20));
  }
  return true;
}

/** The process ids in `file`, one a line; none while it is not there. */
const pidsIn = (file: string): number[] =>
  existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number)
    : [];

/** A process that is nobody's agent, in a group of its own. */
function stranger(): number {
  const child = spawn(
    process.execPath,
    ["-e", "setInterval(() => undefined, 1000)"],
    { stdio: "ignore", detached: true },
  );
  const pid = present(child.pid, "the pid");
  started.push(pid);
  return pid;
}

/** A runner in the middle of a turn whose agent has started a tree of processes. */
async function heldRunner(more: Record<string, string> = {}) {
  const home = temp("home");
  const files = realpathSync(temp("files"));
  const tree = join(files, "tree");
  const never = join(files, "never");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: {
        mock: mockAdapterSetting(temp("mock-state"), {
          MOCK_CHILD: `tree:${tree}`,
        }),
      },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
    }),
  );
  const factory = temp("factory");
  mkdirSync(join(factory, "workers", "foreman"), { recursive: true });
  writeFileSync(
    join(factory, "workers", "foreman", "worker.md"),
    "---\nworkerRole: foreman\nx-role: worker\n---\nYou run the factory.\n",
  );
  writeFileSync(
    join(factory, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name: "agent-children",
      repositories: [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "work" },
        stages: {
          work: {
            worker: "foreman",
            prompt: `Work.\n@until ${never}\n`,
            outputs: "Nothing.",
            to: "end",
          },
        },
      },
    }),
  );
  await registerFactory(factory, { env: personEnv({ OFS_HOME: home }) });
  // Named, so that the only agent is the task's: no model is asked for a title.
  const names = ["--name", "Held", "--factory", "agent-children"];
  const queued = await cli(["run", "held", "--detach", ...names], { home });
  expect(queued.code, queued.err).toBe(0);
  const runner = spawn(process.execPath, [built.entry(), "start"], {
    env: personEnv({
      OFS_HOME: home,
      OFS_HUMAN_NON_INTERACTIVE: "1",
      ...more,
    }),
    stdio: "ignore",
    detached: true,
  });
  const pid = present(runner.pid, "the pid");
  started.push(pid);
  await fileWritten(`${never}.asked`);
  expect(await within(10_000, () => pidsIn(tree).length === 4)).toBe(true);
  /** The agent, its two children and the child of one of them. */
  const agents = pidsIn(tree);
  started.push(...agents);
  return { pid, agents };
}

describe.skipIf(process.platform === "win32")(
  "what an agent started, when its runner is killed",
  BESIDE,
  () => {
    it.each([
      ["alone", 1],
      ["with its process group", -1],
    ])(
      "ends in its group and in a session of its own, and nothing else does: killed %s",
      async (_, sign) => {
        const other = stranger();
        const { pid, agents } = await heldRunner();
        expect(agents.every(alive)).toBe(true);
        process.kill(sign * pid, "SIGKILL");
        expect(await within(10_000, () => !agents.some(alive))).toBe(true);
        expect(alive(other)).toBe(true);
      },
    );

    it("ends in the agent's group where `ps` does not work", async () => {
      const bin = temp("bin");
      writeFileSync(join(bin, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const { pid, agents } = await heldRunner({
        PATH: [bin, process.env["PATH"]].join(delimiter),
      });
      const agent = present(agents[0], "the agent's pid");
      const groupGone = () => {
        try {
          process.kill(-agent, 0);
          return false;
        } catch {
          return true;
        }
      };
      expect(groupGone()).toBe(false);
      process.kill(pid, "SIGKILL");
      expect(await within(10_000, groupGone)).toBe(true);
    });
  },
);

describe.skipIf(process.platform === "win32")(
  "an agent under its watch",
  BESIDE,
  () => {
    const env = { PATH: process.env["PATH"] ?? "" };

    it("sees the end of its input when its starter gives it, though the watch holds the input too", async () => {
      const { child, cleared } = startAgent({
        command: process.execPath,
        args: ["-e", "process.stdin.resume().on('end', () => process.exit(7))"],
        env,
        cwd: temp("cwd"),
      });
      child.stdin.end();
      const code = await new Promise((done) => {
        child.once("exit", done);
      });
      expect(code).toBe(7);
      await cleared;
    });

    it("leaves nothing in its group when it exits by itself, while its starter lives", async () => {
      const file = join(temp("cwd"), "left");
      const stubborn = `process.on("SIGTERM", () => undefined); require("node:fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => undefined, 1000);`;
      const { cleared } = startAgent({
        command: process.execPath,
        args: [
          "-e",
          `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(stubborn)}], { stdio: "ignore" }).unref();
const look = setInterval(() => { if (require("node:fs").existsSync(${JSON.stringify(file)})) process.exit(0); }, 10);`,
        ],
        env,
        cwd: temp("cwd"),
      });
      await cleared;
      const left = present(pidsIn(file)[0], "the pid");
      started.push(left);
      expect(await within(1000, () => !alive(left))).toBe(true);
    });
  },
);
