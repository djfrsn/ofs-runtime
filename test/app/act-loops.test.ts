/**
 * The loops of a new factory from the control room (docs/ui/improvement.md): switching one on, a
 * loop that has improvements proposed made from the fields of its form, and the switch of the
 * agents' complaints. The factory is the one a new one is copied from; the clock is moved by hand.
 */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTOMATION_CREATE_PATH,
  AUTOMATION_SWITCH_PATH,
  AutomationCreated,
  AutomationSwitched,
  COMPLAINTS_SWITCH_PATH,
  type LoopDraft,
} from "../../src/app/act-automation-file.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { withComplaints } from "../../src/runtime/automation-file.js";
import type { AutomationsResponse } from "../../src/ui/server/api/automations-types.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  present,
  useTemp,
} from "../runtime/helpers.js";
import { demoApp } from "../runtime/one-harness-kit.js";
import { json } from "../ui/helpers.js";
import { AGENT, declare, refusal, room, type Sent } from "./act-helpers.js";

const temp = useTemp("file");
const NAME = "sample-factory";
const MINUTE = 60_000;

async function newFactory() {
  const home = temp("home");
  const factory = join(temp("factory"), NAME);
  cpSync(join(process.cwd(), "examples", NAME), factory, { recursive: true });
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(factory, {
    env,
    checkouts: { "example/demo-app": demoApp() },
  });
  const read = (path: string) => readFileSync(join(factory, path), "utf8");
  let now = Date.parse("2026-03-04T05:50:30Z");
  return {
    home,
    env,
    factory,
    yaml: () => read("factory.yaml"),
    loop: (name: string) => read(`automations/${name}/automation.md`),
    /** A runner that is started `minutes` later, does what is due, and ends. */
    runner: async (minutes: number) => {
      now += minutes * MINUTE;
      const options = {
        home,
        driverFactory: fakeDrivers().factory,
        runtime: { now: () => now, pollMs: 1 },
      };
      const ran = await cli(["start", "--drain"], options);
      expect(ran.code, ran.out + ran.err).toBe(0);
      const polls = await cli(["triggers", "repeated-problems"], options);
      expect(polls.code, polls.out + polls.err).toBe(0);
      return polls.out;
    },
  };
}

const changed = (sent: Sent) => {
  expect(sent.status, sent.body).toBe(200);
  return AutomationSwitched.parse(JSON.parse(sent.body)).changed;
};
const flip = (on: boolean, automation = "repeated-problems") => ({
  factory: NAME,
  automation,
  on,
});
const complaints = (on: boolean) => ({ factory: NAME, on });

const LOOP: LoopDraft = {
  name: "Refused output",
  watch: { kind: "problems", problems: "any", min: 3, tasks: 2, days: 14 },
  schedule: { repeat: "day", time: "06:00", zone: "UTC", offsetMinutes: 0 },
  stage: "propose",
  tell: "",
  maxOpen: 1,
  on: false,
};
const create = (loop: Partial<LoopDraft> = {}) => ({
  factory: NAME,
  loop: { ...LOOP, ...loop },
});

describe("a loop of a new factory", () => {
  it("is off until a person switches it on, and runs at its next time (AC2, AC3)", async () => {
    const h = await newFactory();
    const before = h.loop("repeated-problems");
    expect(before).toContain("\nenabled: false\n");
    expect(await h.runner(0)).toContain("never");
    expect(await h.runner(24 * 60)).toContain("never");

    const r = await room(h.home);
    expect(changed(await r.act(AUTOMATION_SWITCH_PATH, flip(true)))).toBe(true);
    expect(h.loop("repeated-problems")).toBe(
      before.replace("enabled: false", "enabled: true"),
    );
    // Armed at 05:50, due at 06:00, and not made up for the days before.
    expect(await h.runner(0)).not.toContain("2026-03-05T06:");
    expect(await h.runner(15)).toContain("2026-03-05T06:05:30.000Z");
  });

  it("is made from the form, off, and proposes; a command's loop may not (AC5, AC6)", async () => {
    const h = await newFactory();
    const r = await room(h.home);
    const made = async (loop: Partial<LoopDraft> = {}) => {
      const sent = await r.act(AUTOMATION_CREATE_PATH, create(loop));
      expect(sent.status, sent.body).toBe(200);
      return AutomationCreated.parse(JSON.parse(sent.body));
    };
    expect(
      await made({ watch: { kind: "command", run: "node list.mjs" } }),
    ).toEqual({
      written: false,
      problems: [
        {
          field: "stage",
          message: expect.stringContaining("a loop with x-ofs.poll.watch"),
        },
      ],
    });
    expect(await made()).toMatchObject({ written: true });
    expect(h.loop("refused-output")).toContain("enabled: false\n");
    expect(h.loop("refused-output")).toContain('problems: "any"\n');
    // Listed by the routes the page reads, and off.
    const { id } = present(readConfig(h.env).factories[0], "the factory");
    const list = await json<AutomationsResponse>(
      r.port,
      `/api/factory/${id}/automations`,
    );
    expect(
      list.automations.map(({ name, enabled }) => `${name} ${enabled}`),
    ).toEqual([
      "failed-grades false",
      "refused-output false",
      "repeated-problems false",
    ]);
  });
});

