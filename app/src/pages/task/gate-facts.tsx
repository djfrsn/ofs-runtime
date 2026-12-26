/**
 * What the task's own record says about the work a gate asks about, as rows of the question: what
 * was built, the last review, the acceptance criteria, the checks and the commits. A row whose
 * facts the record does not have is not there.
 */
import { RanOn } from "../../kit/agent-mark.tsx";
import { AgentText } from "../../kit/agent-text.tsx";
import { firstWords } from "../../kit/first-words.ts";
import { PullCheckRows } from "../../kit/pull-checks.tsx";
import { ChecksCount } from "../../kit/pull-mark.tsx";
import { QuestionList, QuestionRow } from "../../kit/question.tsx";
import { ReviewVerdict } from "../../kit/review-round.tsx";
import { RiskMark } from "../../kit/risk-mark.tsx";
import { Markdown, MarkdownLine } from "../../markdown.tsx";
import type { CommitData } from "./changes-reads.ts";
import { useCommits } from "./changes.tsx";
import { Findings, isBlocker } from "./course-review.tsx";
import type { CourseData } from "./depth-reads.ts";
import { plural, shortCommit } from "./event-parts.ts";
import type { EvidenceData } from "./evidence-reads.ts";
import { Listed, tallyOf } from "./pull-live.tsx";
import { useLivePull } from "./pull-reads.ts";
import { useNow, useOld, useShownPull } from "./pull-shown.ts";
import type { TaskData } from "./reads.ts";
import { riskOf } from "./risk-words.ts";

/** The visit whose review counts at the gate: the last that came to a verdict. */
export const lastReview = (course: CourseData) =>
  course.visits.findLast(({ review }) => review?.verdict !== undefined);

/** What the last stage that made a commit says it did. */
function builtOf(task: TaskData, commits: readonly CommitData[]) {
  const made = new Set(commits.map(({ stage }) => stage));
  return task.stageVisits
    .findLast(({ stage }) => made.has(stage))
    ?.attempts?.findLast(({ summary }) => (summary ?? "").trim() !== "")
    ?.summary;
}

/** The commits by their titles, the newest last. */
export function CommitsRow(props: {
  readonly label: string;
  readonly commits: readonly CommitData[];
}) {
  const { label, commits } = props;
  if (commits.length === 0) return null;
  return (
    <QuestionRow
      label={label}
      text={commits.map(({ title }) => title ?? "No title").join(", ")}
      end={plural(commits.length, "commit")}
    >
      <QuestionList
        items={commits.map(({ commit, title }) => ({
          key: commit,
          text: (
            <>
              <code>{shortCommit(commit)}</code> {title ?? "No title"}
            </>
          ),
        }))}
      />
    </QuestionRow>
  );
}

function ReviewRow(props: {
  readonly task: TaskData;
  readonly course: CourseData;
}) {
  const review = lastReview(props.course)?.review;
  if (review?.verdict === undefined) return null;
  const { verdict, reviewer, findings } = review;
  const risk = riskOf(review);
  const blockers = findings.filter(isBlocker).length;
  return (
    <QuestionRow
      label="Review"
      marks={
        <>
          <ReviewVerdict
            text={verdict}
            tone={verdict === "approved" ? "ok" : "fail"}
          />
          {risk !== undefined && <RiskMark risk={risk} />}
          {reviewer !== undefined && <RanOn {...reviewer} />}
        </>
      }
      end={
        blockers > 0
          ? plural(blockers, "blocker")
          : plural(findings.length, "finding")
      }
    >
      {findings.length > 0 && (
        <Findings task={props.task} findings={findings} />
      )}
    </QuestionRow>
  );
}

