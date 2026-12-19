/**
 * One open gate: what it asks, of which task, since when, the permitted answers and the exact
 * `ofs answer` command for each, and the note that only a person answers. Used by the overview
 * and, later, the inbox. Every text here comes from the event log and is written as text.
 */
import type { GateView } from "../../../../src/ui/web/api-types.ts";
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

function GateMeta(props: { readonly gate: GateView; readonly now: string }) {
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

export function GateCard(props: {
  readonly gate: GateView;
  readonly now: string;
}) {
  const { gate } = props;
  const { first, rest } = splitQuestion(gate.question);
  const presented = gate.presented.trim();
  const titleId = `gq-${gate.id}`;
  return (
    <Card labelledBy={titleId} tone="attention">
      <GateMeta gate={gate} now={props.now} />
      <p
        id={titleId}
        data-slot="gate-question"
        className="m-0 mt-sm mb-xs text-md font-semibold whitespace-pre-wrap break-words"
      >
        {first === "" ? "(the gate asks no question)" : first}
      </p>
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
          <CommandBox key={command} command={command} />
        ))}
      </div>
      <Note icon="person">
        Only a person answers a gate, in their own terminal. This page cannot
        answer.
      </Note>
    </Card>
  );
}
