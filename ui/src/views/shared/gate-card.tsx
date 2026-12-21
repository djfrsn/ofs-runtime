/**
 * One open gate: what it asks, of which task, since when, the permitted answers and the exact
 * `ofs answer` command for each, and the note that only a person answers. Used by the overview,
 * the inbox and the task page. Every text here comes from the event log and is written as text.
 *
 * Options a view may take: `children` under the card's own content (what the inbox shows beside
 * a gate), `showStage` to name the gate's stage in the meta line, and `level` to make the
 * question a heading of that level (a paragraph otherwise). Each copy button says which gate of
 * which task its command answers, since several cards share a page.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GateView } from "../../../../src/ui/server/api-types.ts";
import { age } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { Card } from "../../kit/card.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { StatusIcon } from "../../kit/icons.tsx";
import { Disclosure, Note, TextBlock } from "../../kit/text.tsx";

/** The question's first line heads the card; any further lines (a proof plan, say) go below it. */
interface QuestionParts {
  readonly first: string;
  readonly rest: string;
}

function splitQuestion(question: string): QuestionParts {
  const text = question.trim();
  const cut = text.indexOf("\n");
  if (cut < 0) return { first: text, rest: "" };
  return { first: text.slice(0, cut).trim(), rest: text.slice(cut + 1).trim() };
}

function GateMeta(props: {
  readonly gate: GateView;
  readonly now: string;
  readonly showStage: boolean;
}) {
  const { gate } = props;
  return (
    <div
      data-slot="gate-meta"
      className="flex flex-wrap items-center gap-xs text-sm text-ink-2"
    >
      <span
        data-slot="gate-label"
        className="inline-flex items-center gap-2xs text-xs font-bold tracking-wide text-accent-ink uppercase"
      >
        <span className="text-accent">
          <StatusIcon status="waiting_gate" />
        </span>
        gate
      </span>
      <span className="font-mono">{gate.gate}</span>
      {props.showStage ? (
        <>
          <span aria-hidden="true" className="text-faint">
            ·
          </span>
          <span data-slot="gate-stage">
            stage <span className="font-mono">{gate.stage}</span>
          </span>
        </>
      ) : null}
      <span aria-hidden="true" className="text-faint">
        ·
      </span>
      <span>{gate.factory.name}</span>
      <span aria-hidden="true" className="text-faint">
        ·
      </span>
      <a
        href={`#/task/${encodeURIComponent(gate.taskId)}`}
        className="font-mono"
      >
        {gate.taskId}
      </a>
      <span className="min-w-0 flex-[1_1_10rem] truncate text-muted">
        {gate.taskTitle}
      </span>
      <span
        title={`opened ${gate.openedAt}`}
        className="ml-auto whitespace-nowrap font-semibold text-accent-ink"
      >
        waiting {age(gate.openedAt, props.now)}
      </span>
    </div>
  );
}

function Answers(props: { readonly gate: GateView }) {
  const { answers, expectedOutputs } = props.gate;
  return (
    <div
      data-slot="gate-answers"
      className="flex flex-wrap items-center gap-xs"
    >
      <span className="text-sm text-muted">
        {answers === undefined ? "Answer" : "Permitted answers"}
      </span>
      {answers === undefined ? (
        <span className="text-muted">free text: {expectedOutputs.trim()}</span>
      ) : (
        answers.map((answer) => (
          <Badge key={answer} tone="outline" mono>
            {answer}
          </Badge>
        ))
      )}
    </div>
  );
}

const QUESTION_TAG = { 2: "h2", 3: "h3", 4: "h4" } satisfies {
  readonly [L in 2 | 3 | 4]: "h2" | "h3" | "h4";
};

