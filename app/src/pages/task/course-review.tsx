/** A review among what happened: what the reviewer found, criterion by criterion and finding by finding. */
import { Link } from "../../kit/link.tsx";
import {
  ReviewCard,
  ReviewCriteria,
  ReviewFinding,
  ReviewLine,
  ReviewSeen,
  ReviewSkipped,
} from "../../kit/review-round.tsx";
import { Markdown } from "../../markdown.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { ReviewData } from "./depth-reads.ts";
import { TaskFile } from "./editor.tsx";
import { findingWords } from "./finding-words.ts";
import type { TaskData } from "./reads.ts";
import { riskOf } from "./risk-words.ts";

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Where the review was posted, or why it could not be. */
function Posted({ review }: { readonly review: ReviewData }) {
  const { posted, postFailed } = review;
  if (posted !== undefined)
    return (
      <>
        <Link
          small
          text={`Posted with ${plural(posted.comments, "comment")}`}
          to={{ kind: "outside", url: posted.url }}
        />
      </>
    );
  return postFailed === undefined ? null : <>Not posted: {postFailed.reason}</>;
}

/** The place of the diff a review of a resolved merge was given. */
const SEEN = (
  <ReviewSeen
    title="What the reviewer sees"
    tabs={["Resolution only", "Full diff"]}
    text="Not built yet: the diff the reviewer was given is not stored with the review."
  />
);

interface ReviewProps {
  readonly visit: CoursePart;
  readonly review: ReviewData;
  readonly task: TaskData;
  /** Its card is open at first. */
  readonly open?: boolean;
}

/** How far the reviewer is from who wrote the change; a kind this page does not know is left out. */
const APART = new Map([
  ["different-family", "Another company's model than the author's"],
  ["different-model", "Another model than the author's"],
  ["same-model-new-session", "The author's own model, in a new session"],
]);

/** Why a finding stands in the way, by the kind the reviewer gave. */
const WHY_BLOCKS = new Map([
  ["criterion", "a criterion is not met"],
  ["security", "a security problem"],
  ["data-loss", "data can be lost"],
  ["regression", "something that worked breaks"],
  ["harm", "it does harm"],
  ["false-statement", "it says something that is not true"],
]);

/** What else is known of the review: how far the reviewer is from the author, and what became of it. */
function About({ review }: { readonly review: ReviewData }) {
  const { reviewer, corrected, posted, postFailed } = review;
  const apart = APART.get(reviewer?.independence ?? "");
  const words = [
    ...(apart === undefined ? [] : [apart]),
    ...(reviewer?.escalated === true ? ["on the stronger model"] : []),
    ...(corrected === true ? ["corrected by the runtime"] : []),
  ];
  const isPosted = posted !== undefined || postFailed !== undefined;
  if (words.length === 0 && !isPosted) return null;
  return (
    <ReviewLine>
      {words.join(" · ")}
      {words.length > 0 && isPosted && " · "}
      <Posted review={review} />
    </ReviewLine>
  );
}

type Finding = ReviewData["findings"][number];

/** An old review does not say it of its findings: none of them is called a blocker then. */
export const isBlocker = ({ blocks }: Finding) =>
  blocks !== undefined && blocks !== "none";

const baseName = (file: string) => file.slice(file.lastIndexOf("/") + 1);

/** Each finding of a review as a line that opens to all of its words. */
export const Findings = (props: {
  readonly task: TaskData;
  readonly findings: readonly Finding[];
}) =>
  props.findings.map((finding) => {
    const { file, line, severity, description, blocks } = finding;
    const { title, rest } = findingWords(description);
    return (
      <ReviewFinding
        key={`${file}:${line}:${description}`}
        title={title}
        place={line > 0 ? `${baseName(file)}:${line}` : baseName(file)}
        at={<TaskFile task={props.task} file={file} line={line} says />}
        severity={severity}
        blocks={isBlocker(finding)}
        about={
          isBlocker(finding)
            ? `${severity.charAt(0).toUpperCase()}${severity.slice(1)} · ${WHY_BLOCKS.get(blocks ?? "") ?? `blocks ${blocks}`}`
            : undefined
        }
        text={rest && <Markdown text={rest} inCard />}
      />
    );
  });

/** The card of a review that was made: its verdict, its findings, its criteria. */
function Made({ review, task, open }: Omit<ReviewProps, "visit">) {
  const { findings, criteria, verdict } = review;
  const met = criteria.filter((one) => one.met).length;
  return (
    <ReviewCard
      open={open}
      verdict={
        verdict && {
          text: verdict,
          tone: verdict === "approved" ? "ok" : "fail",
        }
      }
      risk={riskOf(review)}
      by={review.reviewer}
      blockers={findings.filter(isBlocker).length}
      findings={findings.length}
    >
      <About review={review} />
      <Findings task={task} findings={findings} />
      {criteria.length > 0 && (
        <ReviewCriteria
          text={`${met} of ${plural(criteria.length, "criterion").replace("criterions", "criteria")} met`}
          rows={criteria.map((one) => ({
            ...one,
            evidence: <Markdown text={one.evidence} inCard />,
          }))}
        />
      )}
    </ReviewCard>
  );
}

export function ReviewBody(props: ReviewProps) {
  const { visit, review } = props;
  // The mark of a low risk stands on the stage's row and says all there is: there is no card.
  if (review.skipped !== undefined)
    return riskOf(review) === undefined ? (
      <ReviewSkipped why={review.skipped} />
    ) : null;
  // A review that has found nothing yet says nothing beyond its stage's row.
  if (review.verdict === undefined && review.findings.length === 0)
    return visit.resolution ? SEEN : null;
  return (
    <>
      <Made {...props} />
      {visit.resolution && SEEN}
    </>
  );
}