/** How many of the criteria the last review found met, and which not; undefined before one did. */
export function judgedOf(evidence: EvidenceData | null) {
  const criteria = evidence?.criteria ?? [];
  if (!criteria.some(({ review }) => review !== undefined)) return undefined;
  const met = criteria.filter(({ review }) => review?.met === true).length;
  return {
    text: `${met}/${criteria.length} met`,
    unmet: criteria
      .filter(({ review }) => review?.met === false)
      .map(({ id }) => id),
  };
}

function CriteriaRow({ evidence }: { readonly evidence: EvidenceData | null }) {
  const criteria = evidence?.criteria ?? [];
  if (criteria.length === 0) return null;
  const judged = judgedOf(evidence);
  return (
    <QuestionRow
      label="Criteria"
      text={
        judged?.text ??
        `${criteria.length} · ${criteria.map(({ text }) => firstWords(text)).join(", ")}`
      }
    >
      <QuestionList
        items={criteria.map(({ id, text }) => ({
          key: id,
          text: (
            <>
              {judged?.unmet.includes(id) && <b>Not met: </b>}
              <MarkdownLine text={text} />
            </>
          ),
        }))}
      />
    </QuestionRow>
  );
}

/** The checks of its pull request, as the forge has them. */
function PullChecksRow(props: {
  readonly task: TaskData;
  readonly delivery: NonNullable<TaskData["delivery"]>;
}) {
  const live = useLivePull(props.task, props.delivery.url);
  const pull = useShownPull(live, props.delivery);
  const old = useOld(live);
  const now = useNow(live);
  const reading = live.pull?.reading;
  if (reading === undefined)
    return (
      <QuestionRow
        label="Checks"
        text={live.problem === undefined ? "Reading…" : "Not read"}
      />
    );
  const stale = live.problem !== undefined || old !== undefined;
  return (
    <QuestionRow
      label="Checks"
      marks={tallyOf(reading, pull)}
      end={live.problem === undefined ? old : "not up to date"}
    >
      {reading.checks.length > 0 && (
        <Listed
          reading={reading}
          at={stale ? Date.parse(reading.readAt) : now}
          stale={stale}
        />
      )}
    </QuestionRow>
  );
}

/** The checks the runtime ran in the task's own copy: the last word on each. */
function OwnChecksRow({ task }: { readonly task: TaskData }) {
  const last = new Map(
    task.stageVisits.flatMap(({ checks }) =>
      checks.map(({ name, passed }) => [name, passed] as const),
    ),
  );
  if (last.size === 0) return null;
  const checks = [...last].map(([name, passed]) => ({
    id: name,
    name,
    look: passed ? ("ok" as const) : ("fail" as const),
    word: passed ? "Passed" : "Failed",
    state: passed ? "Passed" : "Failed",
    detail: "",
    time: "",
  }));
  return (
    <QuestionRow
      label="Checks"
      marks={<ChecksCount checks={{ list: checks }} />}
    >
      <PullCheckRows label="Checks" checks={checks} />
    </QuestionRow>
  );
}

/** What was built, and what the reviewer said of it. */
export function WorkRows(props: {
  readonly task: TaskData;
  readonly course: CourseData;
}) {
  const built = builtOf(props.task, useCommits(props.task) ?? []);
  return (
    <>
      {built !== undefined && (
        <QuestionRow
          label="Built"
          text={<MarkdownLine text={firstWords(built)} />}
        >
          <AgentText>
            <Markdown inCard text={built} />
          </AgentText>
        </QuestionRow>
      )}
      <ReviewRow {...props} />
    </>
  );
}

/** What it was held against: its criteria, unless an answer may change them here, and its checks. */
export const HeldRows = (props: {
  readonly task: TaskData;
  readonly evidence: EvidenceData | null;
  readonly criteria: boolean;
}) => {
  const { task, evidence } = props;
  return (
    <>
      {props.criteria && <CriteriaRow evidence={evidence} />}
      {task.delivery === undefined ? (
        <OwnChecksRow task={task} />
      ) : (
        <PullChecksRow task={task} delivery={task.delivery} />
      )}
    </>
  );
};
