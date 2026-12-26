/**
 * What a stage left to be read, on the page of its visit: the results or the documents of an agent
 * that changed no file, and what a person was shown when they answered a question. A short value is
 * said on its row; a row that opens is closed at first.
 */
import { z } from "zod";
import { DocumentText } from "../../kit/documents.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { stageName } from "../../kit/stage-words.ts";
import {
  CardLink,
  VisitCard,
  VisitFact,
  VisitFold,
  VisitNote,
  VisitWay,
} from "../../kit/visit-card.tsx";
import { countText, filesOf } from "./changes-reads.ts";
import { useCommits } from "./changes.tsx";
import { reviewWords } from "./course-fold.ts";
import type { CourseVisitData, ReviewData } from "./depth-reads.ts";
import { useDocumentText, versionPath } from "./document-text.ts";
import { list, obj, plural, str } from "./event-parts.ts";
import { taskPlaceAddress } from "./place.ts";
import type { AnsweredGateData, DocumentData, TaskData } from "./reads.ts";
import { answerWords } from "./visit-kind.ts";
import { useVisitEvents } from "./visit-data.ts";
import { Written } from "./visit-parts.tsx";

/** As many characters as a row says without being opened. */
const SHORT = 80;

const Plain = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const isPlain = (value: unknown) => Plain.safeParse(value).success;

/** A value of a stage's outputs as text: a list of plain values reads as one, the rest is as stored. */
function valueText(value: unknown): string {
  const written = str(value);
  if (written !== undefined) return written.trim();
  if (isPlain(value)) return String(value);
  const items = list(value);
  if (Array.isArray(value) && items.every(isPlain))
    return items.map(String).join(", ");
  return JSON.stringify(value, null, 2);
}

/** Named values a stage gave, a row each: a short one is said on its row, a long one opens. */
const ValueRows = (props: {
  readonly values: readonly (readonly [string, unknown])[];
}) =>
  props.values.map(([name, value]) => {
    const text = valueText(value);
    if (text === "") return null;
    const label = stageName(name);
    if (text.length <= SHORT && !text.includes("\n"))
      return (
        <VisitFact key={name} label={label}>
          {text}
        </VisitFact>
      );
    const written = str(value) !== undefined;
    return (
      <VisitFold
        key={name}
        title={label}
        beside={Array.isArray(value) ? plural(value.length, "item") : undefined}
      >
        <Written
          label={label}
          text={written ? text : `\`\`\`json\n${text}\n\`\`\``}
        />
      </VisitFold>
    );
  });

/** A document: Markdown and plain text open in place, a page of HTML on the page of documents. */
function DocumentRow(props: {
  readonly task: TaskData;
  readonly one: DocumentData;
}) {
  const { task, one } = props;
  const to = taskPlaceAddress(task.factory.id, task.id, {
    view: "documents",
    doc: one.name,
  });
  if (one.kind === "html")
    return (
      <VisitWay icon="file" to={to} end="HTML page">
        {one.title === "" ? one.name : one.title}
      </VisitWay>
    );
  return (
    <VisitFold
      title={one.name}
      mono
      lead={<RecordIcon name="file" />}
      beside={one.kind === "markdown" ? "Markdown" : "Plain text"}
    >
      <DocumentWords task={task.id} one={one} />
      <CardLink text="Open the document" to={to} />
    </VisitFold>
  );
}

function DocumentWords(props: {
  readonly task: string;
  readonly one: DocumentData;
}) {
  const { name, version, kind } = props.one;
  const path = versionPath(props.task, name, version);
  const read = useDocumentText(path);
  if (read.isError) return <VisitNote text="This document cannot be read." />;
  if (read.data === undefined) return <VisitNote text="Loading…" />;
  return kind === "markdown" ? (
    <Written label={name} text={read.data} />
  ) : (
    <DocumentText text={read.data} label={name} />
  );
}

/** The documents that visit wrote; one that was written again later is of the later visit. */
function documentsOf(task: TaskData, n: number): DocumentData[] {
  const visit = task.stageVisits[n - 1];
  return (task.documents ?? []).filter(
    ({ by, at }) =>
      visit !== undefined &&
      by?.stage === visit.stage &&
      (by.visit === undefined || by.visit === visit.visit) &&
      Date.parse(at) >= Date.parse(visit.startedAt),
  );
}

