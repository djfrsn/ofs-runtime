// @module-tag protection
/**
 * A control room that acts as a delegate (docs/ui.md, "Acting from the page"): what it may do with a
 * task is what `ofs <command> <task> --as <delegate>` may, by one rule. Each case of one table is
 * given to both, under the same config and for tasks in the same state, and the two are held
 * against each other: what is refused and in which words, and what an allowed one writes.
 */
import { describe, expect, it } from "vitest";
import {
  TASK_ACT_PATH,
  TASK_RIGHTS_PATH,
  TaskRights,
} from "../../src/app/act.js";
import type {
  DelegableCommand as AnyDelegable,
  DelegateMapping,
} from "../../src/registry/delegates.js";
import { taskNumbers } from "../../src/numbers/index.js";
import { logOf } from "../review/helpers.js";
import { cli } from "../runtime/helpers.js";
import { AGENT, declare, refusal, room, type Room } from "./act-helpers.js";
import { scratchTask, type Scratch } from "./act-task-helpers.js";

/** The commands for one task, which the page gives too: a mark is said of a commit. */
type DelegableCommand = Exclude<AnyDelegable, "mark">;

const BOT = "foreman-bot";
const COMMANDS = [
  "say",
  "cancel",
  "pause",
  "stop",
  "resume",
  "retry",
  "reopen",
  "resolve",
] as const;

interface Given {
  /** The state of the task that takes the command. */
  how: "gate" | "failed" | "paused";
  event: string;
  /** What the page sends beside the task, and what the command line gives after it. */
  body: Record<string, string>;
  args: string[];
  /** The numbers count it neither as a hand nor as a change of mind. */
  uncounted?: true;
}

const GIVEN = {
  say: {
    how: "gate",
    event: "message.sent",
    body: { text: "Keep the old flag." },
    args: ["Keep the old flag."],
  },
  cancel: {
    how: "gate",
    event: "task.cancelled",
    body: { reason: "superseded" },
    args: ["--reason", "superseded"],
  },
  pause: {
    how: "gate",
    event: "task.paused",
    body: { note: "for the night" },
    args: ["--note", "for the night"],
    uncounted: true,
  },
  stop: {
    how: "gate",
    event: "task.paused",
    body: { note: "wrong way" },
    args: ["--note", "wrong way"],
    uncounted: true,
  },
  resume: {
    how: "paused",
    event: "task.resumed",
    body: { note: "go on" },
    args: ["--note", "go on"],
    uncounted: true,
  },
  retry: {
    how: "failed",
    event: "task.retried",
    body: { note: "the network was down" },
    args: ["--note", "the network was down", "--no-run"],
  },
  reopen: {
    how: "failed",
    event: "task.reopened",
    body: { reason: "main is red since the merge" },
    args: ["--note", "main is red since the merge", "--no-run"],
  },
  resolve: {
    how: "failed",
    event: "task.resolved",
    body: { note: "merged by hand" },
    args: ["--note", "merged by hand"],
  },
} satisfies Record<DelegableCommand, Given>;

/** What the machine config may say of the delegate, and what is then missing for the command. */
const CASES: {
  config: string;
  delegates: (
    command: DelegableCommand,
    factory: string,
  ) => Record<string, DelegateMapping>;
  /** Undefined where the command is allowed. */
  missing?: (command: DelegableCommand, factory: string) => string;
}[] = [
  {
    config: "declares no such delegate",
    delegates: () => ({}),
    missing: () => `this machine declares no delegate "${BOT}"`,
  },
  {
    config: "gives it the other commands",
    delegates: (command, factory) => ({
      [BOT]: {
        commands: [
          { factory, commands: COMMANDS.filter((one) => one !== command) },
        ],
      },
    }),
    missing: (command, factory) =>
      `no rule of delegate "${BOT}" gives it ${command} in factory ${factory}`,
  },
  {
    config: "gives it the command for another factory",
    delegates: (command) => ({
      [BOT]: { commands: [{ factory: "other-factory", commands: [command] }] },
    }),
    missing: (command, factory) =>
      `no rule of delegate "${BOT}" gives it ${command} in factory ${factory}`,
  },
  {
    config: "lets it answer and accept there, and gives no command",
    delegates: (_, factory) => ({
      [BOT]: { gates: [{ factory, gate: "ship" }], accept: [{ factory }] },
    }),
    missing: (command, factory) =>
      `no rule of delegate "${BOT}" gives it ${command} in factory ${factory}`,
  },
  {
    config: "gives it the command",
    delegates: (command, factory) => ({
      [BOT]: { commands: [{ factory, commands: [command] }] },
    }),
  },
];

const fromPage = (r: Room, command: DelegableCommand, s: Scratch) =>
  r.act(`${TASK_ACT_PATH}/${command}`, {
    ...GIVEN[command].body,
    task: s.taskId,
  });

const fromTerminal = (command: DelegableCommand, s: Scratch) =>
  cli([command, s.taskId, ...GIVEN[command].args, "--as", BOT], {
    home: s.home,
    cwd: s.home,
    env: AGENT,
    interactive: false,
  });

const written = async (command: DelegableCommand, s: Scratch) =>
  (await logOf(s.home, s.taskId))
    .filter(({ type }) => type === GIVEN[command].event)
    .map(({ payload }) => payload);

const rightTo = async (r: Room, command: DelegableCommand, s: Scratch) => {
  const { body } = await r.get(`${TASK_RIGHTS_PATH}/${s.taskId}`);
  return TaskRights.parse(JSON.parse(body))[command];
};

