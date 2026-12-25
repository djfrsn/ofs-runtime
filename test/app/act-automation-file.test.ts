/**
 * Writing an automation's file from the control room (docs/ui/automations.md): the switch of an
 * automation, and a new self-improvement loop from the fields of its form. The clock of a runner
 * is fixed and moved by hand; no test sleeps, and no agent is a real one.
 */
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTOMATION_CREATE_PATH,
  AUTOMATION_SWITCH_PATH,
  AutomationCreated,
  AutomationSwitched,
  type LoopDraft,
  loopFile,
} from "../../src/app/act-automation-file.js";
import { validateFactory } from "../../src/load/index.js";
import { readAutomations } from "../../src/load/poll.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { withEnabled } from "../../src/runtime/automation-file.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { AGENT, declare, refusal, room, type Sent } from "./act-helpers.js";

const temp = useTemp("file");
const NAME = "loop-factory";
const MINUTE = 60_000;

const LOOP: LoopDraft = {
  name: "Failed checks",
  watch: {
    kind: "problems",
    problems: "check-failed",
    at: "implement",
    min: 3,
    tasks: 2,
    days: 14,
  },
  schedule: {
    repeat: "day",
    time: "06:00",
    zone: "Europe/London",
    offsetMinutes: 0,
  },
  tell: 'Find the cause.\n\n--- "Fix" it: the root, not the sign.',
  maxOpen: 1,
  on: false,
};

/** Every five minutes it lists one item, and notes that it ran. */
const LIST = `import { appendFileSync } from "node:fs";
appendFileSync(new URL("polled.txt", import.meta.url), "x");
`;
const POLL = `---
# The inbox of the shop.
displayName: Inbox
enabled: true   # on since March
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/5 * * * *"
x-ofs:
  poll:
    run: node list.mjs
---
Work on an item.
`;

async function home(files: Record<string, string> = {}) {
  const dir = temp("home");
  const factory = writeFactory(temp("factory"), {
    name: NAME,
    repositories: [],
  });
  const all = { "list.mjs": LIST, "automations/inbox/automation.md": POLL };
  for (const [path, text] of Object.entries({ ...all, ...files })) {
    mkdirSync(dirname(join(factory, path)), { recursive: true });
    writeFileSync(join(factory, path), text);
  }
  await registerFactory(factory, { env: personEnv({ OFS_HOME: dir }) });
  const at = (name: string) =>
    join(factory, "automations", name, "automation.md");
  return {
    home: dir,
    factory,
    at,
    text: (name: string) => readFileSync(at(name), "utf8"),
    folders: () => readdirSync(join(factory, "automations")).toSorted(),
    record: () => {
      const file = join(dir, "setting-changes.jsonl");
      return existsSync(file)
        ? readFileSync(file, "utf8")
            .trim()
            .split("\n")
            .map((line): { state: string; to: string } => JSON.parse(line))
        : [];
    },
  };
}

const create = (loop: Partial<LoopDraft> = {}) => ({
  factory: NAME,
  loop: { ...LOOP, ...loop },
});
const flip = (automation: string, on: boolean) => ({
  factory: NAME,
  automation,
  on,
});
const created = (sent: Sent) => {
  expect(sent.status, sent.body).toBe(200);
  return AutomationCreated.parse(JSON.parse(sent.body));
};
const switched = (sent: Sent) => {
  expect(sent.status, sent.body).toBe(200);
  return AutomationSwitched.parse(JSON.parse(sent.body)).changed;
};
const problems = (sent: Sent) => {
  const said = created(sent);
  return said.written ? [] : said.problems;
};