describe("the switch of the agents' complaints", () => {
  it("writes the one setting of factory.yaml, and a second time nothing", async () => {
    const h = await newFactory();
    const before = h.yaml();
    const r = await room(h.home);
    expect(changed(await r.act(COMPLAINTS_SWITCH_PATH, complaints(true)))).toBe(
      false,
    );
    const off = complaints(false);
    expect(changed(await r.act(COMPLAINTS_SWITCH_PATH, off))).toBe(true);
    expect(h.yaml()).toBe(
      before.replace("\nx-ofs:\n", "\nx-ofs:\n  complaints: false\n"),
    );
    expect(changed(await r.act(COMPLAINTS_SWITCH_PATH, off))).toBe(false);
    expect(changed(await r.act(COMPLAINTS_SWITCH_PATH, complaints(true)))).toBe(
      true,
    );
    expect(h.yaml()).toContain("\nx-ofs:\n  complaints: true\n");
    const record = readFileSync(join(h.home, "setting-changes.jsonl"), "utf8");
    expect(
      record
        .trim()
        .split("\n")
        .map((line): { setting: string; state: string } => JSON.parse(line))
        .map(({ setting, state }) => `${setting} ${state}`),
    ).toEqual([
      "complaints asked",
      "complaints done",
      "complaints asked",
      "complaints done",
    ]);
  });

  it("says so where the file cannot be changed here, or is read from a branch", async () => {
    const h = await newFactory();
    const odd = h.yaml().replace(/\nx-ofs:\n(?: {2}.*\n)+/, "\nx-ofs: {}\n");
    writeFileSync(join(h.factory, "factory.yaml"), odd);
    const r = await room(h.home);
    const off = complaints(false);
    const sent = await r.act(COMPLAINTS_SWITCH_PATH, off);
    expect(sent.status, sent.body).toBe(422);
    expect(refusal(sent).error).toContain("set complaints: false under x-ofs");
    expect(h.yaml()).toBe(odd);
    updateConfig(h.env, (config) => {
      for (const entry of config.factories) entry.source = { branch: "main" };
    });
    expect(refusal(await r.act(COMPLAINTS_SWITCH_PATH, off)).error).toContain(
      "is read from the branch main",
    );
  });
});

it("refuses a delegate and an agent each of them, and writes nothing (AC4)", async () => {
  const h = await newFactory();
  const before = [h.yaml(), h.loop("repeated-problems")];
  declare(h.home, { "foreman-bot": { accept: [] } });
  for (const who of [AGENT, { CLAUDECODE: "1", OFS_ACTOR: "" }]) {
    const r = await room(h.home, who);
    for (const [path, body] of [
      [AUTOMATION_SWITCH_PATH, flip(true)],
      [COMPLAINTS_SWITCH_PATH, complaints(false)],
    ] as const) {
      const sent = await r.act(path, body);
      expect(sent.status, sent.body).toBe(403);
    }
  }
  expect([h.yaml(), h.loop("repeated-problems")]).toEqual(before);
});

describe("withComplaints", () => {
  it("changes the value, or adds the line, and keeps every other character", () => {
    expect(
      withComplaints("a: 1\nx-ofs: # ours\n  # why\n  b: 2\n", false),
    ).toBe("a: 1\nx-ofs: # ours\n  complaints: false\n  # why\n  b: 2\n");
    expect(withComplaints("x-ofs:\r\n    b: 2 # two\r\n", false)).toBe(
      "x-ofs:\r\n    complaints: false\r\n    b: 2 # two\r\n",
    );
    expect(withComplaints("x-ofs: { complaints: false } # off\n", true)).toBe(
      "x-ofs: { complaints: true } # off\n",
    );
    expect(withComplaints("a: 1", false)).toBe(
      "a: 1\nx-ofs:\n  complaints: false\n",
    );
  });

  it("gives nothing for a form it cannot change", () => {
    for (const text of [
      "",
      "- a\n",
      "{ a: 1 }\n",
      "x-ofs: { b: 1 }\n",
      "x-ofs:\n",
      "a: &on true\nx-ofs:\n  complaints: *on\n",
      "a: 1\n...\n",
      "a: [\n",
    ])
      expect(withComplaints(text, false), text).toBeUndefined();
  });
});
