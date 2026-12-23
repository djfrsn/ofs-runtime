/**
 * A proposal record of the improve loop, read for the Improve view. The record is found on disk
 * and may be half-written or another version's: past what `src/improve/records.ts` checks (an id,
 * a time and a pattern), every field is read on its own. A text that is missing or of another
 * kind reads as "" (or as absent where the view leaves it out), a number as 0, a list as empty,
 * and only the texts of a list of texts are kept.
 */
import { z } from "zod";
import type { ProposalView } from "../../improve/records.js";
import {
  flag,
  jsonNumber,
  lenientList,
  lenientObject,
  optionalText,
} from "./lenient.js";

/** A text, or "" when there is none. */
const orEmpty = z.string().catch("");
/** A number, or 0. */
const orZero = jsonNumber.catch(0);
/** The texts of a list, in order; anything else in it is left out. */
const texts = lenientList(optionalText).transform((list) =>
  list.filter((item) => item !== undefined),
);

const dismissal = lenientObject(
  z.object({ at: orEmpty, by: orEmpty, reason: optionalText }),
);

const proposalRecord = lenientObject(
  z.object({
    id: orEmpty,
    createdAt: orEmpty,
    summary: orEmpty,
    by: orEmpty,
    channel: orEmpty,
    interactive: flag,
    mode: optionalText,
    git: lenientObject(
      z.object({
        repository: orEmpty,
        branch: optionalText,
        base: orEmpty,
        commit: optionalText,
        proposedFactory: optionalText,
      }),
    ),
    patch: lenientObject(z.object({ file: optionalText, copy: optionalText })),
    pattern: lenientObject(
      z.object({
        id: orEmpty,
        label: orEmpty,
        signals: lenientList(
          lenientObject(z.object({ eventId: optionalText, taskId: orEmpty })),
        ),
        eventIds: texts,
      }),
    ),
    cost: lenientObject(z.object({ text: orEmpty })),
    changes: lenientList(
      lenientObject(
        z.object({ file: orEmpty, why: orEmpty, prevents: orEmpty }),
      ),
    ),
    turns: lenientList(
      lenientObject(
        z.object({
          turn: orZero,
          refused: lenientList(
            lenientObject(z.object({ rule: orEmpty, message: orEmpty })),
          ),
        }),
      ),
    ),
    session: lenientObject(
      z.object({
        worker: orEmpty,
        adapter: orEmpty,
        model: orEmpty,
        maxTurns: orZero,
      }),
    ),
    files: texts,
    bench: lenientObject(
      z.object({ suites: texts, commands: texts, note: optionalText }),
    ),
    diff: optionalText,
    // Any value that is set stands for a dismissal, whatever it holds.
    dismissed: z
      .unknown()
      .transform((value) => (value ? dismissal.parse(value) : undefined))
      .optional(),
  }),
);

export type ProposalRecordFields = z.infer<typeof proposalRecord>;

/** The fields of a proposal record the view shows, each read on its own. */
export function readProposalRecord(record: ProposalView): ProposalRecordFields {
  return proposalRecord.parse(record);
}
