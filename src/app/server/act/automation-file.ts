/**
 * Writes an automation's file for the page (docs/ui.md, "Acting from the page"): switches one on or
 * off, and adds a new self-improvement loop from the fields of its form; and switches the agents'
 * complaints, which stand among the loops, in factory.yaml. All are a person's acts
 * alone, change the factory's folder and commit nothing, and are recorded (`setting-changes.ts`).
 */
import type { Acts } from "../../act.js";
import {
  type AutomationCreateBody,
  type AutomationCreated,
  type AutomationSwitchBody,
  type AutomationSwitched,
  type ComplaintsSwitchBody,
  type LoopDraft,
  type LoopField,
  loopFile,
  type LoopProblem,
} from "../../act-automation-file.js";
import type { Diagnostic } from "../../../model/types.js";
import { RegistryError } from "../../../registry/registry.js";
import {
  AutomationFileError,
  type AutomationProblem,
  nameTaken,
  NoAutomationError,
  planComplaints,
  planCreate,
  planSwitch,
  ReadFromBranchError,
} from "../../../runtime/automation-file.js";
import { DraftError } from "../../../runtime/draft.js";
import { HumanOnlyError } from "../../../runtime/human.js";
import { openRuntime, type Runtime } from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";
import { PERSON_ONLY } from "./register.js";
import { recorded } from "./setting-changes.js";

/** What opens the file in a terminal: the person puts the factory's folder in its place. */
const openFile = (file: string) =>
  `\${EDITOR:-vi} <the factory's folder>/${shell([file])}`;
const openCommand = (automation: string) =>
  openFile(`automations/${automation}/automation.md`);

/** What has a factory read from its folder: only then does a file there change what runs. */
const FROM_FOLDER = "ofs register <the factory's folder> --worktree";

function statusOf(error: unknown): number | undefined {
  if (error instanceof HumanOnlyError) return 403;
  if (error instanceof RegistryError || error instanceof NoAutomationError)
    return 404;
  if (error instanceof AutomationFileError || error instanceof DraftError)
    return 422;
  return undefined;
}

function refusalOf(error: unknown, home: string, command: string): ActRefused {
  const status = statusOf(error);
  if (status === undefined || !(error instanceof Error))
    return new ActRefused(
      500,
      "the automation's file could not be written; the page shows it as it is now",
      command,
    );
  // The first line alone: the lines after it list every factory with its folder.
  const [said = ""] = pathless(error.message, home).split("\n", 1);
  return new ActRefused(
    status,
    said,
    error instanceof ReadFromBranchError ? FROM_FOLDER : command,
  );
}

/** Does it with a runtime over `env`, as the person `acts` is; refuses anyone else. */
async function asPerson<Done>(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { what, command }: { what: string; command: string },
  done: (runtime: Runtime, name: string) => Promise<Done>,
): Promise<Done> {
  if (acts.kind !== "person")
    throw new ActRefused(403, PERSON_ONLY(what, acts), command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    return await done(runtime, acts.name);
  } catch (error) {
    throw refusalOf(error, runtime.home, command);
  } finally {
    await runtime.close();
  }
}

const word = (on: boolean) => (on ? "on" : "off");

/** Switches the automation of `body` on or off in its file. */
export const switchAutomationFor = (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { factory, automation, on }: AutomationSwitchBody,
): Promise<AutomationSwitched> =>
  asPerson(
    env,
    acts,
    {
      what: "switch an automation on or off",
      command: openCommand(automation),
    },
    async (runtime, name) => {
      const plan = await planSwitch(runtime, factory, { automation, on });
      if (!plan.changes) return { changed: false };
      const change = {
        setting: "automation",
        factory: plan.entry.id,
        automation,
        from: word(!on),
        to: word(on),
      } as const;
      await recorded(runtime.env, name, change, plan.write);
      return { changed: true };
    },
  );

/** Switches whether the factory's agents are asked for complaints, in factory.yaml. */
export const switchComplaintsFor = (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { factory, on }: ComplaintsSwitchBody,
): Promise<AutomationSwitched> =>
  asPerson(
    env,
    acts,
    {
      what: "switch the agents' complaints on or off",
      command: openFile("factory.yaml"),
    },
    async (runtime, name) => {
      const plan = await planComplaints(runtime, factory, on);
      if (!plan.changes) return { changed: false };
      const change = {
        setting: "complaints",
        factory: plan.entry.id,
        from: word(!on),
        to: word(on),
      } as const;
      await recorded(runtime.env, name, change, plan.write);
      return { changed: true };
    },
  );

/** Which field of the form wrote a place of the file. */
const FIELD_AT: ReadonlyArray<readonly [string, LoopField]> = [
  ["/displayName", "name"],
  ["/stage", "stage"],
  ["/triggers", "time"],
  ["/x-ofs/poll/watch/problems", "problems"],
  ["/x-ofs/poll/watch/grades", "grades"],
  ["/x-ofs/poll/watch/at", "at"],
  ["/x-ofs/poll/watch/min", "min"],
  ["/x-ofs/poll/watch/tasks", "tasks"],
  ["/x-ofs/poll/watch/days", "days"],
  ["/x-ofs/poll/run", "run"],
  ["/x-ofs/poll/maxOpen", "maxOpen"],
];

const fieldOf = ({ pointer = "" }: Diagnostic): LoopField | undefined =>
  FIELD_AT.find(([at]) => pointer === at || pointer.startsWith(`${at}/`))?.[1];

function problemOf(problem: AutomationProblem, home: string): LoopProblem {
  if (problem.about === "factory")
    return { message: pathless(problem.message, home) };
  if (problem.about !== "file")
    return { field: problem.about, message: pathless(problem.message, home) };
  const field = fieldOf(problem.diagnostic);
  return {
    ...(field !== undefined && { field }),
    message: pathless(problem.diagnostic.message, home),
  };
}

function newLoop(draft: LoopDraft) {
  const { automation, path, text } = loopFile(draft);
  // The branch is what publishing a draft makes; this one is written in the folder.
  const file = {
    path,
    text,
    title: `Add the automation ${automation}`,
    branch: "",
  };
  const watches = draft.watch.kind !== "command";
  return { automation, name: draft.name, stage: draft.stage, watches, file };
}

/** Writes the loop of `body` as a new automation, or says at which fields it is wrong. */
export const createLoopFor = async (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { factory, loop }: AutomationCreateBody,
): Promise<AutomationCreated> => {
  const asked = newLoop(loop);
  const { automation, file } = asked;
  const act = { what: "make a new loop", command: openCommand(automation) };
  return asPerson(env, acts, act, async (runtime, name) => {
    const refused = (
      problems: readonly AutomationProblem[],
    ): AutomationCreated => ({
      written: false,
      problems: problems.map((one) => problemOf(one, runtime.home)),
    });
    const plan = await planCreate(runtime, factory, asked);
    if (plan.problems.length > 0) return refused(plan.problems);
    const change = {
      setting: "automation",
      factory: plan.entry.id,
      automation,
      from: "none",
      to: word(loop.on),
    } as const;
    try {
      await recorded(runtime.env, name, change, () => {
        if (!plan.write()) throw new TakenMeanwhile();
      });
    } catch (error) {
      if (error instanceof TakenMeanwhile)
        return refused([nameTaken(automation)]);
      throw error;
    }
    return { written: true, automation, path: file.path };
  });
};

/** Another automation took the folder between the check and the write: the record says `refused`. */
class TakenMeanwhile extends Error {}