/** What an agent that changed no file left: the documents it wrote, else its results. */
export function Left(props: { readonly task: TaskData; readonly n: number }) {
  const { task, n } = props;
  const documents = documentsOf(task, n);
  const events = useVisitEvents(task, n, "other", documents.length === 0);
  if (documents.length > 0)
    return (
      <VisitCard title="Documents" says={documents.length}>
        {documents.map((one) => (
          <DocumentRow key={one.name} task={task} one={one} />
        ))}
      </VisitCard>
    );
  const accepted = events.findLast(({ type }) => type === "output.accepted");
  // Its summary is the first line of the page.
  const results = Object.entries(obj(obj(accepted?.payload)["outputs"])).filter(
    ([name, value]) => name !== "summary" && valueText(value) !== "",
  );
  if (results.length === 0) return null;
  return (
    <VisitCard title="Results">
      <ValueRows values={results} />
    </VisitCard>
  );
}

/** What a gate asked, as its event has it. */
export interface Asked {
  readonly question: string | undefined;
  readonly choices: readonly string[];
  readonly presented: string;
}

/** What each of these gates asked; undefined for one whose event is not read. */
export function useAsked(
  task: TaskData,
  n: number,
  gates: readonly { readonly id: string }[],
): (id: string) => Asked | undefined {
  const events = useVisitEvents(task, n, "gates", gates.length > 0);
  return (id) => {
    const opened = events.find(
      ({ type, payload }) =>
        type === "gate.opened" && str(obj(payload)["gateId"]) === id,
    );
    if (opened === undefined) return undefined;
    const said = obj(opened.payload);
    return {
      question: str(said["question"]) ?? str(said["prompt"]),
      choices: list(said["answers"]).flatMap((one) => str(one) ?? []),
      presented: str(said["presented"]) ?? "",
    };
  };
}

/** The outputs a gate showed, by their names; text that is none is shown as it is. */
function presentedValues(presented: string): (readonly [string, unknown])[] {
  if (presented.trim() === "") return [];
  try {
    const parsed: unknown = JSON.parse(presented);
    if (parsed === null) return [];
    const fields = Object.entries(obj(parsed));
    return fields.length > 0 ? fields : [["result", parsed]];
  } catch {
    return [["result", presented]];
  }
}

/** What a gate asked in the middle of other work, and what was answered. */
function Answered(props: {
  readonly gate: AnsweredGateData;
  readonly asked: Asked | undefined;
}) {
  const { gate, asked } = props;
  return (
    <>
      {asked?.question !== undefined && (
        <VisitFold title="What was asked">
          <Written label="What was asked" text={asked.question} />
        </VisitFold>
      )}
      <VisitFact label="Answer">{answerWords(gate)}</VisitFact>
      <ValueRows values={[["note", gate.text ?? ""]]} />
    </>
  );
}

/** What the review came to, and how many findings it had. */
function foundWords(review: ReviewData): string | undefined {
  const words = reviewWords(review);
  return words === undefined || review.skipped !== undefined
    ? words
    : `${words} · ${plural((review.findings ?? []).length, "finding")}`;
}

/**
 * What there was to look at when the gate opened: the change, the last review, the documents. In a
 * stage that did other work, also the question and its answer, which no other part of the page has.
 */
export function AnswerOwn(props: {
  readonly task: TaskData;
  readonly gate: AnsweredGateData;
  readonly asked: Asked | undefined;
  readonly course: readonly CourseVisitData[];
  /** The summary says the question and the answer. */
  readonly said: boolean;
}) {
  const { task, gate, asked, course, said } = props;
  const before = (at: string | undefined) =>
    at !== undefined && Date.parse(at) <= Date.parse(gate.openedAt);
  const commits = (useCommits(task) ?? []).filter(({ at }) => before(at));
  const files = filesOf(commits);
  const reviewed = course.findLast(
    ({ review, startedAt }) =>
      review?.verdict !== undefined && before(startedAt),
  );
  const documents = (task.documents ?? []).filter(({ at }) => before(at));
  const values = presentedValues(asked?.presented ?? "");
  const review = reviewed?.review;
  const any =
    files.files.length + documents.length + values.length > 0 ||
    review !== undefined;
  if (said && !any) return null;
  return (
    <VisitCard title={said ? "Shown with the question" : "Question"}>
      {!said && <Answered gate={gate} asked={asked} />}
      {files.files.length > 0 && (
        <VisitFact label="Files">{countText(files)}</VisitFact>
      )}
      {reviewed !== undefined && review !== undefined && (
        <VisitWay
          icon="eye"
          to={taskPlaceAddress(task.factory.id, task.id, {
            stage: reviewed.n,
          })}
          end={foundWords(review)}
        >
          Review
        </VisitWay>
      )}
      <ValueRows values={values} />
      {documents.map((one) => (
        <DocumentRow key={one.name} task={task} one={one} />
      ))}
    </VisitCard>
  );
}