describe("a new loop", () => {
  it("is written as the page shows it, valid and off, and is recorded (AC1)", async () => {
    const h = await home();
    const r = await room(h.home);
    expect(created(await r.act(AUTOMATION_CREATE_PATH, create()))).toEqual({
      written: true,
      automation: "failed-checks",
      path: "automations/failed-checks/automation.md",
    });
    expect(h.text("failed-checks")).toBe(loopFile(LOOP).text);
    const { effective, diagnostics } = await validateFactory(h.factory);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const { polls } = readAutomations(
      present(effective, "the factory").loaded.automations,
    );
    expect(polls.find((p) => p.automation === "failed-checks")).toMatchObject({
      enabled: false,
      loop: "self-improvement",
      schedule: ["0 6 * * *"],
      watch: { problems: "check-failed", at: "implement", min: 3 },
      maxOpen: 1,
      text: LOOP.tell,
    });
    // Nothing of the way there is left, and the record says who made it.
    expect(h.folders()).toEqual(["failed-checks", "inbox"]);
    expect(h.record()).toMatchObject([
      { state: "asked", setting: "automation", from: "none", to: "off" },
      {
        state: "done",
        automation: "failed-checks",
        actor: { kind: "person", name: "sam", via: "control-room" },
      },
    ]);
  });

  it("is on when the person turned it on, with a command, a stage and nothing to tell", async () => {
    const h = await home();
    const r = await room(h.home);
    const loop = {
      watch: { kind: "command", run: 'node list.mjs "a b"' },
      stage: "implement",
      tell: "",
      on: true,
    } as const;
    created(await r.act(AUTOMATION_CREATE_PATH, create(loop)));
    const { effective } = await validateFactory(h.factory);
    const { polls } = readAutomations(
      present(effective, "the factory").loaded.automations,
    );
    expect(polls.find((p) => p.automation === "failed-checks")).toMatchObject({
      enabled: true,
      run: 'node list.mjs "a b"',
      stage: "implement",
      text: "",
    });
  });

  it("is not written with a wrong value, which is said at its field (AC3)", async () => {
    const h = await home();
    const r = await room(h.home);
    const { watch } = LOOP;
    if (watch.kind !== "problems") throw new Error("not a watch of problems");
    const limits = { min: 3, tasks: 2, days: 14 };
    for (const [loop, field, says] of [
      [{ watch: { ...watch, problems: "slow" } }, "problems", /no problem is/],
      [{ watch: { ...watch, at: "nowhere" } }, "at", /no blueprint stage/],
      [
        { watch: { kind: "grades", grades: "taste", ...limits } },
        "grades",
        /no scorer directory/,
      ],
      [{ stage: "nowhere" }, "stage", /no blueprint stage/],
    ] as const)
      expect(
        problems(await r.act(AUTOMATION_CREATE_PATH, create(loop))),
      ).toEqual([{ field, message: expect.stringMatching(says) }]);
    // What the form refuses by itself, the server refuses too.
    for (const loop of [
      { name: "" },
      { name: "???" },
      { maxOpen: 0 },
      { schedule: { ...LOOP.schedule, time: "25:00" } },
      { schedule: { ...LOOP.schedule, zone: "UTC\nenabled: true" } },
    ])
      expect((await r.act(AUTOMATION_CREATE_PATH, create(loop))).status).toBe(
        400,
      );
    expect(h.folders()).toEqual(["inbox"]);
    expect(h.record()).toEqual([]);
  });

  it("may not start past the gate that guards a delivery, though the file would validate", async () => {
    const h = await home();
    // The last stage of the factory's file delivers, after the gate of the one before it.
    appendFileSync(
      join(h.factory, "factory.yaml"),
      "      x-ofs:\n        deliver: { base: main }\n",
    );
    const r = await room(h.home);
    expect(
      problems(
        await r.act(AUTOMATION_CREATE_PATH, create({ stage: "report" })),
      ),
    ).toEqual([{ field: "stage", message: expect.stringMatching(/report/) }]);
    expect(h.folders()).toEqual(["inbox"]);
    expect(
      created(
        await r.act(AUTOMATION_CREATE_PATH, create({ stage: "implement" })),
      ),
    ).toMatchObject({ written: true });
  });
});

