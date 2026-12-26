/**
 * The words of a task's evidence: how many proofs of which kind, how a run ended, what a proof
 * lacks, what a kept file is, and what the comparison of the log with the tables found.
 */
import { modelName } from "../../kit/model-name.ts";
import type { ProofTone } from "../../kit/proofs.tsx";
import type {
  CriterionData,
  DecisionData,
  EvidenceData,
  ProofData,
  ProofRunData,
  VerifyData,
} from "./evidence-reads.ts";
import { plainLine } from "./criteria-view.ts";
import { ago, between, durationText } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** What a proof of each kind is called where they are counted. */
const KINDS = new Map([
  ["test", "test proof"],
  ["command", "command proof"],
  ["screenshot", "screenshot"],
  ["video", "video"],
  ["metric", "metric"],
  ["artifact", "artifact"],
  ["human", "proof by a person"],
]);

export type Proven = CriterionData & { readonly proof: ProofData };

/** The criteria that have a proof under the plan. */
export const provenOf = (evidence: EvidenceData): readonly Proven[] =>
  evidence.criteria.flatMap((one) =>
    one.proof === undefined ? [] : [{ ...one, proof: one.proof }],
  );

/** `2 test proofs · 1 screenshot · 3 of 3 criteria proven`. */
export function proofsNote(evidence: EvidenceData): string {
  const counts = new Map<string, number>();
  for (const { proof } of provenOf(evidence)) {
    const kind = proof.type ?? "";
    if (kind !== "") counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const kinds = [...counts].map(([kind, count]) => {
    const name = KINDS.get(kind) ?? `${kind} proof`;
    return name === "proof by a person"
      ? plural(count, name, "proofs by a person")
      : plural(count, name);
  });
  const passed = evidence.criteria.filter(
    (one) => one.proof?.status === "passed",
  ).length;
  const all = evidence.criteria.length;
  return [
    ...kinds,
    `${passed} of ${plural(all, "criterion", "criteria")} proven`,
  ].join(" · ");
}

/** What the plan does not prove: a criterion by its words, where the runtime begins with its id. */
export const notProvenWords = ({ criteria, notProven }: EvidenceData): string =>
  notProven
    .map((said) => {
      const one = criteria.find(
        ({ id }) => said === id || said.startsWith(`${id}:`),
      );
      return one === undefined
        ? said
        : `“${plainLine(one.text)}”${said.slice(one.id.length)}`;
    })
    .join(", ");

const isBase = (run: ProofRunData) => run.label === "base";
const isHead = (run: ProofRunData) => run.label === "head";

const passes = (run: ProofRunData) => run.exitCode === 0 && !run.timedOut;

/**
 * Every proof that ran at the base and at the head failed at the one and passes at the other, and
 * there is such a proof: the change made the difference, and the card may say so of each.
 */
export function redGreen(evidence: EvidenceData): boolean {
  const both = provenOf(evidence)
    .map(({ proof }) => ({
      base: proof.runs.find(isBase),
      head: proof.runs.find(isHead),
    }))
    .flatMap(({ base, head }) =>
      base === undefined || head === undefined ? [] : [{ base, head }],
    );
  return (
    both.length > 0 &&
    both.every(({ base, head }) => !passes(base) && passes(head))
  );
}

/** `38 ms` under a second, and then as every other time is said. */
export const tookText = (ms: number) =>
  ms < 1000 ? `${Math.round(ms)} ms` : durationText(ms);

const SHORT = 7;
export const shortCommit = (commit: string) => commit.slice(0, SHORT);

interface RunWords {
  readonly tone: ProofTone;
  readonly word: string;
  readonly at: string;
  readonly commit: string;
  readonly took: string;
}

function endOf(run: ProofRunData): Pick<RunWords, "tone" | "word"> {
  if (run.timedOut) return { tone: "fail", word: "Timed out" };
  if (passes(run)) return { tone: "ok", word: "Passes" };
  return { tone: "fail", word: "Fails" };
}

/** `Fails at base 7f3e21a · 38 ms`: a run as the line of its proof says it. */
export function runWords(run: ProofRunData): RunWords {
  const at = isBase(run) ? "at base" : isHead(run) ? "at" : `${run.label} at`;
  return {
    ...endOf(run),
    at,
    commit: shortCommit(run.commit),
    took: tookText(run.durationMs),
  };
}

/** What the name of a proof's row says after the criterion: its kind, and the command of its last run. */
export function proofName({ type, runs }: ProofData): string {
  const command = (runs.find(isHead) ?? runs.at(-1))?.command;
  return [type ?? "no proof", command]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
}

const STATUS = {
  passed: undefined,
  failed: { tone: "fail", pill: "Failed" },
  unproven: { tone: "warn", pill: "Not proven" },
  needs_human: { tone: "warn", pill: "Needs a person" },
  not_collected: { tone: "plain", pill: "Not collected yet" },
} satisfies Record<
  ProofData["status"],
  { readonly tone: ProofTone; readonly pill: string } | undefined
>;

/** The status of a proof that did not pass, with why; nothing for one that passed. */
export function statusWords(proof: ProofData) {
  const said = STATUS[proof.status];
  if (said === undefined) return undefined;
  const none =
    proof.status === "not_collected"
      ? "The runtime has collected nothing for it under the plan."
      : "The log gives no reason.";
  return { ...said, text: proof.reason === "" ? none : proof.reason };
}

/** `Screenshot`, `Video`, `File`: what a kept file is, by its media type. */
export const fileKind = (mediaType: string) =>
  mediaType.startsWith("image/")
    ? "Screenshot"
    : mediaType.startsWith("video/")
      ? "Video"
      : "File";

/** The name of a kept file without the folder of its criterion, which is named by the id. */
export const keptName = (path: string, criterion: string) =>
  path.startsWith(`${criterion}/`) ? path.slice(criterion.length + 1) : path;

const KB = 1024;

/** `1440×900 · 48 KB · image/png`. */
export function fileFacts(file: ProofData["files"][number]): string {
  const { size, viewport } = file;
  const kb =
    size < KB
      ? `${size} B`
      : size < KB * KB
        ? `${Math.round(size / KB)} KB`
        : `${Math.round((size / KB / KB) * 10) / 10} MB`;
  return [
    viewport === undefined ? undefined : `${viewport.width}×${viewport.height}`,
    kb,
    file.mediaType,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

interface Fact {
  readonly label: string;
  readonly value: string;
  /** The value by its identifiers, as its title. */
  readonly known?: string;
  readonly mono?: boolean;
}

/** Everything recorded of a decision, each under its own word; what is not recorded has no row. */
export function decisionFacts(one: DecisionData): readonly Fact[] {
  const by = [one.worker, one.model && modelName(one.model)].filter(
    (part) => part !== undefined,
  );
  const where = `, visit ${one.visit}${by.length > 0 ? ` · ${by.join(" / ")}` : ""}`;
  const facts: (Fact | undefined)[] = [
    { label: "Unclear", value: one.unclear },
    { label: "Alternative", value: one.alternative },
    one.where === undefined
      ? undefined
      : { label: "Where", value: one.where, mono: true },
    one.changes === undefined
      ? undefined
      : { label: "Changes", value: one.changes },
    {
      label: "Recorded at",
      value: stageName(one.stage) + where,
      known: one.stage + where,
    },
    one.changedBy === undefined
      ? undefined
      : { label: "Replaced by", value: one.changedBy, mono: true },
    one.namedIn === undefined || one.namedIn.length === 0
      ? undefined
      : { label: "Named at", value: `gate ${one.namedIn.join(", gate ")}` },
  ];
  return facts.filter((fact) => fact !== undefined);
}

export interface IntegrityWords {
  readonly tone: ProofTone;
  readonly title: string;
  readonly pill: string | undefined;
  readonly text: string;
  readonly count: string;
}

const MINUTE = 60_000;

/** `checked 2m ago`; a check of this minute, or one later than the page's own time, was just now. */
const checked = (at: string, now: string) =>
  between(at, now) < MINUTE ? "checked just now" : `checked ${ago(at, now)}`;

/**
 * What the card of the comparison says: of an answer, of a server that has no such route (`null`),
 * and while the first answer is on its way (`undefined`).
 */
export function integrityWords(
  verify: VerifyData | null | undefined | "failed",
  now: string,
): IntegrityWords {
  if (verify === "failed")
    return {
      tone: "plain",
      title: "The comparison could not be read",
      pill: undefined,
      text: "The server did not answer with a comparison. Verify again asks once more; the command does the same in a terminal.",
      count: "none",
    };
  if (verify === undefined)
    return {
      tone: "plain",
      title: "Comparing the log",
      pill: undefined,
      text: "The state is rebuilt from the task's log and compared with what the runtime reads.",
      count: "not yet",
    };
  if (verify === null)
    return {
      tone: "plain",
      title: "This server does not compare",
      pill: undefined,
      text: "The control room's server has no way to rebuild the state from the task's log. The command does the same in a terminal.",
      count: "none",
    };
  const events = plural(verify.events, "event");
  const when = checked(verify.checkedAt, now);
  const count = plural(verify.differences.length, "difference");
  return verify.consistent
    ? {
        tone: "ok",
        title: "Log verified",
        pill: "Matches",
        text: `${events} · the state rebuilt from the log matches what the runtime reads · ${when}`,
        count,
      }
    : {
        tone: "fail",
        title: "Log differs",
        pill: "Differs",
        text: `${events} · the state rebuilt from the log is not what the runtime reads · ${when}`,
        count,
      };
}
