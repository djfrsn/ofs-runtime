/**
 * A task runs to its end on the factory files it started with (docs/execution.md, "The factory a
 * task runs under"): its graph, its closing steps, its commands and the scripts they run, while
 * the machine's config applies as it is. Every `ofs` call here opens its own runtime, as a
 * process that resumes a task does.
 */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryState } from "../../src/exec/factory-digest.js";
import { updateConfig } from "../../src/registry/config.js";
import { present, saysOf } from "./helpers.js";
import {
  atGate,
  machine,
  MIDDLE,
  NAME,
  NEW_STEP,
  OLD_STEP,
  stage,
  stages,
  types,
  written,
  yaml,
  type Machine,
} from "./own-files-helpers.js";

describe("a blueprint edited while a task waits", () => {
  it.each([
    ["a stage is taken out", yaml(NEW_STEP, "")],
    [
      "a stage is added",
      yaml(NEW_STEP, stage("middle", "extra") + stage("extra", "last")),
    ],
    [
      "the closing steps are gone",
      yaml(NEW_STEP, MIDDLE).replace(/ {2}x-ofs:[\s\S]*?(?= {2}start:)/, ""),
    ],
    ["the files do not validate", "name: [\n"],
  ])(
    "is not the task's when %s: it follows its own to the end",
    async (_what, edited) => {
      const m = await machine(yaml(OLD_STEP, MIDDLE));
      const { taskId, gateId } = await atGate(m);
      m.write("factory.yaml", edited);

      const answered = await m.run("answer", gateId, "ship");
      expect(answered.code, answered.err).toBe(0);
      expect(answered.out).toMatch(saysOf(taskId, "completed"));
      expect(stages(m)).toEqual(["work", "middle", "last"]);
      expect(written(m, taskId, "tidied")).toBe("old\n");
      expect(types(m, taskId).filter((t) => t.startsWith("factory."))).toEqual(
        [],
      );
      const verified = await m.run("verify", taskId);
      expect(verified.code, verified.out).toBe(0);
    },
  );

  it("is the blueprint of a task started after the edit", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    m.write("factory.yaml", yaml(NEW_STEP, ""));
    const { taskId, gateId } = await atGate(m);
    await m.run("answer", gateId, "ship");
    expect(stages(m)).toEqual(["work", "last"]);
    expect(written(m, taskId, "tidied")).toBe("new\n");
  });

  it("does not change the closing steps of a task that is cancelled", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    const { taskId } = await atGate(m);
    m.write("factory.yaml", yaml(NEW_STEP, MIDDLE));
    const cancelled = await m.run("cancel", taskId);
    expect(cancelled.code, cancelled.err).toBe(0);
    expect(written(m, taskId, "tidied")).toBe("old\n");
  });

  it("does not stop the open tasks of a runner that is started again", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    const tasks = [await atGate(m), await atGate(m)];
    for (const { gateId } of tasks)
      expect((await m.run("answer", gateId, "ship", "--no-run")).code).toBe(0);
    m.write("factory.yaml", yaml(NEW_STEP, ""));

    const drained = await m.run("start", "--drain");
    expect(drained.out).toContain("runner stopped: 2 runs, 0 with errors");
    for (const { taskId } of tasks) {
      expect(m.read((store) => store.getTask(taskId)?.status)).toBe(
        "completed",
      );
      expect(written(m, taskId, "tidied")).toBe("old\n");
    }
    expect(stages(m).filter((id) => id === "middle")).toHaveLength(2);
  });
});

const WITH_ROLE =
  "---\nworkerRole: foreman\nx-role: foreman\n---\nYou run the factory.\n";

describe("the machine's config", () => {
  it("applies to an open task from its next turn on, though its files are its own", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    const model = (name: string) =>
      updateConfig(m.env, (config) => {
        config.roles = { foreman: { adapter: "claude-code", model: name } };
      });
    model("first-model");
    m.write("workers/foreman/worker.md", WITH_ROLE);
    const { gateId } = await atGate(m);
    model("second-model");
    m.write("factory.yaml", yaml(NEW_STEP, ""));
    await m.run("answer", gateId, "ship");
    expect(m.turns()).toEqual([
      ["work", "first-model"],
      ["middle", "second-model"],
      ["last", "second-model"],
    ]);
  });
});

