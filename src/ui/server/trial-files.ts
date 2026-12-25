/**
 * The files a benchmark trial keeps (`src/measure/trial-keep.ts`), read defensively for the control
 * room: they may be another version's or gone. A file is only opened by a name this module makes or
 * finds in the trial's own folder; nothing of a request is ever a part of a path.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Json } from "../../model/types.js";
import {
  flag,
  lenientList,
  lenientObject,
  optionalText as text,
} from "./lenient.js";

const measure = z.number().nullable().catch(null);
const words = lenientList(text).transform((all) =>
  all.filter((one) => one !== undefined),
);

/** A trial's record, in its own file or in the run's report. */
const trialRecord = lenientObject(
  z.object({
    configuration: text,
    task: text,
    trial: measure,
    outcome: text,
    ran: flag,
    reason: text,
    timedOut: flag,
    costUnknown: flag,
    durationMs: measure,
    usage: lenientObject(z.object({ costUsd: measure })),
    checks: lenientList(
      lenientObject(
        z.object({
          name: text,
          passed: flag,
          timedOut: flag,
          exitCode: measure,
          durationMs: measure,
          outputTail: text,
        }),
      ),
    ),
    models: lenientList(
      lenientObject(z.object({ asked: text, answered: text })),
    ),
    setup: lenientObject(
      z.object({
        passedOver: lenientList(lenientObject(z.object({ step: text }))),
      }),
    ),
    exam: lenientObject(z.object({ touched: words })),
    ownPages: words,
    errors: words,
    files: lenientObject(z.object({ folder: text })),
  }),
);
export type KeptRecord = z.infer<typeof trialRecord>;

const call = lenientObject(
  z.object({
    kind: text,
    title: text,
    command: text,
    permission: z.enum(["allowed", "denied"]).optional().catch(undefined),
    permissionReason: text,
    status: text,
    startedAt: text,
    endedAt: text,
  }),
);
export type KeptCall = z.infer<typeof call>;

const turn = lenientObject(
  z.object({
    kind: text,
    stage: text,
    worker: text,
    harness: text,
    model: text,
    answeredBy: text,
    startedAt: text,
    endedAt: text,
    prompt: text,
    replayContext: text,
    reply: text,
    toolCalls: lenientList(call),
    stopReason: text,
    usage: lenientObject(z.object({ costUsd: measure })),
    error: text,
  }),
);
export type KeptTurn = z.infer<typeof turn>;

const conversation = lenientObject(
  z.object({ turns: lenientList(turn), notRun: text }),
);

/** A patch over this is not taken apart: its lines are for a terminal. */
const MOST_PATCH = 16 * 1024 * 1024;

const readOrNone = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

function jsonOf(file: string): Json | undefined {
  const written = readOrNone(file);
  if (written === undefined) return undefined;
  try {
    return JSON.parse(written);
  } catch {
    return undefined;
  }
}

/** The record in the trial's own file; undefined when it never ended or its folder is gone. */
export function recordIn(folder: string): KeptRecord | undefined {
  const json = jsonOf(join(folder, "trial.json"));
  return json === undefined ? undefined : trialRecord.parse(json);
}

const reported = z.object({ trials: lenientList(trialRecord) });

/** The records of a run's report; undefined for a folder that holds none. */
export function recordsIn(runDir: string): KeptRecord[] | undefined {
  const json = jsonOf(join(runDir, "report.json"));
  return json === undefined ? undefined : reported.safeParse(json).data?.trials;
}

/** What the agent was told and answered; undefined when it was not kept. */
export function conversationIn(folder: string) {
  const json = jsonOf(join(folder, "conversation.json"));
  return json === undefined ? undefined : conversation.parse(json);
}

/** What the setup and the checks wrote; undefined when it was not kept. */
export const examIn = (folder: string): string | undefined =>
  readOrNone(join(folder, "exam.txt"));

/** The change of one repository: its patch, or why it is not read. */
export interface KeptPatch {
  repository: string;
  text?: string;
  why?: string;
}

const PATCH = /^(?<repository>.+)\.patch$/;

/** The patches of the trial, by the folder of their repository. */
export function patchesIn(folder: string): KeptPatch[] {
  const dir = join(folder, "patches");
  let names: string[];
  try {
    names = readdirSync(dir).toSorted();
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const repository = PATCH.exec(name)?.groups?.["repository"];
    if (repository === undefined) return [];
    const file = join(dir, name);
    const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    if (size > MOST_PATCH)
      return [
        {
          repository,
          why: `The change of ${repository} is too large to be shown here (${Math.round(size / 1024 / 1024)} MB).`,
        },
      ];
    const written = readOrNone(file);
    return [
      written === undefined
        ? { repository, why: `The change of ${repository} cannot be read.` }
        : { repository, text: written },
    ];
  });
}
