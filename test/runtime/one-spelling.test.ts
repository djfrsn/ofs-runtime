// @module-tag data
/**
 * One thing has one name (docs/removed.md, "Second spellings"): the help of a command shows the
 * new name of an option and the old one does the same without a word; an old spelling of a role is
 * warned about and the same worker does the same work; a task from before reads as before.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registered, reviewRules } from "../review/helpers.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "./helpers.js";
import { atShipGate, payloads } from "./gate-note-helpers.js";
import { scratchHome, startKeyed } from "./ticket-helpers.js";

const temp = useTemp();

const CODEX = { adapter: "codex", model: "gpt-6.1-sol" };
const SONNET = { adapter: "claude-code", model: "sonnet" };

describe("the name of an option", () => {
  it.each([
    ["cancel", ["--note"], ["--reason"]],
    ["reopen", ["--note"], ["--reason"]],
    ["mark", ["--note"], ["--reason"]],
    ["improve dismiss", ["--note"], ["--reason"]],
    ["bench accept", ["--note"], ["--reason"]],
    ["bench leave-out", ["--note"], ["--reason"]],
    ["gate note", ["--note"], ["--text"]],
    ["clean", ["--all"], ["--finished"]],
    [
      "bench reviewers",
      ["--configuration", "--trials"],
      ["--config", "--repeat"],
    ],
  ])("ofs %s --help shows %s and not %s", async (command, now, old) => {
    const { out } = await cli([...command.split(" "), "--help"], {
      home: temp("home"),
    });
    const shown = [...out.matchAll(/^ +(--[a-z-]+)/gm)].map(([, name]) => name);
    expect(shown).toEqual(expect.arrayContaining(now));
    for (const name of old) expect(shown).not.toContain(name);
  });

  it("ofs cancel records the same words under both names", async () => {
    const s = await scratchHome(temp, "cancel");
    const cancelled = async (name: string) => {
      const id = await startKeyed(s, "make a change");
      const run = await s.run(["cancel", id, name, "not needed"]);
      expect([run.code, run.err]).toEqual([0, ""]);
      const shown = await s.run(["show", id]);
      return shown.out.split("\n").find((line) => line.includes("status:"));
    };
    const now = await cancelled("--note");
    expect(now).toBe("  status: cancelled (not needed)");
    expect(await cancelled("--reason")).toBe(now);
  });

  it("ofs gate note writes the same note under both names, and the later one counts", async () => {
    const g = await atShipGate(temp, "names");
    const noted = async (...words: string[]) => {
      const run = await g.run(["gate", "note", g.gateId, ...words]);
      expect([run.code, run.err]).toEqual([0, ""]);
      return (await payloads(g, "gate.noted")).at(-1)?.["text"];
    };
    expect(await noted("--note", "looking")).toBe("looking");
    expect(await noted("--text", "looking on")).toBe("looking on");
    expect(await noted("--note", "one", "--text", "two")).toBe("two");
  });

  it("ofs clean takes --finished as --all", async () => {
    const home = temp("home");
    for (const name of ["--all", "--finished"])
      expect(await cli(["clean", name], { home })).toMatchObject({
        code: 0,
        out: "nothing to clean\n",
        err: "",
      });
  });
});

/** A registered factory with this role for the implementer, on a machine with this key for it. */
const machineWith = (key: string, implementerRole: string) =>
  registered(
    temp,
    { foreman: SONNET, reviewer: SONNET, [key]: CODEX },
    { foremanRole: "foreman", implementerRole },
  );

type Machine = Awaited<ReturnType<typeof machineWith>>;

const oldIn = (text: string) =>
  text.split("\n").filter((line) => /old spelling|one version/.test(line));

/** What `ofs validate` and `ofs doctor` say of old spellings. */
async function warnings({ home, factory }: Machine) {
  const validated = await cli(["validate", factory], { home });
  const doctor = await cli(["doctor", "--offline"], { home });
  expect(validated.code, validated.out).toBe(0);
  return { validate: oldIn(validated.out), doctor: oldIn(doctor.out) };
}