describe("files this machine cannot run", () => {
  it("set aside the tasks that started on them, not those on other files", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    const other = await atGate(m);
    m.write("workers/foreman/worker.md", WITH_ROLE);
    const role = await atGate(m);
    for (const { gateId } of [other, role])
      await m.run("answer", gateId, "ship", "--no-run");
    updateConfig(m.env, (config) => {
      config.roles = { foreman: { adapter: "nobody-has-it", model: "any" } };
    });
    const drained = await m.run("start", "--drain");
    const digest = present(
      m.read((store) => factoryState(store, role.taskId).digest),
      "the digest",
    );
    expect(drained.out).toContain(
      `, its tasks on files ${digest.slice(0, 12)}: `,
    );
    expect(m.read((s) => s.getTask(role.taskId)?.status)).not.toBe("completed");
    expect(m.read((s) => s.getTask(other.taskId)?.status)).toBe("completed");
  });
});

/** `middle` runs `scripts/say.sh`, which reads a file beside it; the closing step runs it too. */
const SCRIPTED = yaml('sh "FOLDER/scripts/say.sh" tidied', MIDDLE).replace(
  "      prompt: Do middle.\n      outputs: A note.\n",
  `      prompt: Do middle.\n      outputs: A note.\n      x-ofs: { run: { shell: sh, command: 'sh "FOLDER/scripts/say.sh" said' } }\n`,
);
const say = (word: string) =>
  `echo "${word} $(cat "$(dirname "$0")/word.txt")" >> "$1"\n`;

describe("a command that runs a script of the factory's folder", () => {
  async function withScript(): Promise<Machine> {
    const m = await machine(SCRIPTED);
    mkdirSync(join(m.dir, "scripts"));
    m.write("scripts/say.sh", say("old"));
    m.write("scripts/word.txt", "word");
    return m;
  }

  it("runs it, and the files beside it, as they were when the task started", async () => {
    const m = await withScript();
    const { taskId, gateId } = await atGate(m);
    m.write("scripts/say.sh", say("new"));
    m.write("scripts/word.txt", "text");

    // The edit of a script is a change of the factory's files like any other.
    expect((await m.run("show", taskId)).out).toContain(
      "older than the factory's present files",
    );
    const answered = await m.run("answer", gateId, "ship");
    expect(answered.code, answered.err).toBe(0);
    expect(written(m, taskId, "said")).toBe("old word\n");
    expect(written(m, taskId, "tidied")).toBe("old word\n");

    const later = await atGate(m);
    await m.run("answer", later.gateId, "ship");
    expect(written(m, later.taskId, "said")).toBe("new text\n");
  });

  it("writes the kept files again when one was lost, and cancels a task with them", async () => {
    const m = await withScript();
    const { taskId } = await atGate(m);
    m.write("scripts/say.sh", say("new"));
    const kept = m.read((store) => join(store.paths.dir, "factory-files"));
    const [folder] = readdirSync(kept);
    rmSync(join(kept, present(folder, "the kept folder"), "scripts/say.sh"));
    expect((await m.run("cancel", taskId)).code).toBe(0);
    expect(written(m, taskId, "tidied")).toBe("old word\n");
  });

  it("keeps no folder for a factory whose commands name none", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    await atGate(m);
    expect(m.read((store) => readdirSync(store.paths.dir))).not.toContain(
      "factory-files",
    );
  });

  it("is refused when the folder holds too many files to keep", async () => {
    const m = await withScript();
    mkdirSync(join(m.dir, "many"));
    for (let i = 0; i <= 2000; i += 1) m.write(`many/${i}.txt`, "");
    const refused = await m.run("run", "change it", "--factory", NAME);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      "keep the factory and its scripts in a folder of their own",
    );
  });
});
