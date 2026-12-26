/** Made-up answers of the server for the trials of a run: the types are the server's own. */
import type {
  BenchTrialResponse,
  TrialCallsResponse,
  TrialTextResponse,
} from "../../../../src/ui/server/api/bench-trial-types.ts";
import type { TrialFileChangeResponse } from "../../../../src/ui/server/api/file-change-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import { SHOP } from "./seed.ts";
import {
  trialCallsPath,
  trialPath,
  type TrialPlace,
  trialTextPath,
} from "./trial-reads.ts";

/** The trials that can be opened: one that failed with all it kept, and the ones without anything. */
const at = (
  run: string,
  task: string,
  trial: number,
  configuration = "balanced",
): TrialPlace => ({ run, configuration, task, trial });

const FAILED_PLACE = at("b-winner", "coupon-expiry", 1);

const trialBase = (place: TrialPlace) => ({
  factory: SHOP,
  runId: place.run,
  configuration: place.configuration,
  task: place.task,
  trial: place.trial,
  ran: false,
  cut: 0,
  models: [],
  checks: [],
  notes: [],
});

const FILE = "src/checkout/coupon.ts";

const FAILED: BenchTrialResponse = {
  ...trialBase(FAILED_PLACE),
  state: "ended",
  outcome: "fail",
  ran: true,
  reason: "the check unit-tests failed",
  startedAt: minutesAgo(1900),
  endedAt: minutesAgo(1878),
  durationMs: 22 * 60_000,
  costUsd: 1.9,
  costUnknown: true,
  cut: 1,
  models: ["claude-sonnet-5-5"],
  checks: [
    {
      name: "types",
      passed: true,
      timedOut: false,
      exitCode: 0,
      durationMs: 9000,
      tail: "",
    },
    {
      name: "unit-tests",
      passed: false,
      timedOut: false,
      exitCode: 1,
      durationMs: 41_000,
      tail: "FAIL test/coupon.test.ts\n  says when a coupon has expired\n    expected “Expired on Jan 3” to be shown",
    },
  ],
  notes: ["An attempt before this one was cut, and what it cost is lost."],
  kept: {
    files: [
      {
        repository: "storefront",
        path: FILE,
        change: "changed",
        added: 2,
        removed: 1,
        binary: false,
      },
      {
        repository: "storefront",
        path: "test/coupon.test.ts",
        change: "added",
        added: 31,
        removed: 0,
        binary: false,
      },
    ],
    moreFiles: 0,
    unread: [],
    turns: [
      {
        n: 1,
        kind: "stage",
        stage: "implement",
        worker: "implementer",
        harness: "claude-code",
        model: "claude-sonnet-5-5",
        startedAt: minutesAgo(1900),
        endedAt: minutesAgo(1880),
        said: "The coupon now says when it has expired. I did not run the tests.",
        prompt: 4120,
        reply: 26_000,
        calls: 230,
      },
      {
        n: 2,
        kind: "stage",
        stage: "implement",
        harness: "claude-code",
        model: "claude-sonnet-5-5",
        startedAt: minutesAgo(1880),
        endedAt: minutesAgo(1878),
        calls: 0,
        error: "the agent ended without a reply",
      },
    ],
    exam: 41_200,
  },
};

const NEVER_PLACE = at("b-winner", "push-opt-in", 3, "fast");
const NEVER: BenchTrialResponse = {
  ...trialBase(NEVER_PLACE),
  state: "never",
  reason: "the run was cancelled by sam before this trial started",
};
const RUNNING_PLACE = at("b-winner", "export", 1);
const RUNNING: BenchTrialResponse = {
  ...trialBase(RUNNING_PLACE),
  state: "running",
  startedAt: minutesAgo(6),
};
const GONE: BenchTrialResponse = {
  ...FAILED,
  outcome: "pass",
  reason: `passed, with ${UNBROKEN}`,
  models: [UNBROKEN],
};

const REPLY = "The coupon now says when it has expired. ";
const firstReply: TrialTextResponse = {
  text: REPLY.repeat(4),
  rest: { characters: 6000, from: 20_000 },
};

const CHANGE: TrialFileChangeResponse = {
  state: "lines",
  repository: "storefront",
  path: FILE,
  change: "changed",
  added: 2,
  removed: 1,
  places: [
    {
      in: "export function couponText(coupon)",
      lines: [
        { kind: "same", before: 11, after: 11, text: "  if (coupon.ended)" },
        { kind: "removed", before: 12, text: '    return "Invalid";' },
        { kind: "added", after: 12, text: "    const on = day(coupon.end);" },
        {
          kind: "added",
          after: 13,
          text: "    return `Expired on ${on}`;",
        },
      ],
    },
  ],
};

const FIRST_CALLS: TrialCallsResponse = {
  calls: [
    {
      n: 1,
      kind: "read",
      title: `Read ${FILE}`,
      at: minutesAgo(1899),
      endedAt: minutesAgo(1899),
    },
    {
      n: 2,
      kind: "execute",
      title: "npm install left-pad",
      command: "npm install left-pad",
      decision: "denied",
      reason: "no network",
      at: minutesAgo(1898),
    },
  ],
  rest: { calls: 228, from: 200 },
};

export const TRIAL_ANSWERS = new Map<string, object>([
  [trialPath(FAILED_PLACE), FAILED],
  [
    trialPath(FAILED_PLACE, "/file-change", {
      repository: "storefront",
      path: FILE,
    }),
    CHANGE,
  ],
  [trialTextPath(FAILED_PLACE, "reply", 1), firstReply],
  [
    trialTextPath(FAILED_PLACE, "reply", 1, 20_000),
    { text: "That is all." } satisfies TrialTextResponse,
  ],
  [
    trialTextPath(FAILED_PLACE, "prompt", 1),
    { text: "Say when a coupon has expired." } satisfies TrialTextResponse,
  ],
  [
    trialTextPath(FAILED_PLACE, "exam"),
    { text: "npm test\nFAIL test/coupon.test.ts" } satisfies TrialTextResponse,
  ],
  [trialCallsPath(FAILED_PLACE, 1), FIRST_CALLS],
  [trialPath(NEVER_PLACE), NEVER],
  [trialPath(RUNNING_PLACE), RUNNING],
]);

/** The same trial with long names in it. */
export const LONG_TRIAL = new Map<string, object>([
  [trialPath(FAILED_PLACE), GONE],
]);

/** The names after a run in the address of each. */
const nameOf = ({ configuration, task, trial }: TrialPlace) =>
  `${configuration}/${task}/${trial}`;
export const TRIAL_AT = {
  failed: nameOf(FAILED_PLACE),
  never: nameOf(NEVER_PLACE),
  running: nameOf(RUNNING_PLACE),
};