/** What the numbers count of the task: the hands it needed, and what may be a change of mind. */
const countedOf = async (s: Scratch) => {
  const log = await logOf(s.home, s.taskId);
  // No kind is counted by its time.
  const events = log.map((event) => ({ ...event, time: "" }));
  const { handKinds, mindKinds } = taskNumbers(s.taskId, events);
  return { handKinds, mindKinds };
};

describe("a delegate at the page and the same delegate at the command line", () => {
  it.each(COMMANDS)(
    "%s: are refused in the same words, and write the same where it is allowed",
    async (command) => {
      const { how } = GIVEN[command];
      const page = await scratchTask(`same-${command}`, how);
      const terminal = await scratchTask(`same-${command}`, how);
      const r = await room(page.home, AGENT);
      for (const { config, delegates, missing } of CASES) {
        for (const s of [page, terminal])
          declare(s.home, delegates(command, s.factory));
        const right = await rightTo(r, command, page);
        const sent = await fromPage(r, command, page);
        const run = await fromTerminal(command, terminal);
        expect([config, sent.status, run.code]).toEqual(
          missing === undefined ? [config, 200, 0] : [config, 403, 2],
        );
        if (missing === undefined) {
          expect(right, config).toEqual({ may: true });
          continue;
        }
        const { error, command: copy } = refusal(sent);
        expect(error, config).toContain(missing(command, page.factory));
        expect(run.err, config).toContain(error);
        // The read says before the click what the route says after it.
        expect(right, config).toEqual({ may: false, reason: error });
        // A person can still run it; with --as it would be refused as well.
        expect(copy, config).toContain(`ofs ${command} ${page.taskId}`);
        expect(copy, config).not.toContain("--as");
        for (const s of [page, terminal])
          expect(await written(command, s), config).toEqual([]);
      }
      const [byPage, ...more] = await written(command, page);
      const [byTerminal] = await written(command, terminal);
      expect(more).toEqual([]);
      expect(byPage).toMatchObject({
        ...GIVEN[command].body,
        by: "delegate",
        delegate: BOT,
        rule: { factory: page.factory, commands: [command] },
        actor: { kind: "delegate", name: BOT, via: "control-room" },
        channel: "control-room",
        interactive: false,
      });
      // The rest is the command's own, but for the task it names.
      const own = JSON.stringify(byTerminal).replaceAll(
        terminal.taskId,
        page.taskId,
      );
      expect(byPage).toEqual({
        ...JSON.parse(own),
        channel: "control-room",
        actor: { kind: "delegate", name: BOT, via: "control-room" },
      });
      // It counts as one intervention at most, and as the same one.
      const counted = await countedOf(page);
      expect(counted).toEqual(await countedOf(terminal));
      expect(
        Object.values({ ...counted.handKinds, ...counted.mindKinds }),
      ).toEqual("uncounted" in GIVEN[command] ? [] : [1]);
    },
  );

  it("retry: a cancelled task is retried by the same right as a failed one, and without it is not", async () => {
    const page = await scratchTask("same-stopped", "cancelled");
    const terminal = await scratchTask("same-stopped", "cancelled");
    const r = await room(page.home, AGENT);
    const give = (commands: DelegableCommand[]) => {
      for (const { home, factory } of [page, terminal])
        declare(home, { [BOT]: { commands: [{ factory, commands }] } });
    };
    give(["say", "cancel", "resolve"]);
    const missing = `no rule of delegate "${BOT}" gives it retry in factory ${page.factory}`;
    const refused = await fromPage(r, "retry", page);
    expect(refused.status).toBe(403);
    expect(refusal(refused).error).toContain(missing);
    expect(await rightTo(r, "retry", page)).toEqual({
      may: false,
      reason: refusal(refused).error,
    });
    const run = await fromTerminal("retry", terminal);
    expect(run.code).toBe(2);
    expect(run.err).toContain(missing);
    for (const s of [page, terminal])
      expect(await written("retry", s)).toEqual([]);

    give(["retry"]);
    expect(await rightTo(r, "retry", page)).toEqual({ may: true });
    expect((await fromPage(r, "retry", page)).status).toBe(200);
    const allowed = await fromTerminal("retry", terminal);
    expect(allowed.code, allowed.err).toBe(0);
    for (const s of [page, terminal]) {
      expect(await written("retry", s)).toEqual([
        expect.objectContaining({
          delegate: BOT,
          note: "the network was down",
        }),
      ]);
      expect(await countedOf(s)).toEqual({
        handKinds: { retried: 1 },
        mindKinds: { cancelled: 1 },
      });
    }
  });

  it("a command that comes too late is refused with the delegate's own command, and nothing is written twice", async () => {
    const s = await scratchTask("same-late", "gate");
    declare(s.home, {
      [BOT]: {
        commands: [{ factory: s.factory, commands: ["cancel", "say"] }],
      },
    });
    const r = await room(s.home, AGENT);
    expect((await fromPage(r, "cancel", s)).status).toBe(200);
    const again = await fromPage(r, "cancel", s);
    expect(again.status).toBe(409);
    expect(refusal(again)).toEqual({
      error: `task ${s.taskId} is already cancelled`,
      command: `ofs cancel ${s.taskId} --as ${BOT} --note superseded`,
    });
    expect(await written("cancel", s)).toHaveLength(1);
    // What the refusal gives to copy is read as it is meant, words with a dash included.
    const late = await r.act(`${TASK_ACT_PATH}/say`, {
      task: s.taskId,
      text: "-q",
    });
    expect(refusal(late).command).toBe(`ofs say ${s.taskId} --as ${BOT} -- -q`);
  });
});