/** Runs a task to its end: its id, and the agent that made the change. */
async function runTask({ home, repo }: Machine, ...options: string[]) {
  const drivers = fakeDrivers(reviewRules());
  const run = await cli(["run", "Add a greet function.", ...options], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  expect(run.code, run.err).toBe(0);
  const made = drivers.calls().find((c) => c.meta.stage === "implement");
  return { id: taskIdFrom(run.out), harness: made?.worker.harness };
}

describe("the role of the one who makes the change", () => {
  it("has no warning under its one name", async () => {
    const at = await machineWith("implementer", "implementer");
    expect(await warnings(at)).toEqual({ validate: [], doctor: [] });
  });

  it("is warned about under its older name, by validate and doctor, and the same agent does the work", async () => {
    const at = await machineWith("worker", "worker");
    const { validate, doctor } = await warnings(at);
    for (const said of [validate, doctor]) {
      expect(said).toHaveLength(2);
      expect(said.join("\n")).toContain("write only `x-role: implementer`");
      expect(said.join("\n")).toContain("write roles.implementer in its place");
    }
    const { harness } = await runTask(at);
    const now = await runTask(await machineWith("implementer", "implementer"));
    expect(harness).toMatchObject({ type: CODEX.adapter, model: CODEX.model });
    expect(now.harness).toEqual(harness);
  });

  it("in x-ofs.role is warned about with the x-role to write", async () => {
    const at = await machineWith("implementer", "implementer");
    const file = join(at.factory, "workers/implementer/worker.md");
    const text = readFileSync(file, "utf8");
    writeFileSync(
      file,
      text.replace("x-role: implementer", "x-ofs:\n  role: worker"),
    );
    const { validate, doctor } = await warnings(at);
    for (const said of [validate, doctor]) {
      expect(said).toHaveLength(1);
      expect(said[0]).toContain("`x-ofs.role` of worker implementer");
      expect(said[0]).toContain("write only `x-role: implementer`");
    }
    expect((await runTask(at)).harness).toMatchObject({ type: CODEX.adapter });
  });

  it("a config with both keys is told to remove the older one", async () => {
    const at = await machineWith("implementer", "implementer");
    const file = join(at.home, "config.yaml");
    const text = readFileSync(file, "utf8");
    writeFileSync(
      file,
      text.replace(
        "roles:\n",
        `roles:\n  worker: { adapter: ${CODEX.adapter}, model: ${CODEX.model} }\n`,
      ),
    );
    const { validate, doctor } = await warnings(at);
    for (const said of [validate, doctor]) {
      expect(said).toHaveLength(1);
      expect(said[0]).toContain("remove it: roles.implementer says the same");
    }
  });
});

/** `ofs show` without its lines on the factory's files, which do change here. */
const withoutFactory = (text: string) =>
  text.split("\n").filter((line) => !line.includes("factory"));

describe("a finished task from before the names changed", () => {
  it("reads as before once the factory and the machine have the new ones", async () => {
    const at = await machineWith("worker", "worker");
    // The log has the effort under the old name, `worker` (396).
    const { id } = await runTask(at, "--effort", "high");
    const read = async () => {
      const [log, verified] = [
        await cli(["log", id], { home: at.home }),
        await cli(["verify", id], { home: at.home }),
      ];
      expect([log.code, verified.code]).toEqual([0, 0]);
      const show = await cli(["show", id], { home: at.home });
      return { log: log.out, show: withoutFactory(show.out) };
    };
    const before = await read();
    expect(before.log).toContain("worker implementer");
    expect(before.show.join("\n")).toContain("effort: implementer=high");

    for (const [file, old, now] of [
      [join(at.home, "config.yaml"), "  worker:\n", "  implementer:\n"],
      [
        join(at.factory, "workers/implementer/worker.md"),
        "x-role: worker",
        "x-role: implementer",
      ],
    ] as const) {
      const text = readFileSync(file, "utf8");
      expect(text).toContain(old);
      writeFileSync(file, text.replace(old, now));
    }
    expect(await warnings(at)).toEqual({ validate: [], doctor: [] });
    expect(await read()).toEqual(before);
  });
});
