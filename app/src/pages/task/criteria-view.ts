/**
 * The acceptance criteria of a task as the page says them: which list is shown (the one in force,
 * or one that waits at its gate), what is so of each criterion, and where in what happened a line
 * opens to them. Pure: the words of `ofs show`, from the evidence the server read.
 */
import type { CriterionMark } from "../../kit/criteria.tsx";
import type {
  CriterionData,
  EvidenceData,
  ProofData,
} from "./evidence-reads.ts";
import { ago } from "./words.ts";

interface CriterionView {
  readonly id: string;
  readonly text: string;
  readonly mark: CriterionMark;
  /** What shows it and what happened to it, each a part of one line. */
  readonly under: readonly string[];
  /** What the last review said of it: its answer in words, and the Markdown of its evidence. */
  readonly said?: { readonly words: string; readonly text: string } | undefined;
  readonly flag?: string | undefined;
}

export interface CriteriaView {
  readonly tally?: string | undefined;
  readonly tone?: "ok" | "fail" | "wait" | undefined;
  readonly source?: string | undefined;
  /** In place of the rows: why there are none. */
  readonly none?: string | undefined;
  readonly rows: readonly CriterionView[];
}

type History = EvidenceData["history"][number];
type Step = History["steps"][number];

const when = (at: string | undefined, now: string) =>
  at === undefined ? "" : ` · ${ago(at, now)}`;

const atGate = ({
  gate,
  by,
}: {
  gate?: string | undefined;
  by?: string | undefined;
}) =>
  [
    gate === undefined ? "" : ` at gate ${gate}`,
    by === undefined ? "" : ` by ${by}`,
  ].join("");

/** A criterion that came with the request: added, and by nobody at no gate. */
const fromRequest = (step: Step | undefined) =>
  step?.what === "added" && step.gate === undefined && step.by === undefined;

/** The last thing an answer did to a criterion, in words; nothing for one that only was proposed. */
function changeWords(history: History | undefined, now: string) {
  const last = history?.steps.findLast(
    (step: Step) =>
      !fromRequest(step) &&
      (step.what === "added" ||
        step.what === "changed" ||
        step.what === "removed"),
  );
  if (last === undefined) return undefined;
  const what = last.what.charAt(0).toUpperCase() + last.what.slice(1);
  return `${what}${atGate(last)}${when(last.at, now)}`;
}

const PROOF_WORDS = {
  passed: "Proven by",
  failed: "Proof failed:",
  unproven: "Not proven:",
  needs_human: "A person must look at",
  not_collected: "No proof collected yet for",
} satisfies Record<ProofData["status"], string>;

function proofWords({ proof }: CriterionData): string | undefined {
  if (proof === undefined) return undefined;
  const words = PROOF_WORDS[proof.status];
  return `${words} ${proof.type === null ? "no proof" : `the ${proof.type}`}`;
}

function inForce(
  one: CriterionData,
  history: History | undefined,
  now: string,
): CriterionView {
  const { review, proof } = one;
  const failed = proof?.status === "failed" || review?.met === false;
  const shown = proof?.status === "passed" || review?.met === true;
  const under = [proofWords(one), changeWords(history, now)].filter(
    (part) => part !== undefined,
  );
  return {
    id: one.id,
    text: one.text,
    mark: failed ? "unmet" : shown ? "met" : "open",
    under,
    said: review && {
      words: `${review.met ? "Met" : "Not met"}, says the review:`,
      text: review.evidence,
    },
    flag: (proof?.tamper.length ?? 0) > 0 ? "flagged proof" : undefined,
  };
}

/** How many of the list are shown to hold, and by what. */
function tallyOf(evidence: EvidenceData): Pick<CriteriaView, "tally" | "tone"> {
  const { criteria, plan, review } = evidence;
  const of = criteria.length;
  if (plan !== null) {
    const proven = criteria.filter(
      ({ proof }) => proof?.status === "passed",
    ).length;
    const failed = criteria.some(({ proof }) => proof?.status === "failed");
    return {
      tally: `${proven} of ${of} proven`,
      tone: failed ? "fail" : proven === of ? "ok" : undefined,
    };
  }
  if (criteria.some((one) => one.review !== undefined)) {
    const met = criteria.filter((one) => one.review?.met === true).length;
    return { tally: `${met} of ${of} met`, tone: met === of ? "ok" : "fail" };
  }
  // A review there was, and none of its answers is of this list: the list changed after it.
  if (review !== undefined && !review.skipped)
    return { tally: "not reviewed since they changed" };
  return { tally: "not reviewed yet" };
}

