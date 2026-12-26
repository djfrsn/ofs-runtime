/** A task's request and criteria as they were written, and what changed in them where it stands. */
import type { ReactNode } from "react";
import { numberText } from "../kit/format.ts";
import { Markdown } from "../markdown.tsx";
import type { QueuedTask } from "./queue-reads.ts";
import {
  compare,
  type Mark,
  type Marked,
  namesOf,
  type Piece,
  piecesOf,
  pieceText,
  type Run,
  runsOf,
} from "./request-text.ts";

const SPOKEN = { same: undefined, before: "Before: ", now: "Now: " };

/** What is read before a changed line, whose colour says it. */
const Said = ({ mark }: { readonly mark: Mark }) =>
  SPOKEN[mark] === undefined ? null : (
    <span className="kit-spoken">{SPOKEN[mark]}</span>
  );

const changed = (mark: Mark) => (mark === "same" ? undefined : mark);

function List({ run }: { readonly run: Run }) {
  const items = run.pieces.map(({ id, item: { item, text }, mark }) => (
    <li
      key={id}
      data-reads
      data-changed={changed(mark)}
      {...(item?.number !== undefined && { value: item.number })}
    >
      <Said mark={mark} />
      <Markdown text={text} inCard />
    </li>
  ));
  return run.list === "numbered" ? <ol>{items}</ol> : <ul>{items}</ul>;
}

const markedPieces = (now: string, before: string | undefined) =>
  before === undefined
    ? piecesOf(now).map((item): Marked<Piece> => ({ item, mark: "same" }))
    : compare(piecesOf(before), piecesOf(now), pieceText);

function Request(props: {
  readonly text: string;
  readonly before: string | undefined;
}) {
  return (
    <div className="ofs-task-request">
      {runsOf(markedPieces(props.text, props.before)).map((run) => {
        const [first] = run.pieces;
        if (run.list !== undefined || first === undefined)
          return <List key={run.id} run={run} />;
        return (
          <div key={run.id} data-reads data-changed={changed(first.mark)}>
            <Said mark={first.mark} />
            <Markdown text={first.item.text} inCard />
          </div>
        );
      })}
    </div>
  );
}

function Criteria(props: {
  readonly criteria: readonly string[];
  readonly before: readonly string[] | undefined;
}) {
  const { criteria, before = criteria } = props;
  const marked = compare(before, criteria, String);
  const names = namesOf(marked.map(({ item }) => item));
  const place = (at: number) =>
    marked.slice(0, at + 1).filter(({ mark }) => mark !== "before").length;
  return (
    <ol className="ofs-task-criteria">
      {marked.map(({ item, mark }, at) => (
        <li
          key={names[at]}
          data-reads
          data-changed={changed(mark)}
          value={place(at)}
        >
          <Said mark={mark} />
          <Markdown text={item} inCard />
        </li>
      ))}
    </ol>
  );
}

/** The request, then the criteria; `bare` stands in for both of a task that has neither. */
export function TaskText(props: {
  readonly task: QueuedTask;
  readonly bare: ReactNode;
}) {
  const { task, bare } = props;
  const { request, criteria, was = {} } = task;
  const hasRequest = request.trim() !== "" || (was.request ?? "") !== "";
  const hasCriteria = criteria.length > 0 || (was.criteria ?? []).length > 0;
  return (
    <div className="ofs-task-text">
      {!(hasRequest && hasCriteria) && bare}
      {hasRequest && (
        <section>
          <h3>Request</h3>
          <Request text={request} before={was.request} />
        </section>
      )}
      {hasCriteria && (
        <section>
          <h3>
            Acceptance criteria <span>{numberText(criteria.length)}</span>
          </h3>
          <Criteria criteria={criteria} before={was.criteria} />
        </section>
      )}
    </div>
  );
}
