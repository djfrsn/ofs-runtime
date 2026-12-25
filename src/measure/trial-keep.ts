import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { describeError } from "../harness/errors.js";
import { trialFolder } from "./paths.js";
import type { TrialRecord } from "./report.js";
import { writeAtomic } from "./report-files.js";
import type { TrialTalk } from "./trial-talk.js";

/**
 * What a benchmark trial keeps in files of its own, beside the run's report: the agent's change as
 * patches (`trial-change.ts` writes them there), the conversation, the output of the exam, and the
 * trial's record, which is also in `report.json`. Written when the trial ends, so a run that is
 * stopped has the files of the trials before.
 */

/** What an agent of the trial was told and answered. */
type Conversation = Pick<TrialTalk, "workers" | "turns">;

/** The patches of the `index`th trial of the run whose folder is `runDir`. */
export const patchFolder = (runDir: string, index: number): string =>
  join(runDir, trialFolder(index), "patches");

/** Writes the trial's files and names them in its record; nothing when the run writes none. */
export function keepTrial(
  record: TrialRecord,
  talk: Conversation,
  examOutput: readonly string[],
  keepIn: { runDir: string; folder: string } | undefined,
): void {
  if (keepIn === undefined) return;
  const { folder } = keepIn;
  const dir = join(keepIn.runDir, folder);
  const patches = join(dir, "patches");
  try {
    mkdirSync(dir, { recursive: true });
    const { workers, turns } = talk;
    writeFileSync(
      join(dir, "conversation.json"),
      json({
        workers,
        turns,
        // Said there too: an empty conversation alone does not tell why.
        notRun: turns.length === 0 ? record.reason : undefined,
      }),
    );
    const notRun = `No check ran: ${record.exam?.notRun ?? record.reason ?? "the trial broke"}.`;
    const written =
      record.checks.length === 0 ? [...examOutput, notRun] : examOutput;
    writeFileSync(join(dir, "exam.txt"), `${written.join("\n\n")}\n`);
    record.files = {
      folder,
      patches: existsSync(patches)
        ? readdirSync(patches)
            .toSorted()
            .map((name) => `patches/${name}`)
        : [],
      conversation: "conversation.json",
      examOutput: "exam.txt",
    };
    writeRecord(keepIn.runDir, folder, record);
  } catch (error) {
    // The grade stands without its files; the report says that they are missing.
    record.errors.push(
      `the trial's files could not be kept: ${describeError(error)}`,
    );
  }
}

/** Writes the record of a trial again, when the end of the run changed it. */
export function keepRecord(record: TrialRecord, runDir: string): void {
  if (record.files === undefined) return;
  try {
    writeRecord(runDir, record.files.folder, record);
  } catch (error) {
    record.errors.push(
      `the trial's record could not be kept: ${describeError(error)}`,
    );
  }
}

/** What is looked at before a record is used: that the trial it names had ended. */
const Ended = z.looseObject({
  configuration: z.string(),
  task: z.string(),
  trial: z.number(),
  outcome: z.string(),
  ran: z.boolean(),
});
const Kept = z.custom<TrialRecord>((value) => Ended.safeParse(value).success);

/** The record the `index`th trial left when it ended; undefined for one that never did. */
export function keptRecord(
  runDir: string,
  index: number,
): TrialRecord | undefined {
  try {
    const file = join(runDir, trialFolder(index), "trial.json");
    return Kept.safeParse(JSON.parse(readFileSync(file, "utf8"))).data;
  } catch {
    return undefined;
  }
}

const writeRecord = (runDir: string, folder: string, record: TrialRecord) =>
  writeAtomic(join(runDir, folder, "trial.json"), json(record));

const json = (
  value: TrialRecord | (Conversation & { notRun: string | undefined }),
): string => `${JSON.stringify(value, null, 2)}\n`;
