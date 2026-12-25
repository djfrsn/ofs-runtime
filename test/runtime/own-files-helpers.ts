/** A factory with a gate, a middle stage and a closing step, whose files a test edits while a task waits. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "./helpers.js";

const temp = useTemp();
export const NAME = "own-files";

export const stage = (id: string, to: string): string => `    ${id}:
      worker: foreman
      prompt: Do ${id}.
      outputs: A note.
      to: ${to}
`;
export const MIDDLE = stage("middle", "last");
const LAST = stage("last", "end");

/** `work` with a gate a person answers, then `middle`, `last` and the end with one step. */
export const yaml = (finallyStep: string, middle: string): string =>
  `schemaVersion: "0.2.0"
name: ${NAME}
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  x-ofs:
    finally:
      - name: tidy
        shell: sh
        command: ${finallyStep}
  start:
    to: work
  stages:
    work:
      worker: foreman
      prompt: Do work.
      outputs: A note.
      gates:
        ship:
          prompt: Ship it?
          outputs: ship or rework
          x-ofs: { answers: [ship, rework] }
      to: ${middle === "" ? "last" : "middle"}
${middle}${LAST}`;

const done = (id: string): FakeRule => ({
  kind: "stage",
  stage: id,
  reply: reply.done({ summary: `${id} is done` }),
});

export interface Machine {
  home: string;
  dir: string;
  env: NodeJS.ProcessEnv;
  run: (...args: string[]) => Promise<CliRun>;
  write: (file: string, text: string) => void;
  /** The stages worked on, in order, and the model of each turn. */
  turns: () => [string | undefined, string][];
  read: <T>(look: (store: Store) => T) => T;
}

/** A factory of this text, in which `FOLDER` stands for the factory's folder. */
export async function machine(factoryYaml: string): Promise<Machine> {
  const home = temp("own-home");
  const dir = temp("own");
  mkdirSync(join(dir, "workers/foreman"), { recursive: true });
  const write: Machine["write"] = (file, text) =>
    writeFileSync(join(dir, file), text);
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write("factory.yaml", factoryYaml.replaceAll("FOLDER", dir));
  const env = personEnv({ OFS_HOME: home });
  const { factory: entry } = await registerFactory(dir, { env });
  const drivers = fakeDrivers(["work", "middle", "extra", "last"].map(done));
  return {
    home,
    dir,
    env,
    run: (...args) =>
      cli(args, { home, cwd: home, driverFactory: drivers.factory }),
    write,
    turns: () =>
      drivers
        .calls()
        .filter((call) => call.kind === "stage")
        .map((call) => [call.meta.stage, call.worker.harness.model]),
    read: (look) => {
      const store = Store.open({ name: entry.name, root: entry.path }, { env });
      try {
        return look(store);
      } finally {
        store.close();
      }
    },
  };
}

interface AtGate {
  taskId: string;
  gateId: string;
}

export async function atGate(m: Machine): Promise<AtGate> {
  const started = await m.run("run", "change it", "--factory", NAME);
  expect(started.code, started.out + started.err).toBe(0);
  return { taskId: taskIdFrom(started.out), gateId: gateIdFrom(started.out) };
}

export const stages = (m: Machine) => m.turns().map(([id]) => id);
export const types = (m: Machine, taskId: string): string[] =>
  m.read((store) => store.events(taskId).map((e) => e.type));
/** What the steps of a task wrote into a file of its workspace. */
export const written = (m: Machine, taskId: string, file: string): string =>
  m.read((store) =>
    readFileSync(join(taskWorkspacePath(store.paths, taskId), file), "utf8"),
  );
export const OLD_STEP = "echo old >> tidied";
export const NEW_STEP = "echo new >> tidied";