/** The question's first line: the card's name, as a heading when the view gives a level. */
function Question(props: {
  readonly id: string;
  readonly text: string;
  readonly level: 2 | 3 | 4 | undefined;
}) {
  const Tag = props.level === undefined ? "p" : QUESTION_TAG[props.level];
  return (
    <Tag
      id={props.id}
      data-slot="gate-question"
      data-verbatim="true"
      className="verbatim m-0 mt-sm mb-xs font-sans text-md font-semibold whitespace-pre-wrap break-words"
    >
      {props.text === "" ? "(the gate asks no question)" : props.text}
    </Tag>
  );
}

/** What a copy button says it copies: the command, and which gate of which task it answers. */
function answerLabel(gate: GateView, command: string): string {
  return `${command} (answers gate ${gate.gate} of task ${gate.taskId})`;
}

/** How often the note's own age is looked at again while the page stays open. */
const NOTE_TICK_MS = 30_000;

/**
 * The clock the note is read by: the server's `now` from the response it came with, plus the time
 * that has passed in this browser since. A gate nobody touches sends no event, so nothing reloads
 * the page while its note goes stale; this ticks instead, and the note goes stale here when it
 * would go stale for any other reader (`ofs gate note`, `staleAfterSeconds`).
 */
function useReaderNow(now: string, tickMs = NOTE_TICK_MS): number {
  const anchor = useRef({ now, at: Date.now() });
  if (anchor.current.now !== now) anchor.current = { now, at: Date.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), tickMs);
    return () => clearInterval(timer);
  }, [tickMs]);
  return Date.parse(now) + Math.max(0, Date.now() - anchor.current.at);
}

/**
 * Who is looking at this gate and what they said they are doing (`ofs gate note`). It is a note,
 * not a claim: the gate is still answered by whoever answers it, and this page writes no note.
 */
function GateNoteLine(props: {
  readonly note: NonNullable<GateView["note"]>;
  readonly now: string;
}) {
  const { note } = props;
  const readerNow = useReaderNow(props.now);
  const stale = readerNow - Date.parse(note.at) > note.staleAfterSeconds * 1000;
  const who =
    note.delegate === undefined ? note.by : `${note.delegate} (delegate)`;
  return (
    <p
      data-slot="gate-note"
      data-stale={stale ? "true" : undefined}
      className="m-0 mt-xs flex flex-wrap items-baseline gap-xs text-sm text-ink-2"
    >
      <span className="font-semibold">{who}</span>
      <span className="text-muted">
        is looking at this gate (
        {age(note.at, new Date(readerNow).toISOString())} ago
        {stale ? ", stale" : ""})
      </span>
      <span className="min-w-0 break-words" data-verbatim="true">
        {note.text}
      </span>
    </p>
  );
}

export function GateCard(props: {
  readonly gate: GateView;
  readonly now: string;
  readonly showStage?: boolean;
  readonly level?: 2 | 3 | 4;
  readonly children?: ReactNode;
}) {
  const { gate } = props;
  const { first, rest } = splitQuestion(gate.question);
  const presented = gate.presented.trim();
  const titleId = `gq-${gate.id}`;
  return (
    <Card labelledBy={titleId} tone="attention">
      <GateMeta
        gate={gate}
        now={props.now}
        showStage={props.showStage === true}
      />
      {gate.note === undefined ? null : (
        <GateNoteLine note={gate.note} now={props.now} />
      )}
      <Question id={titleId} text={first} level={props.level} />
      {rest === "" ? null : <TextBlock>{rest}</TextBlock>}
      <Answers gate={gate} />
      {presented === "" ? null : (
        <Disclosure
          summary={`What ${gate.mode === "requested" ? "the worker asked" : "the stage presented"}`}
        >
          <TextBlock>{presented}</TextBlock>
        </Disclosure>
      )}
      <div data-slot="gate-commands" className="mt-xs max-w-180">
        {gate.answerCommands.map((command) => (
          <CommandBox
            key={command}
            command={command}
            label={answerLabel(gate, command)}
          />
        ))}
      </div>
      <Note icon="person">
        Only a person answers a gate, in their own terminal. This page cannot
        answer.
      </Note>
      {props.children}
    </Card>
  );
}
