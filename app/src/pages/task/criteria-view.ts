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
  /** What the last review found, as Markdown; "" where it wrote nothing. */
  readonly found?: string | undefined;
  /** The files and lines the review named for it, the test first. */
  readonly places?: readonly Place[] | undefined;
  readonly flag?: string | undefined;
}

type Place = NonNullable<
  NonNullable<CriterionData["review"]>["places"]
>[number];

export interface CriteriaView {
  readonly tally?: string | undefined;
  readonly tone?: "ok" | "fail" | "wait" | undefined;
  readonly source?: string | undefined;
  /** In place of the rows: why there are none. */
  readonly none?: string | undefined;
  readonly rows: readonly CriterionView[];
}

/** What a criterion is called on its closed row, and wherever else the page names it: its first line. */
export const firstLine = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trim())
    // A fence or a rule is a line of the Markdown, and not of its words.
    .find((line) => line !== "" && !/^(?:```|~~~|-{3,}$)/.test(line)) ??
  text.trim();

/**
 * That line without the marks of its Markdown, for a place that is drawn or read out as words. What
 * stands in a code span is kept as it is: `__init__` and `src/**` are names there.
 */
export const plainLine = (text: string): string =>
  firstLine(text)
    .replace(/^(?:(?:[#>]+|[-*+]|\d+[.)])\s+)+/, "")
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll(/`([^`]+)`|\*\*|__/g, (_mark, code?: string) => code ?? "");

/**
 * Whether the line of a row says all of a criterion: it has one line, and no link, which a line that
 * is pressed to open the row is drawn without.
 */
export const isAllInLine = (text: string): boolean =>
  firstLine(text) === text.trim() && !/\]\(|<https?:/i.test(text);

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

/** What is so of a criterion, by its last review and its proof. */
function markOf({ review, proof }: CriterionData): CriterionMark {
  if (proof?.status === "failed") return "unmet";
  if (review?.met === false)
    return review.shown === false ? "unproven" : "unmet";
  if (review?.met === true || proof?.status === "passed") return "met";
  return proof?.status === "unproven" ? "unproven" : "open";
}

/** Each place once, in the order the review named them. */
const eachOnce = (places: readonly Place[] = []) =>
  places.filter(
    ({ file, line }, at) =>
      places.findIndex((one) => one.file === file && one.line === line) === at,
  );

function inForce(
  one: CriterionData,
  history: History | undefined,
  now: string,
): CriterionView {
  const { review, proof } = one;
  const found = review?.evidence.trim();
  const places = eachOnce(review?.places);
  // Else its row would open to nothing.
  const silent =
    found === "" && places.length === 0
      ? "The review wrote nothing about it"
      : undefined;
  const under = [silent, proofWords(one), changeWords(history, now)].filter(
    (part) => part !== undefined,
  );
  return {
    id: one.id,
    text: one.text,
    mark: markOf(one),
    under,
    found,
    places,
    flag: (proof?.tamper.length ?? 0) > 0 ? "flagged proof" : undefined,
  };
}

/** What does not hold, or is not shown to, stands over the rest: a person has to look at it. */
const FIRST: readonly CriterionMark[] = ["unmet", "unproven"];

/** How many of the rows are met, by the marks they have, so the count and the rows are one. */
function tallyOf(
  marks: readonly CriterionMark[],
  { review }: EvidenceData,
): Pick<CriteriaView, "tally" | "tone"> {
  if (marks.some((mark) => mark !== "open")) {
    const met = marks.filter((mark) => mark === "met").length;
    const bad = marks.some((mark) => FIRST.includes(mark));
    return {
      tally: `${met} of ${marks.length} met`,
      tone: bad ? "fail" : met === marks.length ? "ok" : undefined,
    };
  }
  // A review there was, and none of its answers is of this list: the list changed after it.
  if (review !== undefined && !review.skipped)
    return { tally: "Not reviewed since they changed" };
  return { tally: "Not reviewed yet" };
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
  const rows = evidence.criteria.map((one) =>
    inForce(one, byId.get(one.id), now),
  );
  return {
    ...tallyOf(
      rows.map(({ mark }) => mark),
      evidence,
    ),
    source: sourceOf(evidence, now),
    rows: [
      ...FIRST.flatMap((mark) => rows.filter((row) => row.mark === mark)),
      ...rows.filter(({ mark }) => !FIRST.includes(mark)),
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