function sourceOf(evidence: EvidenceData, now: string): string | undefined {
  const { change, criteriaFrom } = evidence;
  if (criteriaFrom === "plan") return "From the proof plan";
  if (criteriaFrom === "request") return "Given with the request";
  if (change === undefined) return undefined;
  if (change.gate === undefined)
    return `In force as proposed by ${change.by}${when(change.at, now)}`;
  const first =
    change.proposedBy === undefined
      ? ""
      : `Proposed by ${change.proposedBy} · `;
  return `${first}${change.proposedBy === undefined ? "Changed" : "approved"}${atGate(change)}${when(change.at, now)}`;
}

/** The list a worker proposed, as long as it is not in force. */
function proposed(evidence: EvidenceData, now: string): CriteriaView | null {
  const offer = evidence.proposal;
  if (offer === undefined) return null;
  const gate =
    offer.gate === undefined ? "" : ` until gate ${offer.gate} is answered`;
  const source = `Proposed by ${offer.by}${when(offer.at, now)}`;
  if (offer.criteria.length === 0)
    return {
      source,
      rows: [],
      none: `No criteria could be proposed${offer.problem === undefined ? "." : `: ${offer.problem}`}`,
    };
  return {
    tally: `${offer.criteria.length} proposed, not in force${gate}`,
    tone: "wait",
    source,
    rows: offer.criteria.map(({ id, text }) => ({
      id,
      text,
      mark: "proposed",
      under: [],
    })),
  };
}

/** The criteria in force with what is known of each; else the list that waits; else that there are none. */
export function criteriaView(
  evidence: EvidenceData,
  now: string,
): CriteriaView {
  const byId = new Map(evidence.history.map((one) => [one.id, one]));
  if (evidence.criteria.length === 0)
    return (
      proposed(evidence, now) ?? {
        rows: [],
        none: "This task has no acceptance criteria.",
      }
    );
  const removed = evidence.history
    .filter((one) => one.removed)
    .map(
      (one): CriterionView => ({
        id: one.id,
        text: one.text,
        mark: "removed",
        under: [changeWords(one, now) ?? "Removed"],
      }),
    );
  return {
    ...tallyOf(evidence),
    source: sourceOf(evidence, now),
    rows: [
      ...evidence.criteria.map((one) => inForce(one, byId.get(one.id), now)),
      ...removed,
    ],
  };
}

/** A line of what happened that opens to the criteria: when it stands there, and what it says. */
export interface CriteriaMoment {
  readonly id: string;
  readonly at: string;
  readonly text: string;
}

const count = (n: number) =>
  `${n} acceptance ${n === 1 ? "criterion" : "criteria"}`;

/**
 * Where the criteria came into the task's life: with the request, as a worker's proposal, and
 * with each answer at a gate that approved or changed them.
 */
export function criteriaMoments(
  evidence: EvidenceData,
  created: string,
): CriteriaMoment[] {
  const { criteria, criteriaFrom, proposal, history } = evidence;
  const moments: CriteriaMoment[] = [];
  // Given with the request: the first step of each is an addition nobody at a gate made.
  const given =
    history.length === 0 && criteriaFrom === "request"
      ? criteria.length
      : history.filter(({ steps }) => fromRequest(steps[0])).length;
  if (given > 0)
    moments.push({
      id: "request",
      at: created,
      text: `Started with ${count(given)}`,
    });
  if (proposal?.at !== undefined)
    moments.push({
      id: "proposed",
      at: proposal.at,
      text:
        proposal.criteria.length === 0
          ? "No criteria could be proposed"
          : `Proposed ${count(proposal.criteria.length)}`,
    });
  // One line per answer that did something to the list, by its time and gate.
  const answers = new Map<
    string,
    { at: string; gate: string; whats: string[] }
  >();
  for (const { steps } of history)
    for (const step of steps) {
      if (step.gate === undefined || step.at === undefined) continue;
      const key = `${step.at}/${step.gate}`;
      const answer = answers.get(key) ?? {
        at: step.at,
        gate: step.gate,
        whats: [],
      };
      answer.whats.push(step.what);
      answers.set(key, answer);
    }
  for (const [key, { at, gate, whats }] of answers) {
    const n = (what: string) => whats.filter((one) => one === what).length;
    const changes = ["added", "changed", "removed"]
      .filter((what) => n(what) > 0)
      .map((what) => `${what} ${n(what)}`);
    moments.push({
      id: `answer/${key}`,
      at,
      text:
        changes.length === 0
          ? `Approved ${count(n("approved"))} at gate ${gate}`
          : `Criteria changed at gate ${gate}: ${changes.join(", ")}`,
    });
  }
  return moments;
}
