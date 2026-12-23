/** Made-up answers for the states of the label walk: the walk, who the page acts as, and an act. */
import type { Session } from "../../../../src/app/act.ts";
import { SESSION_PATH } from "../../../../src/app/act.ts";
import type { Labelled } from "../../../../src/app/act-label.ts";
import type { LabelWalkResponse } from "../../../../src/ui/server/api/label-walk-types.ts";
import { LONG } from "../../kit/samples.ts";
import type { PageState } from "../bench.ts";
import { walkPath } from "./label-reads.ts";
import { SHOP } from "./seed.ts";

const WALK_SCORER = "pr-quality";

const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

export const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  start: { may: true },
  token: "made-up",
};

export const NOBODY: Session = {
  acts: { kind: "none", reason: READ_ONLY },
  start: { may: false, reason: READ_ONLY },
};

const EVIDENCE = [
  "You are judging worker `implementer` of task t-made07.",
  "",
  "### Task request",
  "```text",
  "Settings: remember the last opened folder between launches.",
  "```",
  "",
  "### Turn 1: stage, stage `implement` by worker `implementer` (attempt 1)",
  "Runtime to agent:",
  "```text",
  "Make the change and say what you verified.",
  "```",
  "Agent reply:",
  "```text",
  "store.ts keeps the folder; recent.ts is new. npm test: 41 passing.",
  "```",
  "",
  "### Check `tests` of stage `implement`: passed",
  "Command: `npm test`",
  "",
  "### Task status: completed",
].join("\n");

const scorer: LabelWalkResponse["scorer"] = {
  slug: WALK_SCORER,
  name: "PR quality",
  description: "Is the change correct, in scope and verified?",
  labels: [
    { value: "solid", description: "Correct, in scope, verified." },
    { value: "weak", description: "Wrong or unverified." },
    { value: "unsure", description: "Can't tell from this." },
  ],
  minSamples: 20,
  minAgreement: 0.8,
};

const todo = Array.from(
  { length: 6 },
  (_, at) => `t-made0${at + 7}/implementer`,
);

/** Fourteen of twenty labelled, the fifteenth asked for. */
export const WALK: LabelWalkResponse = {
  factory: SHOP,
  scorer,
  samples: 31,
  labelled: 14,
  judgeFailed: 6,
  judgePassed: 8,
  of: 20,
  todo,
  sample: {
    key: todo[0] ?? "",
    target: "implementer",
    title: "Settings: remember the last opened folder between launches.",
    evidence: EVIDENCE,
    checks: [
      { name: "tests", command: "npm test", passed: true },
      { name: "lint", command: "npm run lint", passed: true },
    ],
  },
};

const { sample: _asked, ...rest } = WALK;

/** Every sample of the walk labelled, and the record written. */
export const WALK_DONE: LabelWalkResponse = {
  ...rest,
  labelled: 20,
  judgeFailed: 10,
  judgePassed: 10,
  todo: [],
  agreement: {
    n: 20,
    agreement: 0.9,
    kappa: 0.71,
    validated: true,
    computedAt: "2026-03-01T10:00:00.000Z",
  },
};

/** Every verdict there is has a label, and they are fewer than the validation needs. */
export const WALK_TOO_FEW: LabelWalkResponse = {
  ...rest,
  samples: 2,
  labelled: 2,
  judgeFailed: 1,
  judgePassed: 1,
  of: 2,
  todo: [],
};

/** No verdict under the scorer's rubric. */
export const WALK_NOTHING: LabelWalkResponse = {
  ...rest,
  samples: 0,
  labelled: 0,
  judgeFailed: 0,
  judgePassed: 0,
  of: 0,
  todo: [],
};

export const WALK_LONG: LabelWalkResponse = {
  ...WALK,
  scorer: {
    ...scorer,
    description: LONG,
    labels: [{ value: LONG, description: LONG }, { value: "weak" }],
  },
  sample: {
    key: todo[0] ?? "",
    target: "implementer",
    title: LONG,
    evidence: `${LONG}\n${EVIDENCE}`,
    checks: [{ name: "tests", command: LONG, passed: false }],
  },
};

/** What the made-up server says of a label it recorded: the judge chose another. */
export const LABELLED: Labelled = {
  key: todo[0] ?? "",
  taskId: "t-made07",
  judge: {
    label: "weak",
    score: 0,
    passed: false,
    reason:
      "The reply says the tests pass and names no test of the new file; nothing shows recent.ts was run.",
  },
  agrees: false,
  labelled: 15,
};

export const LABEL_REFUSED = {
  error:
    'label "solid" is not defined by scorer PR quality (labels: sound, weak)',
  command: `ofs score agreement ${WALK_SCORER} --factory ${SHOP.id} --labels '<a file with your labels>'`,
};

const at = `scorers/${WALK_SCORER}/label`;

/** A state of the walk: what the walk's read answers, who the page acts as, and what an act gets. */
export const walkState = (
  name: string,
  walk: LabelWalkResponse | undefined,
  more: Pick<PageState, "act"> & { readonly nobody?: boolean } = {},
): PageState => ({
  name,
  at,
  answers: new Map<string, object>([
    [SESSION_PATH, more.nobody === true ? NOBODY : PERSON],
    ...(walk === undefined
      ? []
      : ([[walkPath(SHOP.id, WALK_SCORER), walk]] as const)),
  ]),
  ...(more.act !== undefined && { act: more.act }),
});
