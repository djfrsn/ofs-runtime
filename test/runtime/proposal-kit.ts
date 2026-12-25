/**
 * A factory whose folder is in the repository it works on, that delivers and has the stage that
 * proposes improvements (docs/improve.md), for the tests of proposals. Its log holds three failed
 * checks of two finished tasks, whose text must never leave the machine (`SECRET`).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect } from "vitest";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { EventOf, EventType, OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import type { ChangeProposal } from "../../src/improve/change-proposals.js";
import type { TurnRequest } from "../../src/model/types.js";
import {
  makeDeliveryRepos,
  mapRoles,
  passFakeGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import { createsPr, fakeGh, NO_OPEN_PR } from "../helpers/fake-gh.js";
import { present } from "./helpers.js";
import { loopFactory } from "./loop-kit.js";

/** The stage as docs/improve.md gives it to copy. */
const PROPOSE = readFileSync(
  new URL("../../examples/propose-factory/factory.yaml", import.meta.url),
  "utf8",
).split("starts a task at this stage.\n")[1];

/** Writes the files of a factory that delivers and proposes into `dir`. */
export function writeProposeFactory(dir: string, name = "proposes"): string {
  writeDeliverFactory(dir, { name, check: "node --version", maxAttempts: 2 });
  const file = join(dir, "factory.yaml");
  writeFileSync(
    file,
    `${readFileSync(file, "utf8")}${present(PROPOSE, "the stage of the example")}`,
  );
  return dir;
}

/** The ids of the problems a proposing agent was given, in the order of its prompt. */
export const casesIn = (prompt: string): string[] =>
  [...prompt.matchAll(/^- (e-\w+) \(task /gm)].map((match) => match[1] ?? "");

/** What a proposing agent returns, with all the cases it was given and `over` in place of parts. */
export const proposes =
  (over: Record<string, string | string[]> = {}) =>
  (turn: TurnRequest): FakeReply =>
    reply.done({
      kind: "factory",
      title: "Count the ledger before it is read",
      finding: "The count is read before anything wrote it.",
      cases: casesIn(turn.prompt),
      request: "Tell the implementer to write the count first.",
      ...over,
    });

type Temp = (name: string) => string;

function filesIn(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .map((path) => join(dir, path))
      .filter((path) => statSync(path).isFile())
      .map((path) => [
        `factory/${relative(dir, path).split(sep).join("/")}`,
        readFileSync(path, "utf8"),
      ]),
  );
}

const PR = "https://github.com/example/demo-app/pull/5";
const DELIVERS: FakeRule[] = [
  {
    kind: "stage",
    stage: "deliver",
    reply: reply.done({
      title: "Write the count first",
      summary: "The count was read before it was written.",
      approach: "Start at the prompt.",
      keyFunctions: [],
    }),
  },
  { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
];

export async function proposalFactory(
  temp: Temp,
  options: {
    rules: FakeRule[];
    /** Changes the factory's files before they are committed. */
    prepare?: (dir: string) => void;
    /** Automations of the factory, by name. */
    automations?: Record<string, string>;
    /** Commits more in the checkout, before anything reads it. */
    commit?: (checkout: string, remote: string) => void;
  },
) {
  const home = temp("home");
  const made = writeProposeFactory(join(temp("factory"), "proposes"));
  options.prepare?.(made);
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { "README.md": "# demo app\n", ...filesIn(made) },
  );
  options.commit?.(checkout, remote);
  mapRoles(home);
  const gh = fakeGh(temp("gh"), [NO_OPEN_PR, createsPr(PR)]);
  const kit = await loopFactory(temp, {
    home,
    made: { dir: join(checkout, "factory"), checkout, env: gh.env },
    automations: options.automations ?? {},
    rules: [...options.rules, ...DELIVERS],
  });
  passFakeGh(home, gh);
  await kit.failed(2);
  await kit.failed(1);
  const { command, read } = kit;

  const ok = async (...args: string[]) => {
    const r = await command(...args);
    expect(r.code, r.out + r.err).toBe(0);
    return r;
  };
  const eventsOf = <T extends EventType>(
    taskId: string,
    type: T,
  ): Array<EventOf<T>> => read((store) => store.eventsOf(taskId, [type]));
  const shown = async (id: string): Promise<ChangeProposal> =>
    JSON.parse((await ok("improve", "show", id, "--json")).out);
  return {
    ...kit,
    remote,
    checkout,
    gh,
    ok,
    eventsOf,
    shown,
    log: (taskId: string): OfsEvent[] =>
      read((store) => readTaskLog(store, taskId)),
    tasks: () => read((store) => store.listTasks()),
    /** Runs \`ofs improve\` and then the runner, until the proposing task waits or ends. */
    ask: async (): Promise<string> => {
      const { out } = await ok("improve", "--json");
      const { task }: { task: { id: string } } = JSON.parse(out);
      await ok("start", "--drain");
      return task.id;
    },
    gateOf: async (id: string) =>
      present((await shown(id)).gateId, "the gate of the proposal"),
  };
}