describe("a new loop beside what the factory has", () => {
  it("does not write over an automation, by its folder or by its name (AC4)", async () => {
    const h = await home({
      "automations/taken/automation.md": POLL.replace("Inbox", "Night watch"),
    });
    const r = await room(h.home);
    for (const [name, says] of [
      ["Taken", /automations\/taken already/],
      ["night WATCH", /automations\/taken is shown under this name/],
      ["inbox", /automations\/inbox already/],
    ] as const)
      expect(
        problems(await r.act(AUTOMATION_CREATE_PATH, create({ name }))),
      ).toEqual([{ field: "name", message: expect.stringMatching(says) }]);
    expect(h.folders()).toEqual(["inbox", "taken"]);
    expect(h.text("inbox")).toBe(POLL);
    // Sent twice, the second finds the first.
    created(await r.act(AUTOMATION_CREATE_PATH, create()));
    expect(
      problems(await r.act(AUTOMATION_CREATE_PATH, create({ tell: "Other" }))),
    ).toMatchObject([{ field: "name" }]);
    expect(h.text("failed-checks")).toBe(loopFile(LOOP).text);
  });

  it("is added to a factory whose shared components are in a folder beside it", async () => {
    const examples = join(process.cwd(), "examples");
    const beside = temp("beside");
    const dir = temp("beside-home");
    const factory = join(beside, "extends-factory");
    // Its `x-ofs.sources` names `../components`.
    for (const folder of ["extends-factory", "components"])
      cpSync(join(examples, folder), join(beside, folder), { recursive: true });
    await registerFactory(factory, { env: personEnv({ OFS_HOME: dir }) });
    const r = await room(dir);
    const { watch } = LOOP;
    const send = (at: string) =>
      r.act(AUTOMATION_CREATE_PATH, {
        factory: "extends-sample",
        loop: { ...LOOP, watch: { ...watch, at } },
      });
    // The one error is the loop's own, and none is said of the factory.
    expect(problems(await send("nowhere"))).toEqual([
      { field: "at", message: expect.stringMatching(/no blueprint stage/) },
    ]);
    expect(created(await send("intake"))).toMatchObject({ written: true });
    expect((await validateFactory(factory)).effective).toBeDefined();
    // Without the folder the factory does not validate, and that is what is said.
    rmSync(join(beside, "components"), { recursive: true });
    expect(problems(await send("intake"))).toMatchObject([{ field: "name" }]);
    expect(
      problems(
        await r.act(AUTOMATION_CREATE_PATH, {
          factory: "extends-sample",
          loop: { ...LOOP, name: "Other", watch: { ...watch, at: "intake" } },
        }),
      )[0]?.message,
    ).toContain("does not validate without this file");
  });

  it("is not added to a factory with errors of its own, which are not said of a field", async () => {
    const h = await home();
    mkdirSync(dirname(h.at("broken")));
    writeFileSync(h.at("broken"), "---\nstage: nowhere\n---\n");
    const r = await room(h.home);
    const [said, ...rest] = problems(
      await r.act(AUTOMATION_CREATE_PATH, create()),
    );
    expect(said?.field).toBeUndefined();
    expect(said?.message).toContain("does not validate without this file");
    expect(rest).toEqual([]);
    expect(h.folders()).toEqual(["broken", "inbox"]);
  });
});

describe("the switch of an automation", () => {
  it("changes the one word in the file, and a second time nothing", async () => {
    const h = await home();
    const r = await room(h.home);
    const off = flip("inbox", false);
    expect(switched(await r.act(AUTOMATION_SWITCH_PATH, off))).toBe(true);
    expect(h.text("inbox")).toBe(
      POLL.replace("enabled: true ", "enabled: false "),
    );
    expect(switched(await r.act(AUTOMATION_SWITCH_PATH, off))).toBe(false);
    const on = flip("inbox", true);
    expect(switched(await r.act(AUTOMATION_SWITCH_PATH, on))).toBe(true);
    expect(h.text("inbox")).toBe(POLL);
    expect(readdirSync(dirname(h.at("inbox")))).toEqual(["automation.md"]);
    expect(h.record().map(({ state, to }) => [state, to])).toEqual([
      ["asked", "off"],
      ["done", "off"],
      ["asked", "on"],
      ["done", "on"],
    ]);
  });

  it("runs one that is switched on from its next time, and stops one that is switched off (AC5)", async () => {
    const h = await home();
    const r = await room(h.home);
    let now = Date.parse("2026-03-04T10:00:30Z");
    /** A runner that is started `minutes` later, does what is due, and ends. */
    const runner = async (minutes: number) => {
      now += minutes * MINUTE;
      const ran = await cli(["start", "--drain"], {
        home: h.home,
        driverFactory: fakeDrivers().factory,
        runtime: { now: () => now, pollMs: 1 },
      });
      expect(ran.code, ran.out + ran.err).toBe(0);
      const polled = join(h.factory, "polled.txt");
      return existsSync(polled) ? readFileSync(polled, "utf8").length : 0;
    };
    expect(await runner(0)).toBe(0);
    expect(await runner(5)).toBe(1);
    switched(await r.act(AUTOMATION_SWITCH_PATH, flip("inbox", false)));
    expect(await runner(5)).toBe(1);
    // Two hours later: no time that passed while it was off is made up.
    now += 120 * MINUTE;
    switched(await r.act(AUTOMATION_SWITCH_PATH, flip("inbox", true)));
    expect(await runner(0)).toBe(1);
    expect(await runner(5)).toBe(2);
  });

  it("says that a file is not there, or cannot be changed here, and leaves it", async () => {
    const odd = "---\n{ stage: implement }\n---\nOdd.\n";
    const h = await home();
    mkdirSync(dirname(h.at("odd")));
    writeFileSync(h.at("odd"), odd);
    const r = await room(h.home);
    for (const name of ["nope", "../automations/inbox", ".."]) {
      const sent = await r.act(AUTOMATION_SWITCH_PATH, flip(name, false));
      expect(sent.status, sent.body).toBe(404);
    }
    const sent = await r.act(AUTOMATION_SWITCH_PATH, flip("odd", false));
    expect(sent.status, sent.body).toBe(422);
    expect(refusal(sent)).toEqual({
      error:
        "automations/odd/automation.md is written in a way that cannot be changed here: set enabled: false in it yourself",
      command: `\${EDITOR:-vi} <the factory's folder>/automations/odd/automation.md`,
    });
    expect(h.text("odd")).toBe(odd);
  });
});

describe("who may, and where", () => {
  it("refuses a delegate, an agent and a room that only reads (AC6)", async () => {
    const h = await home();
    declare(h.home, { "foreman-bot": { accept: [] } });
    const sends = [
      [AUTOMATION_SWITCH_PATH, flip("inbox", false)],
      [AUTOMATION_CREATE_PATH, create()],
    ] as const;
    for (const who of [
      AGENT,
      { CLAUDECODE: "1", OFS_ACTOR: "" },
      { OFS_AGENT_SESSION: "1" },
    ]) {
      const r = await room(h.home, who);
      for (const [path, body] of sends) {
        const sent = await r.act(path, body);
        expect(sent.status, sent.body).toBe(403);
        expect(refusal(sent).error).not.toBe("");
      }
    }
    const reader = await room(h.home, undefined, { readOnly: true });
    for (const [path, body] of sends)
      expect((await reader.act(path, body)).status).toBeGreaterThanOrEqual(400);
    expect(h.text("inbox")).toBe(POLL);
    expect(h.folders()).toEqual(["inbox"]);
    expect(h.record()).toEqual([]);
  });

  it("refuses a factory that is read from a branch: a file in its folder would not run", async () => {
    const h = await home();
    updateConfig(personEnv({ OFS_HOME: h.home }), (config) => {
      for (const entry of config.factories) entry.source = { branch: "main" };
    });
    const r = await room(h.home);
    for (const [path, body] of [
      [AUTOMATION_SWITCH_PATH, flip("inbox", false)],
      [AUTOMATION_CREATE_PATH, create()],
    ] as const) {
      const sent = await r.act(path, body);
      expect(sent.status, sent.body).toBe(422);
      expect(refusal(sent)).toEqual({
        error: expect.stringContaining("is read from the branch main"),
        command: "ofs register <the factory's folder> --worktree",
      });
    }
    expect(h.folders()).toEqual(["inbox"]);
  });
});

describe("withEnabled", () => {
  it("adds the line where the file has none, and keeps every other character", () => {
    expect(withEnabled("---\nstage: a\n---\nText\n", false)).toBe(
      "---\nenabled: false\nstage: a\n---\nText\n",
    );
    expect(withEnabled("---\r\na: 1 # one\r\n---\r\nText\r\n", true)).toBe(
      "---\r\nenabled: true\r\na: 1 # one\r\n---\r\nText\r\n",
    );
    expect(withEnabled("---\n---\nenabled: true\n", false)).toBe(
      "---\nenabled: false\n---\nenabled: true\n",
    );
    expect(withEnabled('---\n"enabled" : true\n---\n', false)).toBe(
      '---\n"enabled" : false\n---\n',
    );
  });

  it("gives nothing for a form it cannot change", () => {
    for (const text of [
      "no frontmatter",
      "---\nopen: 1\n",
      "---\n{ a: 1 }\n---\n",
      "---\na: &on false\nenabled: *on\n---\n",
    ])
      expect(withEnabled(text, true)).toBeUndefined();
  });
});
